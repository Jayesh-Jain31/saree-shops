import { delhiveryCreateShipment, delhiveryTrack, delhiveryConfigured } from '../config/delhivery.js'
import { cleanString, money } from '../utils/security.js'
import { claimOrderForShipment, finalizeShipment, courierErrorResponse, makeCourierWebhook, validAwb } from '../utils/courierShipment.js'

export async function createDelhiveryOrder(request, response) {
    let ctx
    try {
        if (!delhiveryConfigured()) {
            return response.status(503).json({ message: 'Delhivery is not configured. Set DELHIVERY_API_TOKEN in Northflank environment.', error: true, success: false })
        }
        ctx = await claimOrderForShipment(request)
        if (ctx.error) return response.status(ctx.error.status).json({ message: ctx.error.message, error: true, success: false })
        const { order, addr, user, phone, isCod, collectAmount } = ctx

        const payload = {
            shipments: [{
                name: cleanString(addr.name || user.name || 'Customer', 100),
                add: cleanString([addr.address_line, addr.landmark].filter(Boolean).join(', '), 250),
                pin: String(addr.pincode),
                city: cleanString(addr.city, 80),
                state: cleanString(addr.state, 80),
                country: 'India',
                phone,
                order: order.orderId,
                payment_mode: isCod ? 'COD' : 'Prepaid',
                cod_amount: isCod ? collectAmount : 0,
                total_amount: money(order.totalAmt || 0),
                products_desc: cleanString((order.items || []).map(i => i.product_details?.name || 'Saree').join(', '), 200),
                quantity: (order.items || []).reduce((s, i) => s + (i.quantity || 1), 0),
                weight: 500, // grams, one saree parcel
                shipment_length: 15, shipment_width: 15, shipment_height: 10,
                ...(process.env.DELHIVERY_SELLER_GST_TIN ? { seller_gst_tin: process.env.DELHIVERY_SELLER_GST_TIN } : {}),
                seller_name: process.env.STORE_NAME || 'Akshara Collection',
                seller_add: process.env.DELHIVERY_SELLER_ADDRESS || '',
                return_name: process.env.STORE_NAME || 'Akshara Collection',
                return_add: process.env.DELHIVERY_SELLER_ADDRESS || '',
                return_pin: process.env.DELHIVERY_RETURN_PIN || '',
                return_city: process.env.DELHIVERY_RETURN_CITY || '',
                return_state: process.env.DELHIVERY_RETURN_STATE || '',
                return_country: 'India',
                return_phone: process.env.DELHIVERY_RETURN_PHONE || '',
            }],
            pickup_location: { name: process.env.DELHIVERY_PICKUP_LOCATION || 'Primary' },
        }

        let data
        try {
            data = await delhiveryCreateShipment(payload)
        } catch (error) {
            await ctx.releaseClaim()
            throw error
        }
        const pkg = data?.packages?.[0] || {}
        const waybill = pkg.waybill || data?.waybill || ''
        if (!waybill || (pkg.status && String(pkg.status).toLowerCase() !== 'success')) {
            await ctx.releaseClaim()
            const remark = cleanString(pkg.remarks?.[0] || pkg.remark || data?.rmk || '', 200)
            return response.status(400).json({
                message: remark ? `Delhivery shipment failed: ${remark}` : 'Delhivery shipment creation failed. Check pickup location name and wallet.',
                error: true, success: false,
            })
        }
        const updated = await finalizeShipment(request, ctx, {
            provider: 'delhivery', courierName: 'Delhivery', courierOrderId: waybill, awbCode: waybill,
        })
        if (!updated) {
            return response.status(409).json({ message: 'Shipment was created on Delhivery but could not be recorded. Please check Delhivery before retrying.', error: true, success: false })
        }
        return response.json({
            message: 'Shipment created successfully on Delhivery',
            data: { courierProvider: 'delhivery', courierName: 'Delhivery', courierOrderId: updated.courierOrderId, shipmentId: updated.shipmentId, awbCode: updated.awbCode },
            error: false, success: true,
        })
    } catch (error) {
        if (ctx?.releaseClaim) await ctx.releaseClaim()
        return courierErrorResponse(response, error, 'Delhivery')
    }
}

export async function getDelhiveryTracking(request, response) {
    try {
        const awb = validAwb(request.query.awb || request.query.awbCode || request.query.waybill)
        if (!awb) return response.status(400).json({ message: 'Valid AWB required', error: true, success: false })
        const data = await delhiveryTrack(awb)
        const shipment = data?.ShipmentData?.[0]?.Shipment || {}
        return response.json({
            data: { ...data, current_status: shipment.Status?.Status || shipment.status || '' },
            error: false, success: true,
        })
    } catch (error) {
        return courierErrorResponse(response, error, 'Delhivery')
    }
}

export const delhiveryWebhookController = makeCourierWebhook({
    provider: 'delhivery',
    courierName: 'Delhivery',
    secretEnv: 'DELHIVERY_WEBHOOK_SECRET',
    statusMap: {
        'MANIFESTED': 'Shipped', 'IN TRANSIT': 'Shipped', 'PENDING': 'Shipped',
        'DISPATCHED': 'Out for Delivery', 'OUT FOR DELIVERY': 'Out for Delivery',
        'DELIVERED': 'Delivered', 'RTO': 'Cancelled', 'RTO INITIATED': 'Cancelled',
        'RETURNED': 'Cancelled', 'CANCELLED': 'Cancelled', 'CANCELED': 'Cancelled',
    },
    extract: (body) => ({
        rawStatus: body.status || body.current_status || body.Status?.Status || '',
        awb: body.waybill || body.awb || body.awb_code || '',
        refId: body.order || body.order_id || body.refnum || '',
    }),
})
