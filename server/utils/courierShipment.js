import { randomUUID } from 'crypto'
import OrderModel from '../models/order.model.js'
import sendEmail from '../config/sendEmail.js'
import premiumEmail from './premiumEmail.js'
import { createNotification } from './notificationHelper.js'
import { notifyAdminOrderEvent } from './adminAlerts.js'
import { sendFreeTextWhatsApp } from './whatsapp.js'
import { creditReferralRewardForDeliveredOrder } from '../controllers/order.controller.js'
import { cleanString, isObjectId, money, timingSafeEqual } from './security.js'
import { logAdminAction } from './auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }

// Same in-flight claim convention as Shiprocket: shipmentId holds
// "CLAIM:<epochMs>:<uuid>" while any courier creation call is running, so two
// admins / two courier buttons cannot create two shipments for one order.
const CLAIM_PREFIX = 'CLAIM:'
export const claimIsStale = (value) => {
    if (!String(value || '').startsWith(CLAIM_PREFIX)) return false
    const ts = Number(String(value).split(':')[1])
    return !Number.isFinite(ts) || Date.now() - ts > 15 * 60 * 1000
}

const RANK = { Pending: 0, Confirmed: 1, Shipped: 2, 'Out for Delivery': 3, Delivered: 4, Cancelled: 5 }
function validTransition(from, to) {
    if (from === to) return true
    if (from === 'Delivered' || from === 'Cancelled') return false
    if (to === 'Cancelled') return ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery'].includes(from)
    return (RANK[to] ?? -1) > (RANK[from] ?? -1)
}

export function notifyOrderStatus(order, mappedStatus) {
    const user = order.userId || {}
    const name = order.delivery_address_snapshot?.name || user.name || 'Customer'
    const mobile = String(order.delivery_address_snapshot?.mobile || user.mobile || '').replace(/\D/g, '').slice(-10)
    if (mobile.length === 10) {
        sendFreeTextWhatsApp(mobile, `Hi ${name}, your order ${order.orderId} status has been updated to *${mappedStatus}*.${order.awbCode ? `\nTracking AWB: ${order.awbCode}` : ''}${order.courierName ? `\nCourier: ${order.courierName}` : ''}\n\nThank you for shopping with us!`).catch(() => {})
    }
    if (user.email) {
        sendEmail({
            sendTo: user.email,
            subject: `Order ${order.orderId} — ${mappedStatus}${order.awbCode ? ` | Tracking ${order.awbCode}` : ''}`,
            html: premiumEmail({
                title: `Order ${mappedStatus}`,
                greeting: `Namaste ${name},`,
                intro: `Your order ${order.orderId} is now ${mappedStatus}.`,
                items: order.items || [],
                rows: [
                    ['Order ID', order.orderId, true],
                    ['Status', mappedStatus, true],
                    ...(order.awbCode ? [['Tracking ID (AWB)', order.awbCode, true]] : []),
                    ...(order.courierName ? [['Courier', order.courierName]] : []),
                    ['Expected delivery', '3–5 days'],
                ],
                note: 'Use the Track Your Order button below to see live status.',
                orderId: order.orderId,
            }),
        }).then(result => {
            if (!result?.ok) console.error(`[courier-status] customer email failed for ${order.orderId}: ${result?.error || 'unknown'}`)
        }).catch(error => console.error(`[courier-status] customer email failed for ${order.orderId}: ${error?.message || error}`))
    }
    if (mappedStatus === 'Cancelled') {
        // Courier RTO/cancelled: owner must know (stock coming back,
        // COD not collected). Previously only the customer was told.
        notifyAdminOrderEvent({
            event: 'Order Cancelled',
            order,
            customer: { name, phone: mobile, email: user.email },
            reason: `Courier status: Cancelled / RTO${order.courierName ? ` (${order.courierName})` : ''}${order.awbCode ? `, AWB ${order.awbCode}` : ''}`,
            extraRows: [['Note', 'Courier RTO — check stock when parcel returns; refund if prepaid']],
            type: 'warning',
        })
    }
    const userId = order.userId?._id || order.userId
    if (userId) {
        createNotification(userId, `Your order ${order.orderId} is now ${mappedStatus}.`, mappedStatus === 'Cancelled' ? 'warning' : 'success', '/dashboard/myorders').catch(() => {})
    }
}

// Validate + atomically claim an order for shipment creation.
// Returns { order, addr, user, phone, isCod, collectAmount, claim, releaseClaim }
// or { error: { status, message } }.
export async function claimOrderForShipment(request) {
    const orderId = String(request.body?.orderId || '')
    if (!isObjectId(orderId)) return { error: { status: 400, message: 'Valid order is required' } }
    const order = await OrderModel.findById(orderId).populate('delivery_address').populate('userId', 'name email mobile')
    if (!order) return { error: { status: 404, message: 'Order not found' } }
    if (order.shiprocketOrderId || order.courierOrderId || (order.awbCode && !String(order.awbCode).startsWith(CLAIM_PREFIX))) {
        return { error: { status: 400, message: 'Shipment already created for this order' } }
    }
    if (!['Pending', 'Confirmed'].includes(order.orderStatus)) {
        return { error: { status: 400, message: 'Only pending or confirmed orders can be shipped' } }
    }
    if (order.shipmentId && !claimIsStale(order.shipmentId)) {
        return { error: { status: 409, message: 'Shipment creation is already in progress for this order' } }
    }
    const addr = order.delivery_address_snapshot?.address_line ? order.delivery_address_snapshot : (order.delivery_address || {})
    const user = order.userId || {}
    if (!addr.address_line || !addr.city || !addr.state || !/^[1-9]\d{5}$/.test(String(addr.pincode || ''))) {
        return { error: { status: 400, message: 'Complete delivery address is required before shipping' } }
    }
    const phone = String(addr.mobile || user.mobile || '').replace(/\D/g, '').slice(-10)
    if (phone.length !== 10) return { error: { status: 400, message: 'A valid 10-digit delivery phone number is required before shipping' } }
    if (!(order.items || []).length) return { error: { status: 400, message: 'Order has no items to ship' } }

    const claim = `${CLAIM_PREFIX}${Date.now()}:${randomUUID()}`
    const claimed = await OrderModel.findOneAndUpdate(
        {
            _id: order._id,
            orderStatus: { $in: ['Pending', 'Confirmed'] },
            $and: [
                { $or: [{ shiprocketOrderId: '' }, { shiprocketOrderId: null }, { shiprocketOrderId: { $exists: false } }] },
                { $or: [{ courierOrderId: '' }, { courierOrderId: null }, { courierOrderId: { $exists: false } }] },
                { $or: [{ shipmentId: '' }, { shipmentId: null }, { shipmentId: { $exists: false } }, { shipmentId: order.shipmentId || '' }] },
            ],
        },
        { shipmentId: claim },
        { new: true }
    ).select('_id').lean()
    if (!claimed) return { error: { status: 409, message: 'Shipment creation is already in progress for this order' } }

    const releaseClaim = () => OrderModel.updateOne({ _id: order._id, shipmentId: claim }, { shipmentId: '' }).catch(() => {})
    const ps = String(order.payment_status || '').toUpperCase()
    const isCod = ps === 'PARTIAL COD' || ps.includes('CASH') || ps === 'COD' || (order.codAmount || 0) > 0
    const collectAmount = money(order.codAmount || (isCod ? order.totalAmt : 0))
    return { order, addr, user, phone, isCod, collectAmount, claim, releaseClaim }
}

// Record a created shipment, mark Shipped, notify customer (email/WhatsApp/bell).
export async function finalizeShipment(request, ctx, { provider, courierName, courierOrderId, awbCode }) {
    const { order, claim } = ctx
    const updated = await OrderModel.findOneAndUpdate(
        { _id: order._id, shipmentId: claim },
        {
            courierProvider: provider,
            courierName,
            courierOrderId: String(courierOrderId || awbCode || ''),
            shipmentId: String(courierOrderId || awbCode || ''),
            awbCode: String(awbCode || ''),
            orderStatus: 'Shipped',
        },
        { new: true }
    ).populate('userId', 'name email mobile')
    if (!updated) {
        audit(request, `${provider}.create_unrecorded`, 'order', String(order._id),
            `${courierName} shipment created but not recorded for order ${order.orderId}`, { awbCode: String(awbCode || '') })
        return null
    }
    audit(request, `${provider}.create`, 'order', String(order._id),
        `Created ${courierName} shipment for order ${order.orderId}`, { awbCode: updated.awbCode || null })
    notifyOrderStatus(updated, 'Shipped')
    return updated
}

export function courierErrorResponse(response, error, courierName) {
    if (error?.code === 'COURIER_NOT_CONFIGURED') {
        return response.status(503).json({ message: error.message, error: true, success: false })
    }
    const status = error?.response?.status
    if (status === 401 || status === 403) {
        return response.status(403).json({ message: `${courierName} rejected the credentials. Check the ${courierName} API keys in Northflank environment.`, error: true, success: false })
    }
    return response.status(500).json({ message: `Unable to create ${courierName} shipment`, error: true, success: false })
}

// Shared webhook handling: secret check (when configured), status mapping,
// order lookup by AWB / courier order id / our orderId, transition guard,
// customer notification. `extract(body)` returns { rawStatus, awb, refId }.
export function makeCourierWebhook({ provider, courierName, secretEnv, statusMap, extract }) {
    return async function courierWebhookController(request, response) {
        const configuredSecret = process.env[secretEnv] || ''
        if (configuredSecret) {
            const supplied = String(request.headers['x-webhook-secret'] || request.headers.authorization?.replace(/^Bearer\s+/i, '') || '')
            if (!timingSafeEqual(supplied, configuredSecret)) {
                return response.status(401).json({ success: false, message: 'Invalid webhook secret' })
            }
        }
        try {
            const { rawStatus, awb, refId } = extract(request.body || {})
            const mappedStatus = statusMap[cleanString(rawStatus, 60).toUpperCase()]
            if (!mappedStatus) return response.status(200).json({ success: true, message: 'Status not mapped, ignored' })
            const conditions = []
            if (awb) conditions.push({ awbCode: cleanString(awb, 60) })
            if (refId) conditions.push({ courierOrderId: cleanString(refId, 100) }, { orderId: cleanString(refId, 100) })
            if (!conditions.length) return response.status(200).json({ success: true, message: 'No AWB/order reference, ignored' })
            const order = await OrderModel.findOne({ $or: conditions }).populate('userId', 'name email mobile')
            if (!order) return response.status(200).json({ success: true, message: 'Order not found, ignored' })

            const prevStatus = order.orderStatus
            if (!validTransition(prevStatus, mappedStatus)) {
                return response.status(200).json({ success: true, message: 'Out-of-order status ignored' })
            }
            const updated = await OrderModel.findOneAndUpdate(
                { _id: order._id, orderStatus: prevStatus },
                {
                    orderStatus: mappedStatus,
                    ...(mappedStatus === 'Delivered' && !order.deliveredAt ? { deliveredAt: new Date() } : {}),
                    ...(awb && !order.awbCode ? { awbCode: cleanString(awb, 60) } : {}),
                    ...(!order.courierName ? { courierName, courierProvider: provider } : {}),
                },
                { new: true }
            ).populate('userId', 'name email mobile')
            if (!updated) return response.status(200).json({ success: true, message: 'Concurrent status update ignored' })
            if (mappedStatus !== prevStatus) {
                audit(null, `${provider}.webhook_status`, 'order', String(updated._id),
                    `${courierName} webhook moved order ${updated.orderId} to ${mappedStatus}`,
                    { from: prevStatus, to: mappedStatus })
                if (mappedStatus === 'Delivered') creditReferralRewardForDeliveredOrder(updated).catch(() => {})
                if (['Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'].includes(mappedStatus)) {
                    notifyOrderStatus(updated, mappedStatus)
                }
            }
            return response.status(200).json({ success: true, message: `Order updated to ${mappedStatus}` })
        } catch {
            return response.status(200).json({ success: true })
        }
    }
}

export function validAwb(value) {
    const awb = cleanString(value, 60)
    return /^[A-Za-z0-9_-]{3,60}$/.test(awb) && !awb.startsWith(CLAIM_PREFIX) ? awb : ''
}
