import { bluedartGenerateWaybill, bluedartTrack, bluedartConfigured } from '../config/bluedart.js'
import { cleanString, money } from '../utils/security.js'
import { claimOrderForShipment, finalizeShipment, courierErrorResponse, makeCourierWebhook, validAwb } from '../utils/courierShipment.js'

export async function createBluedartOrder(request, response) {
    let ctx
    try {
        if (!bluedartConfigured()) {
            return response.status(503).json({ message: 'Blue Dart is not configured. Set BLUEDART_API_KEY, BLUEDART_LOGIN_ID and BLUEDART_LICENCE_KEY in Northflank environment.', error: true, success: false })
        }
        // Blue Dart waybill needs the shipper (pickup) address on every call.
        const shipperPin = process.env.BLUEDART_SHIPPER_PIN || ''
        if (!/^[1-9]\d{5}$/.test(shipperPin) || !process.env.BLUEDART_SHIPPER_ADDRESS) {
            return response.status(503).json({ message: 'Blue Dart shipper address is not configured. Set BLUEDART_SHIPPER_ADDRESS and BLUEDART_SHIPPER_PIN in Northflank environment.', error: true, success: false })
        }
        ctx = await claimOrderForShipment(request)
        if (ctx.error) return response.status(ctx.error.status).json({ message: ctx.error.message, error: true, success: false })
        const { order, addr, user, phone, isCod, collectAmount } = ctx
        const totalQty = (order.items || []).reduce((s, i) => s + (i.quantity || 1), 0)

        const payload = {
            Consignee: {
                ConsigneeName: cleanString(addr.name || user.name || 'Customer', 100),
                ConsigneeAddress1: cleanString(addr.address_line, 100),
                ConsigneeAddress2: cleanString(addr.landmark || '', 100),
                ConsigneeAddress3: cleanString(addr.city, 100),
                ConsigneePincode: String(addr.pincode),
                ConsigneeMobile: phone,
                ConsigneeTelephone: phone,
                ConsigneeEmailID: user.email || '',
            },
            Services: {
                ProductCode: process.env.BLUEDART_PRODUCT_CODE || 'A', // Apex
                SubProductCode: isCod ? 'C' : 'P', // C = COD, P = Prepaid
                ProductType: 1,
                PieceCount: 1,
                ActualWeight: 0.5,
                Dimensions: [{ Length: 15, Breadth: 15, Height: 10, Count: 1 }],
                DeclaredValue: money(order.totalAmt || 0),
                CollectableAmount: isCod ? collectAmount : 0,
                CreditReferenceNo: order.orderId,
                Commodity: { CommodityDetail1: cleanString((order.items || []).map(i => i.product_details?.name || 'Saree').join(', '), 100) },
                ...(isCod ? { COD: { CODAmount: collectAmount } } : {}),
                PickupDate: new Date().toISOString().slice(0, 10),
                PickupTime: '1600',
                TotalQty: totalQty,
            },
            Shipper: {
                OriginArea: process.env.BLUEDART_ORIGIN_AREA || '',
                CustomerCode: process.env.BLUEDART_CUSTOMER_CODE || '',
                CustomerName: process.env.STORE_NAME || 'Akshara Collection',
                CustomerAddress1: cleanString(process.env.BLUEDART_SHIPPER_ADDRESS, 100),
                CustomerAddress2: cleanString(process.env.BLUEDART_SHIPPER_CITY || '', 100),
                CustomerPincode: shipperPin,
                CustomerMobile: String(process.env.BLUEDART_SHIPPER_PHONE || '').replace(/\D/g, '').slice(-10),
                CustomerTelephone: String(process.env.BLUEDART_SHIPPER_PHONE || '').replace(/\D/g, '').slice(-10),
                IsToPayCustomer: false,
            },
        }

        let data
        try {
            data = await bluedartGenerateWaybill(payload)
        } catch (error) {
            await ctx.releaseClaim()
            throw error
        }
        const result = data?.GenerateWayBillResult || data || {}
        const awb = result.AWBNo || result.AwbNo || result.awbNo || ''
        if (!awb || result.IsError) {
            await ctx.releaseClaim()
            const remark = cleanString(result.Status?.[0]?.StatusInformation || result.StatusInformation || '', 200)
            return response.status(400).json({
                message: remark ? `Blue Dart shipment failed: ${remark}` : 'Blue Dart waybill generation failed. Check account, customer code and pickup details.',
                error: true, success: false,
            })
        }
        const updated = await finalizeShipment(request, ctx, {
            provider: 'bluedart', courierName: 'Blue Dart', courierOrderId: awb, awbCode: awb,
        })
        if (!updated) {
            return response.status(409).json({ message: 'Shipment was created on Blue Dart but could not be recorded. Please check Blue Dart before retrying.', error: true, success: false })
        }
        return response.json({
            message: 'Shipment created successfully on Blue Dart',
            data: { courierProvider: 'bluedart', courierName: 'Blue Dart', courierOrderId: updated.courierOrderId, shipmentId: updated.shipmentId, awbCode: updated.awbCode },
            error: false, success: true,
        })
    } catch (error) {
        if (ctx?.releaseClaim) await ctx.releaseClaim()
        return courierErrorResponse(response, error, 'Blue Dart')
    }
}

export async function getBluedartTracking(request, response) {
    try {
        const awb = validAwb(request.query.awb || request.query.awbCode || request.query.waybill)
        if (!awb) return response.status(400).json({ message: 'Valid AWB required', error: true, success: false })
        const data = await bluedartTrack(awb)
        const shipment = data?.Shipment || data?.shipment || {}
        return response.json({
            data: { ...data, current_status: shipment.Status || shipment.status || shipment.CurrentStatus || '' },
            error: false, success: true,
        })
    } catch (error) {
        return courierErrorResponse(response, error, 'Blue Dart')
    }
}

export const bluedartWebhookController = makeCourierWebhook({
    provider: 'bluedart',
    courierName: 'Blue Dart',
    secretEnv: 'BLUEDART_WEBHOOK_SECRET',
    statusMap: {
        'SHIPMENT PICKED UP': 'Shipped', 'PICKED UP': 'Shipped', 'IN TRANSIT': 'Shipped',
        'OUT FOR DELIVERY': 'Out for Delivery', 'DELIVERED': 'Delivered',
        'RTO INITIATED': 'Cancelled', 'RETURNED': 'Cancelled', 'CANCELLED': 'Cancelled',
    },
    extract: (body) => ({
        rawStatus: body.status || body.current_status || body.Status || body.ScanType || '',
        awb: body.awb || body.AWBNo || body.awb_code || body.waybill || '',
        refId: body.order_id || body.CreditReferenceNo || body.reference || '',
    }),
})
