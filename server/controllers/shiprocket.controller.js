import { shiprocketPost, shiprocketGet } from '../config/shiprocket.js'
import OrderModel from '../models/order.model.js'
import sendEmail from '../config/sendEmail.js'
import { createNotification } from '../utils/notificationHelper.js'
import { notifyAdminOrderEvent } from '../utils/adminAlerts.js'
import { sendFreeTextWhatsApp } from '../utils/whatsapp.js'
import { creditReferralRewardForDeliveredOrder } from './order.controller.js'
import { cleanString, escapeHtml, isObjectId, money, timingSafeEqual } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'
import { randomUUID } from 'crypto'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
// In-flight creation claim, stored in shipmentId until Shiprocket responds:
// "CLAIM:<epochMs>:<uuid>". A claim older than 15 minutes may be retaken.
const CLAIM_PREFIX = 'CLAIM:'
const claimIsStale = (value) => {
    if (!String(value || '').startsWith(CLAIM_PREFIX)) return false
    const ts = Number(String(value).split(':')[1])
    return !Number.isFinite(ts) || Date.now() - ts > 15 * 60 * 1000
}

const STATUS_MAP = {
    'SHIPPED': 'Shipped', 'PICKED UP': 'Shipped', 'IN TRANSIT': 'Shipped',
    'OUT FOR DELIVERY': 'Out for Delivery', 'DELIVERED': 'Delivered',
    'UNDELIVERED': 'Shipped', 'CANCELLED': 'Cancelled',
    'RTO INITIATED': 'Cancelled', 'RTO DELIVERED': 'Cancelled', 'RETURN INITIATED': 'Cancelled',
}
const RANK = { Pending: 0, Confirmed: 1, Shipped: 2, 'Out for Delivery': 3, Delivered: 4, Cancelled: 5 }

function validTransition(from, to) {
    if (from === to) return true
    if (from === 'Delivered' || from === 'Cancelled') return false
    if (to === 'Cancelled') return ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery'].includes(from)
    return (RANK[to] ?? -1) > (RANK[from] ?? -1)
}

export async function shiprocketWebhookController(request, response) {
    const configuredSecret = process.env.SHIPROCKET_WEBHOOK_SECRET || process.env.SHIPROCKET_WEBHOOK_TOKEN || ''
    if (configuredSecret) {
        const supplied = String(request.headers['x-shiprocket-secret'] || request.headers['x-webhook-secret'] || request.headers.authorization?.replace(/^Bearer\s+/i, '') || '')
        if (!timingSafeEqual(supplied, configuredSecret)) {
            return response.status(401).json({ success: false, message: 'Invalid webhook secret' })
        }
    }
    try {
        const body = request.body || {}
        const rawStatus = cleanString(body.current_status || body.status, 60).toUpperCase()
        const orderId = cleanString(body.order_id || body.awb_assign_status?.order_id, 100)
        const awb = cleanString(body.awb_code || body.awb, 60)
        const shipmentId = cleanString(body.shipment_id, 60)
        if (!orderId) return response.status(200).json({ success: true, message: 'No order_id, ignored' })
        const mappedStatus = STATUS_MAP[rawStatus]
        if (!mappedStatus) return response.status(200).json({ success: true, message: 'Status not mapped, ignored' })

        let order = await OrderModel.findOne({ orderId }).populate('userId', 'name email mobile')
        if (!order) order = await OrderModel.findOne({ shiprocketOrderId: orderId }).populate('userId', 'name email mobile')
        if (!order) return response.status(200).json({ success: true, message: 'Order not found, ignored' })
        return handleStatusUpdate(order, mappedStatus, awb, shipmentId, response)
    } catch {
        return response.status(200).json({ success: true })
    }
}

async function handleStatusUpdate(order, mappedStatus, awb, shipmentId, response) {
    const prevStatus = order.orderStatus
    if (!validTransition(prevStatus, mappedStatus)) {
        return response.status(200).json({ success: true, message: 'Out-of-order status ignored' })
    }
    const updated = await OrderModel.findOneAndUpdate(
        { _id: order._id, orderStatus: prevStatus },
        {
            orderStatus: mappedStatus,
            ...(mappedStatus === 'Delivered' && !order.deliveredAt ? { deliveredAt: new Date() } : {}),
            ...(awb && !order.awbCode ? { awbCode: awb } : {}),
            ...(shipmentId && !order.shipmentId ? { shipmentId } : {}),
        },
        { new: true }
    ).populate('userId', 'name email mobile')
    if (!updated) return response.status(200).json({ success: true, message: 'Concurrent status update ignored' })
    if (mappedStatus !== prevStatus) {
        audit(null, 'shiprocket.webhook_status', 'order', String(updated._id),
            `Shiprocket webhook moved order ${updated.orderId} to ${mappedStatus}`,
            { from: prevStatus, to: mappedStatus })
    }
    if (mappedStatus === 'Delivered' && prevStatus !== 'Delivered') {
        creditReferralRewardForDeliveredOrder(updated).catch(() => {})
    }
    if (mappedStatus !== prevStatus && ['Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'].includes(mappedStatus)) {
        const user = updated.userId || {}
        const name = updated.delivery_address_snapshot?.name || user.name || 'Customer'
        const mobile = String(updated.delivery_address_snapshot?.mobile || user.mobile || '').replace(/\D/g, '').slice(-10)
        if (mobile.length === 10) {
            sendFreeTextWhatsApp(mobile, `Hi ${name}, your order ${updated.orderId} status has been updated to *${mappedStatus}*.${updated.awbCode ? `\nTracking AWB: ${updated.awbCode}` : ''}\n\nThank you for shopping with us!`).catch(() => {})
        }
        if (user.email) {
            sendEmail({
                sendTo: user.email,
                subject: `Order ${updated.orderId} — ${mappedStatus}${updated.awbCode ? ` | Tracking ${updated.awbCode}` : ''}`,
                html: `<div style="background:#E5E8CE;padding:24px 12px;font-family:Georgia,serif;"><div style="max-width:600px;margin:auto;background:#fbfbf4;border-radius:18px;overflow:hidden;border:1px solid #dfe3cf;"><div style="background:#789575;padding:24px;text-align:center;"><p style="margin:0 0 6px;color:#E5E8CE;font-size:12px;letter-spacing:3px;">AKSHARA COLLECTION</p><h1 style="color:#fff;margin:0;font-size:25px;font-weight:normal;">Order ${escapeHtml(mappedStatus)}</h1></div><div style="padding:24px;"><p style="font-size:16px;color:#2f3a2c;">Namaste ${escapeHtml(name)},</p><p style="font-size:15px;color:#2f3a2c;">Your order <strong>${escapeHtml(updated.orderId)}</strong> is now <strong>${escapeHtml(mappedStatus)}</strong>.</p>${updated.awbCode ? `<div style="background:#fff;border:1px solid #dfe3cf;border-radius:12px;padding:16px;margin:16px 0;"><p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#789575;">TRACKING DETAILS</p><p style="margin:0;font-size:15px;color:#2f3a2c;">Tracking ID (AWB): <strong>${escapeHtml(updated.awbCode)}</strong>${updated.courierName ? `<br>Courier: ${escapeHtml(updated.courierName)}` : ''}<br>Expected delivery: 3–5 days</p></div>` : ''}<p style="text-align:center;margin:18px 0 0;"><a href="https://saree-shops-iota.vercel.app/track-order?orderId=${encodeURIComponent(updated.orderId)}" style="display:inline-block;background:#789575;color:#fff;text-decoration:none;padding:13px 32px;border-radius:999px;font-size:15px;">Track Your Order</a></p><p style="text-align:center;margin:12px 0 0;"><a href="https://wa.me/919530097616" style="color:#2f3a2c;font-size:14px;">Help on WhatsApp</a></p></div><div style="background:#789575;padding:16px;text-align:center;"><p style="margin:0;color:#E5E8CE;font-size:13px;">Thank you for shopping with Akshara Collection</p></div></div></div>`,
            }).catch(() => {})
        }
        createNotification(updated.userId, `Your order ${updated.orderId} is now ${mappedStatus}.`, mappedStatus === 'Cancelled' ? 'warning' : 'success', '/dashboard/myorders').catch(() => {})
        if (mappedStatus === 'Cancelled') {
            notifyAdminOrderEvent({
                event: 'Order Cancelled',
                order: updated,
                customer: { name, phone: mobile, email: user.email },
                reason: `Shiprocket status: Cancelled / RTO${updated.awbCode ? `, AWB ${updated.awbCode}` : ''}`,
                extraRows: [['Note', 'Courier RTO — check stock when parcel returns; refund if prepaid']],
                type: 'warning',
            })
        }
    }
    return response.status(200).json({ success: true, message: `Order updated to ${mappedStatus}` })
}

export async function createShiprocketOrder(request, response) {
    try {
        const orderId = String(request.body?.orderId || '')
        if (!isObjectId(orderId)) return response.status(400).json({ message: 'Valid order is required', error: true, success: false })
        const order = await OrderModel.findById(orderId).populate('delivery_address').populate('userId', 'name email mobile')
        if (!order) return response.status(404).json({ message: 'Order not found', error: true, success: false })
        if (order.shiprocketOrderId) return response.status(400).json({ message: 'Shipment already created for this order', error: true, success: false })
        if (!['Pending', 'Confirmed'].includes(order.orderStatus)) return response.status(400).json({ message: 'Only pending or confirmed orders can be shipped', error: true, success: false })
        if (order.shipmentId && !claimIsStale(order.shipmentId)) {
            return response.status(409).json({ message: 'Shipment creation is already in progress for this order', error: true, success: false })
        }

        const addr = order.delivery_address_snapshot || order.delivery_address || {}
        const user = order.userId || {}
        if (!addr.address_line || !addr.city || !addr.state || !/^[1-9]\d{5}$/.test(String(addr.pincode || ''))) {
            return response.status(400).json({ message: 'Complete delivery address is required before shipping', error: true, success: false })
        }
        const phone = String(addr.mobile || user.mobile || '').replace(/\D/g, '').slice(-10)
        if (phone.length !== 10) {
            return response.status(400).json({ message: 'A valid 10-digit delivery phone number is required before shipping', error: true, success: false })
        }
        if (!(order.items || []).length) {
            return response.status(400).json({ message: 'Order has no items to ship', error: true, success: false })
        }

        // Atomically claim creation BEFORE calling Shiprocket, so two admins
        // (or a double-click) cannot create two shipments for one order.
        const claim = `${CLAIM_PREFIX}${Date.now()}:${randomUUID()}`
        const claimed = await OrderModel.findOneAndUpdate(
            {
                _id: order._id,
                orderStatus: { $in: ['Pending', 'Confirmed'] },
                $and: [
                    { $or: [{ shiprocketOrderId: '' }, { shiprocketOrderId: null }, { shiprocketOrderId: { $exists: false } }] },
                    { $or: [{ shipmentId: '' }, { shipmentId: null }, { shipmentId: { $exists: false } }, { shipmentId: order.shipmentId || '' }] },
                ],
            },
            { shipmentId: claim },
            { new: true }
        ).select('_id').lean()
        if (!claimed) {
            return response.status(409).json({ message: 'Shipment creation is already in progress for this order', error: true, success: false })
        }
        const releaseClaim = () => OrderModel.updateOne(
            { _id: order._id, shipmentId: claim }, { shipmentId: '' }
        ).catch(() => {})
        request.shiprocketClaim = { orderId: order._id, claim, releaseClaim }
        let pickupLocation = 'Primary'
        try {
            const warehouseData = await shiprocketGet('/warehouses')
            const warehouses = warehouseData?.data || warehouseData?.warehouses || []
            if (warehouses.length) pickupLocation = warehouses[0].pickup_location || warehouses[0].name || 'Primary'
        } catch {}

        const ps = String(order.payment_status || '').toUpperCase()
        const isCod = ps === 'PARTIAL COD' || ps.includes('CASH') || ps === 'COD' || (order.codAmount || 0) > 0
        const collectAmount = money(order.codAmount || (isCod ? order.totalAmt : 0))
        const orderDate = new Date(order.createdAt)
        const formattedDate = `${orderDate.getFullYear()}-${String(orderDate.getMonth() + 1).padStart(2, '0')}-${String(orderDate.getDate()).padStart(2, '0')} ${String(orderDate.getHours()).padStart(2, '0')}:${String(orderDate.getMinutes()).padStart(2, '0')}`
        const payload = {
            order_id: order.orderId,
            order_date: formattedDate,
            pickup_location: pickupLocation,
            billing_customer_name: cleanString(addr.name || user.name || 'Customer', 80).split(' ')[0],
            billing_last_name: cleanString(addr.name || user.name || '', 80).split(' ').slice(1).join(' '),
            billing_address: cleanString(addr.address_line, 200),
            billing_address_2: cleanString(addr.landmark || '', 100),
            billing_city: cleanString(addr.city, 80),
            billing_pincode: String(addr.pincode),
            billing_state: cleanString(addr.state, 80),
            billing_country: 'India',
            billing_email: user.email || '',
            billing_phone: String(addr.mobile || user.mobile || '').replace(/\D/g, '').slice(-10),
            shipping_is_billing: true,
            order_items: (order.items || []).map(item => ({
                name: cleanString(item.product_details?.name || 'Product', 100),
                sku: String(item.productId || 'SKU001').substring(0, 50),
                units: item.quantity || 1,
                selling_price: String(money(item.offerPrice ?? item.price)),
                discount: '', tax: '', hsn: 0,
            })),
            payment_method: isCod ? 'COD' : 'Prepaid',
            shipping_charges: money(order.deliveryCharge || 0),
            giftwrap_charges: 0,
            transaction_charges: money(order.codFee || 0),
            total_discount: money(Math.max(
                Number(order.discountAmt) || 0,
                (Number(order.couponDiscount) || 0) + (Number(order.bundleDiscount) || 0)
            ) + (order.loyaltyDiscount || 0) + (order.walletDeduction || 0)),
            sub_total: isCod ? collectAmount : money(order.totalAmt || 0),
            length: 15, breadth: 15, height: 10, weight: 0.5,
        }
        let data
        try {
            data = await shiprocketPost('/orders/create/adhoc', payload)
        } catch (error) {
            await releaseClaim()
            audit(request, 'shiprocket.create_failed', 'order', String(order._id),
                `Shiprocket shipment creation failed for order ${order.orderId}`, {})
            throw error
        }
        if (!data?.order_id) {
            await releaseClaim()
            audit(request, 'shiprocket.create_failed', 'order', String(order._id),
                `Shiprocket shipment creation failed for order ${order.orderId}`, {})
            return response.status(400).json({ message: 'Shiprocket order creation failed', error: true, success: false })
        }

        const updated = await OrderModel.findOneAndUpdate(
            { _id: order._id, shipmentId: claim },
            { shiprocketOrderId: String(data.order_id), shipmentId: String(data.shipment_id || ''), awbCode: String(data.awb_code || ''), courierProvider: 'shiprocket', courierName: 'Shiprocket', courierOrderId: String(data.order_id), orderStatus: 'Shipped' },
            { new: true }
        )
        if (!updated) {
            audit(request, 'shiprocket.create_unrecorded', 'order', String(order._id),
                `Shiprocket shipment created but not recorded for order ${order.orderId}`,
                { shiprocketOrderId: String(data.order_id) })
            return response.status(409).json({ message: 'Shipment was created on Shiprocket but could not be recorded. Please check Shiprocket before retrying.', error: true, success: false })
        }
        audit(request, 'shiprocket.create', 'order', String(order._id),
            `Created Shiprocket shipment for order ${order.orderId}`,
            { shiprocketOrderId: updated.shiprocketOrderId, awbCode: updated.awbCode || null })
        return response.json({ message: 'Shipment created successfully on Shiprocket', data: { shiprocketOrderId: updated.shiprocketOrderId, shipmentId: updated.shipmentId, awbCode: updated.awbCode }, error: false, success: true })
    } catch (error) {
        if (request.shiprocketClaim?.releaseClaim) await request.shiprocketClaim.releaseClaim()
        if (error?.response?.status === 403) {
            return response.status(403).json({ message: 'Shiprocket API access is not enabled for your account. Please enable API access in Shiprocket settings.', error: true, success: false })
        }
        return response.status(500).json({ message: 'Unable to create Shiprocket shipment', error: true, success: false })
    }
}

export async function getShiprocketTracking(request, response) {
    try {
        const shipmentId = cleanString(request.query.shipmentId, 60)
        const awb = cleanString(request.query.awb || request.query.awbCode, 60)
        const id = shipmentId || awb
        if (!/^[A-Za-z0-9_-]{3,60}$/.test(id) || id.startsWith(CLAIM_PREFIX)) {
            return response.status(400).json({ message: 'Valid shipmentId or AWB required', error: true, success: false })
        }
        const path = shipmentId
            ? `/courier/track/shipment/${encodeURIComponent(shipmentId)}`
            : `/courier/track/awb/${encodeURIComponent(awb)}`
        const data = await shiprocketGet(path)
        return response.json({ data, error: false, success: true })
    } catch { return response.status(500).json({ message: 'Unable to load tracking', error: true, success: false }) }
}

export async function getShiprocketWarehouses(request, response) {
    try {
        const data = await shiprocketGet('/warehouses')
        return response.json({ data, error: false, success: true })
    } catch { return response.status(500).json({ message: 'Unable to load warehouses', error: true, success: false }) }
}
