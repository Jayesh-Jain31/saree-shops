import crypto from 'crypto'
import OrderModel from '../models/order.model.js'
import ReturnModel from '../models/return.model.js'
import UserModel from '../models/user.model.js'
import sendEmail from '../config/sendEmail.js'
import { premiumEmail } from '../utils/premiumEmail.js'
import { createNotification } from '../utils/notificationHelper.js'
import { notifyAdminOrderEvent } from '../utils/adminAlerts.js'
import { money } from '../utils/security.js'

// Razorpay webhook: refund.processed / refund.failed.
// Setup (Razorpay Dashboard > Settings > Webhooks): URL
// https://site--saree-shops--ksk4rx7578qn.code.run/api/razorpay-webhook
// events refund.processed + refund.failed; secret -> Northflank env
// RAZORPAY_WEBHOOK_SECRET (never in chat/code).
export async function razorpayWebhookController(request, response) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET || ''
    if (!secret) {
        console.error('[razorpay-webhook] RAZORPAY_WEBHOOK_SECRET not set')
        return response.status(503).json({ success: false, message: 'Webhook not configured' })
    }
    const raw = Buffer.isBuffer(request.body) ? request.body : Buffer.from(JSON.stringify(request.body || {}))
    const signature = String(request.headers['x-razorpay-signature'] || '')
    const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex')
    const ok = signature.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    if (!ok) return response.status(401).json({ success: false, message: 'Invalid signature' })

    let payload
    try { payload = JSON.parse(raw.toString('utf8')) } catch {
        return response.status(400).json({ success: false, message: 'Invalid JSON' })
    }
    const event = String(payload?.event || '')
    const refund = payload?.payload?.refund?.entity || {}
    if (!['refund.processed', 'refund.failed'].includes(event) || !refund.id) {
        return response.json({ success: true, ignored: event || 'unknown' })
    }
    const processed = event === 'refund.processed'
    const amount = money((Number(refund.amount) || 0) / 100)

    try {
        // Return refund first (refundIds hold the Razorpay refund id),
        // then cancelled-order refund.
        const ret = await ReturnModel.findOne({ refundIds: refund.id })
        if (ret) {
            if (ret.refundStatus === 'completed' && processed) return response.json({ success: true, duplicate: true })
            ret.refundStatus = processed ? 'completed' : 'pending_manual_review'
            if (processed) { ret.status = 'Refunded'; ret.refundCompletedAt = new Date() }
            await ret.save()
            const order = await OrderModel.findById(ret.orderId).lean().catch(() => null)
            const user = await UserModel.findById(ret.userId).select('name email mobile').lean().catch(() => null)
            if (user?.email) sendEmail({
                sendTo: user.email,
                subject: `${processed ? 'Refund completed' : 'Refund delayed'} — Akshara Collection ${ret.orderDisplayId}`,
                html: premiumEmail({
                    title: processed ? 'Refund Completed' : 'Refund Delayed',
                    greeting: `Namaste ${user.name || ''},`,
                    intro: processed
                        ? 'Your refund has been completed to your original payment method.'
                        : 'Your refund could not be completed by the bank. Our team will process it manually and update you.',
                    rows: [['Order ID', ret.orderDisplayId, true], ['Refund amount', `₹${amount || ret.refundAmount}`, true],
                        ['Refund ID', refund.id], ['Status', processed ? 'Refunded to bank/UPI' : 'Under manual review']],
                    note: processed ? 'It may take 1-2 more days to appear in your bank statement.' : 'No action needed from your side.',
                    orderId: ret.orderDisplayId, items: ret.items || [],
                }),
            }).catch(error => console.error(`[razorpay-webhook] customer email failed: ${error?.message || error}`))
            createNotification(ret.userId,
                processed ? `Refund for order ${ret.orderDisplayId} completed to your bank/UPI.`
                    : `Refund for order ${ret.orderDisplayId} is delayed; support will process it.`,
                processed ? 'success' : 'warning', '/dashboard/my-returns').catch(() => {})
            if (order) notifyAdminOrderEvent({
                event: 'Refund', order,
                customer: { name: user?.name, phone: order.delivery_address_snapshot?.mobile || user?.mobile, email: user?.email },
                returnInfo: { status: processed ? 'Refunded (bank completed)' : 'Refund failed — manual review', reason: ret.reason, amount: ret.totalAmt },
                refund: { amount: amount || ret.refundAmount, onlineAmount: amount, method: 'Razorpay (original payment method)',
                    status: processed ? 'Completed' : 'Needs manual review', failed: !processed },
            })
            return response.json({ success: true })
        }

        const order = await OrderModel.findOne({ refundIds: refund.id })
        if (order) {
            if (order.refundStatus === 'completed' && processed) return response.json({ success: true, duplicate: true })
            order.refundStatus = processed ? 'completed' : 'pending_manual_review'
            order.cancellationRefundStatus = order.refundStatus
            if (processed) order.refundCompletedAt = new Date()
            await order.save()
            const user = await UserModel.findById(order.userId).select('name email mobile').lean().catch(() => null)
            if (user?.email) sendEmail({
                sendTo: user.email,
                subject: `${processed ? 'Refund completed' : 'Refund delayed'} — Akshara Collection ${order.orderId}`,
                html: premiumEmail({
                    title: processed ? 'Refund Completed' : 'Refund Delayed',
                    greeting: `Namaste ${user.name || ''},`,
                    intro: processed
                        ? 'Refund for your cancelled order has been completed to your original payment method.'
                        : 'Refund for your cancelled order could not be completed by the bank. Our team will process it manually.',
                    rows: [['Order ID', order.orderId, true], ['Refund amount', `₹${amount}`, true],
                        ['Refund ID', refund.id], ['Status', processed ? 'Refunded to bank/UPI' : 'Under manual review']],
                    note: processed ? 'It may take 1-2 more days to appear in your bank statement.' : 'No action needed from your side.',
                    orderId: order.orderId, items: order.items || [],
                }),
            }).catch(error => console.error(`[razorpay-webhook] customer email failed: ${error?.message || error}`))
            createNotification(order.userId,
                processed ? `Refund for cancelled order ${order.orderId} completed to your bank/UPI.`
                    : `Refund for cancelled order ${order.orderId} is delayed; support will process it.`,
                processed ? 'success' : 'warning', '/dashboard/myorders').catch(() => {})
            notifyAdminOrderEvent({
                event: 'Refund', order,
                customer: { name: user?.name, phone: order.delivery_address_snapshot?.mobile || user?.mobile, email: user?.email },
                refund: { amount, onlineAmount: amount, method: 'Razorpay (original payment method)',
                    status: processed ? 'Completed' : 'Needs manual review', failed: !processed },
            })
            return response.json({ success: true })
        }
        // Unknown refund (e.g. checkout-failure auto-refund): acknowledge.
        return response.json({ success: true, unmatched: refund.id })
    } catch (error) {
        console.error(`[razorpay-webhook] ${event} failed: ${error?.message || error}`)
        return response.status(500).json({ success: false, message: 'Webhook processing failed' })
    }
}
