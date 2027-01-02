import ReturnModel from '../models/return.model.js'
import OrderModel from '../models/order.model.js'
import Razorpay from '../config/razorpay.js'
import UserModel from '../models/user.model.js'
import SettingModel from '../models/settings.model.js'
import { sendReturnStatusWhatsApp, sendAdminNewReturnAlert } from '../utils/whatsapp.js'
import { createNotification } from '../utils/notificationHelper.js'
import { notifyAdminOrderEvent } from '../utils/adminAlerts.js'
import sendEmail from '../config/sendEmail.js'
import { premiumEmail } from '../utils/premiumEmail.js'
import { creditWalletInternal } from './wallet.controller.js'
import { restorePointsInternal } from './loyalty.controller.js'
import { cleanString, isObjectId, money } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const csvCell = (value) => {
    let text = String(value ?? '')
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
}

const REASONS = new Set([
    'Damaged / Defective product', 'Wrong item delivered', 'Item not as described',
    'Missing items in order', 'Changed my mind', 'Other',
])
const TRANSITIONS = {
    Pending: ['Approved', 'Rejected', 'Pick Up Scheduled'],
    Approved: ['Pick Up Scheduled', 'Refund Initiated', 'Refunded', 'Rejected'],
    'Pick Up Scheduled': ['Refund Initiated', 'Refunded', 'Rejected'],
    'Refund Initiated': ['Refunded'],
    Rejected: [],
    Refunded: [],
}

const safeImageUrl = (value) => {
    const url = cleanString(value, 1000)
    try {
        const parsed = new URL(url)
        return parsed.protocol === 'https:' ? parsed.href : ''
    } catch { return '' }
}

export const createReturnRequest = async (req, res) => {
    try {
        const userId = req.userId
        const orderId = String(req.body?.orderId || '')
        const reason = cleanString(req.body?.reason, 100)
        const description = cleanString(req.body?.description, 1000)
        if (!isObjectId(orderId) || !REASONS.has(reason)) {
            return res.status(400).json({ message: 'Valid order and return reason are required', error: true, success: false })
        }
        const order = await OrderModel.findOne({ _id: orderId, userId }).lean()
        if (!order) return res.status(404).json({ message: 'Order not found', error: true, success: false })
        if (order.orderStatus !== 'Delivered') return res.status(400).json({ message: 'Returns can only be requested for delivered orders', error: true, success: false })

        const setting = await SettingModel.findOne({ key: 'return_period_days' }).lean()
        const returnDays = Math.min(365, Math.max(1, parseInt(setting?.value) || 7))
        const deliveredAt = order.deliveredAt ? new Date(order.deliveredAt) : new Date(order.createdAt)
        if (Date.now() > deliveredAt.getTime() + returnDays * 24 * 60 * 60 * 1000) {
            return res.status(400).json({ message: `Return period of ${returnDays} days has ended`, error: true, success: false })
        }

        const selectedItems = Array.isArray(req.body?.selectedItems) ? req.body.selectedItems.slice(0, 50) : []
        let returnItems = order.items.filter(item => !item.isFreeGift)
        if (selectedItems.length) {
            const selectedIds = new Set(selectedItems.map(id => String(id)).filter(isObjectId))
            returnItems = returnItems.filter(item => selectedIds.has(String(item.productId)))
            if (!returnItems.length) return res.status(400).json({ message: 'Select at least one valid item to return', error: true, success: false })
        }
        const images = (Array.isArray(req.body?.images) ? req.body.images.slice(0, 5) : []).map(safeImageUrl).filter(Boolean)
        if (!images.length) return res.status(400).json({ message: 'Please upload at least one return photo', error: true, success: false })

        const selectedSubtotal = returnItems.reduce((sum, item) => sum
            + Math.max(0, (Number(item.offerPrice ?? item.price) || 0) * (item.quantity || 1)
                - (Number(item.bundleDiscountAllocated) || 0)), 0)
        const netSubtotal = Math.max(0, (Number(order.subTotalAmt) || 0) - (Number(order.bundleDiscount) || 0))
        const fraction = netSubtotal > 0 ? Math.min(1, selectedSubtotal / netSubtotal) : 1
        // Refund base is the full order value including the wallet part
        // (totalAmt is net of wallet), so wallet money is refunded too.
        const grossTotalAmt = money((order.totalAmt || 0) + (order.walletDeduction || 0))
        const totalAmt = money(Math.min(grossTotalAmt, grossTotalAmt * fraction))
        const ps = String(order.payment_status || '').toUpperCase()
        const paymentMethod = ps === 'PARTIAL COD' ? 'PARTIAL_COD' : ps === 'WALLET' ? 'WALLET' : (ps.includes('CASH') || ps === 'COD') ? 'COD' : 'ONLINE'

        let returnReq
        try {
            returnReq = await ReturnModel.create({
                userId, orderId, orderDisplayId: order.orderId, items: returnItems,
                reason, description, images, totalAmt, paymentMethod,
                paymentId: order.paymentId || '',
                prepaidAmount: money((order.prepaidAmount || 0) * fraction),
                codAmount: money((order.codAmount || 0) * fraction),
            })
        } catch (error) {
            if (error?.code === 11000) return res.status(400).json({ message: 'Return request already submitted for this order', error: true, success: false })
            throw error
        }

        try {
            const user = await UserModel.findById(userId).select('name mobile email').lean()
            notifyAdminOrderEvent({
                event: 'Return Requested',
                order: { ...order, items: returnItems },
                customer: { name: user?.name, phone: order.delivery_address_snapshot?.mobile || user?.mobile, email: user?.email },
                returnInfo: { status: 'Pending — under checking', reason, description, amount: returnReq.totalAmt },
                type: 'return',
            })
            if (user?.email) {
                sendEmail({
                    sendTo: user.email,
                    subject: `Return request received — Akshara Collection ${order.orderId}`,
                    html: premiumEmail({ title: 'Return Request Received', greeting: `Namaste ${user.name || ''},`, intro: 'Your return request has been received. We will check and update you soon.', rows: [['Order ID', order.orderId, true], ['Return reason', reason], ['Return amount', `₹${returnReq.totalAmt}`, true], ['Status', 'Pending — under checking'], ['Refund', 'After pickup & quality check']], note: 'Please keep the saree with blouse piece and packing ready for pickup. Refund will be processed after we receive and check the item.', orderId: order.orderId, items: returnItems }),
                }).then(result => {
                    if (!result?.ok) console.error(`[return] customer email failed for ${order.orderId}: ${result?.error || 'unknown'}`)
                }).catch(error => console.error(`[return] customer email failed for ${order.orderId}: ${error?.message || error}`))
            }
            const adminSetting = await SettingModel.findOne({ key: 'admin_whatsapp_number' }).lean()
            if (adminSetting?.value) {
                sendAdminNewReturnAlert(adminSetting.value, {
                    orderId: order.orderId, customerName: user?.name,
                    customerMobile: order.delivery_address_snapshot?.mobile || user?.mobile,
                    reason, totalAmt: returnReq.totalAmt,
                }).catch(() => {})
            }
        } catch {}
        return res.status(201).json({ message: 'Return request submitted successfully', data: returnReq, error: false, success: true })
    } catch {
        return res.status(500).json({ message: 'Unable to submit return request', error: true, success: false })
    }
}

export const getMyReturns = async (req, res) => {
    try {
        const returns = await ReturnModel.find({ userId: req.userId })
            .populate({ path: 'orderId', select: 'payment_status paymentId subTotalAmt totalAmt walletDeduction codAmount orderId orderStatus delivery_address_snapshot' })
            .sort({ createdAt: -1 }).limit(100).lean()
        return res.json({ data: returns, error: false, success: true })
    } catch { return res.status(500).json({ message: 'Unable to load returns', error: true, success: false }) }
}

export const getReturnByOrderId = async (req, res) => {
    try {
        if (!isObjectId(String(req.params.orderId || ''))) return res.status(400).json({ message: 'Invalid order', error: true, success: false })
        const ret = await ReturnModel.findOne({ orderId: req.params.orderId, userId: req.userId }).lean()
        return res.json({ data: ret || null, error: false, success: true })
    } catch { return res.status(500).json({ message: 'Unable to load return', error: true, success: false }) }
}

const returnAdminFilter = (query = {}) => {
    const status = cleanString(query.status, 40)
    const search = cleanString(query.search, 100)
    const filter = {}
    if (status && status !== 'all' && TRANSITIONS[status]) filter.status = status
    if (search) {
        const regex = { $regex: escapeRegex(search), $options: 'i' }
        filter.$or = [{ orderDisplayId: regex }, { reason: regex }, { refundStatus: regex }]
    }
    return filter
}

export const getAllReturnsAdmin = async (req, res) => {
    try {
        const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20))
        const filter = returnAdminFilter(req.query)
        const [returns, total] = await Promise.all([
            ReturnModel.find(filter).populate('userId', 'name email mobile').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            ReturnModel.countDocuments(filter),
        ])
        return res.json({ data: returns, total, page, limit, pages: Math.ceil(total / limit), error: false, success: true })
    } catch { return res.status(500).json({ message: 'Unable to load returns', error: true, success: false }) }
}

// GET /api/return/admin/export.csv (admin, bounded)
export const exportReturnsCsv = async (req, res) => {
    try {
        const filter = returnAdminFilter(req.query)
        const returns = await ReturnModel.find(filter)
            .populate('userId', 'name email mobile')
            .sort({ createdAt: -1 }).limit(5000).lean()
        const header = ['Return ID', 'Order ID', 'Customer', 'Email', 'Mobile', 'Status', 'Reason', 'Refund Amount', 'Return Total', 'Payment Method', 'Refund Status', 'Refund IDs', 'Created At']
        const rows = returns.map(r => [
            String(r._id), r.orderDisplayId || '', r.userId?.name || '', r.userId?.email || '', r.userId?.mobile || '',
            r.status, r.reason, money(r.refundAmount), money(r.totalAmt), r.paymentMethod || '',
            r.refundStatus || '', (r.refundIds || []).join(' '),
            r.createdAt ? new Date(r.createdAt).toISOString() : '',
        ].map(csvCell).join(','))
        audit(req, 'return.export', 'return', '', `Exported ${returns.length} returns to CSV`, { count: returns.length })
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', 'attachment; filename="returns.csv"')
        return res.send([header.map(csvCell).join(','), ...rows].join('\n'))
    } catch { return res.status(500).json({ message: 'Unable to export returns', error: true, success: false }) }
}

// Each refund leg records a marker in refundIds as soon as it completes, so
// a manual retry after a partial failure never pays the same leg twice.
async function processRefund(returnReq, order, refundAmount) {
    const done = new Set(returnReq.refundIds || [])
    const markDone = async (marker) => {
        done.add(marker)
        await ReturnModel.updateOne({ _id: returnReq._id }, { $addToSet: { refundIds: marker } })
    }
    const grossTotalAmt = money((order.totalAmt || 0) + (order.walletDeduction || 0))
    const fraction = grossTotalAmt > 0 ? Math.min(1, refundAmount / grossTotalAmt) : 0
    const walletRefund = money(Math.min(order.walletDeduction || 0, refundAmount, (order.walletDeduction || 0) * fraction || 0))
    const loyaltyPoints = Math.floor((order.loyaltyPointsUsed || 0) * fraction)
    let remaining = money(Math.max(0, refundAmount - walletRefund))
    const refundIds = []
    let razorpayRefund = 0

    if (walletRefund > 0 && !done.has('WALLET_INITIAL')) {
        await creditWalletInternal(returnReq.userId, walletRefund, `Refund for return on order ${returnReq.orderDisplayId}`, `RET-${returnReq._id}`)
        await markDone('WALLET_INITIAL')
    }
    if (loyaltyPoints > 0 && !done.has('LOYALTY')) {
        await restorePointsInternal(returnReq.userId, loyaltyPoints, returnReq.orderDisplayId)
        await markDone('LOYALTY')
    }

    const paymentId = returnReq.paymentId || order.paymentId
    const prepaidCap = money(Math.min(returnReq.prepaidAmount || order.prepaidAmount || 0, remaining))
    const razorpayMarker = [...done].find(id => id.startsWith('RAZORPAY:'))
    if (razorpayMarker) {
        razorpayRefund = money(Number(razorpayMarker.split(':')[1]) || 0)
        remaining = money(Math.max(0, remaining - razorpayRefund))
    } else if (prepaidCap > 0 && paymentId && paymentId !== 'WALLET') {
        const payment = await Razorpay.payments.fetch(paymentId)
        const available = money(Math.max(0, (Number(payment.amount) || 0) / 100 - (Number(payment.amount_refunded) || 0) / 100))
        razorpayRefund = money(Math.min(prepaidCap, available))
        if (razorpayRefund > 0) {
            const refund = await Razorpay.payments.refund(paymentId, {
                amount: Math.round(razorpayRefund * 100),
                speed: 'normal',
                notes: { reason: `Return refund for order ${returnReq.orderDisplayId}`, returnId: String(returnReq._id) },
            })
            if (refund?.id) refundIds.push(refund.id)
            await markDone(`RAZORPAY:${razorpayRefund}`)
            remaining = money(Math.max(0, remaining - razorpayRefund))
        }
    }
    // Delivered COD / Partial COD cash portion and wallet-only orders are
    // refunded to wallet. Uncollected money is never included because
    // return total is based on the delivered order grand total.
    if (remaining > 0 && !done.has('WALLET_REMAINING')) {
        await creditWalletInternal(returnReq.userId, remaining, `Refund for return on order ${returnReq.orderDisplayId}`, `RET-${returnReq._id}`)
        await markDone('WALLET_REMAINING')
    }
    return { refundIds, walletRefund: money(walletRefund + remaining), razorpayRefund, loyaltyPoints }
}

// Shared refund execution for the status update and the manual retry.
// `claimFilter` must match exactly the state the caller validated, so the
// refund is claimed once even under concurrent admin clicks.
async function executeClaimedRefund(req, res, claimFilter, refundAmount, adminNote) {
    const claimed = await ReturnModel.findOneAndUpdate(
        claimFilter,
        { status: 'Refund Initiated', refundStatus: 'processing', refundAmount, ...(adminNote !== undefined && { adminNote }) },
        { new: true }
    )
    if (!claimed) return res.status(409).json({ message: 'Return refund is already being processed. Please refresh.', error: true, success: false })
    const previousStatus = claimFilter.status
    try {
        const order = await OrderModel.findById(claimed.orderId).lean()
        if (!order) throw new Error('Order not found')
        const result = await processRefund(claimed, order, refundAmount)
        // Online leg is only initiated until Razorpay refund.processed
        // webhook confirms bank completion; wallet-only completes now.
        const onlineInitiated = result.razorpayRefund > 0
        const updated = await ReturnModel.findOneAndUpdate(
            { _id: claimed._id, status: 'Refund Initiated', refundStatus: 'processing' },
            { status: onlineInitiated ? 'Refund Initiated' : 'Refunded',
              refundStatus: onlineInitiated ? 'initiated' : 'completed',
              refundInitiatedAt: new Date(),
              ...(onlineInitiated ? {} : { refundCompletedAt: new Date() }),
              $addToSet: { refundIds: { $each: result.refundIds } } },
            { new: true }
        )
        const finalReturn = updated || claimed
        audit(req, 'return.refund', 'return', String(claimed._id),
            `Refund of ₹${refundAmount} processed for order ${claimed.orderDisplayId}`,
            { refundAmount, razorpayRefund: result.razorpayRefund, walletRefund: result.walletRefund })
        createNotification(claimed.userId, onlineInitiated ? `₹${refundAmount} refund for order ${claimed.orderDisplayId} initiated. Bank/UPI in 5-7 working days.` : `₹${refundAmount} refund for order ${claimed.orderDisplayId} has been processed.`, 'success', '/dashboard/my-returns').catch(() => {})
        const user = await UserModel.findById(claimed.userId).select('name mobile email').lean()
        if (user?.email) sendEmail({ sendTo: user.email, subject: `${onlineInitiated ? 'Refund initiated' : 'Refund processed'} — Akshara Collection ${claimed.orderDisplayId}`, html: premiumEmail({ title: onlineInitiated ? 'Refund Initiated' : 'Refund Processed', greeting: `Namaste ${user.name || ''},`, intro: onlineInitiated ? 'Your refund has been initiated automatically to your original payment method.' : 'Your refund has been processed successfully.', rows: [['Order ID', claimed.orderDisplayId, true], ['Refund amount', `₹${refundAmount}`, true], ['Payment method', claimed.paymentMethod || 'Original payment method / wallet'], ['Status', onlineInitiated ? 'Initiated — bank/UPI in 5-7 working days' : 'Refunded']], note: 'Online refunds reflect in your bank/UPI in 5–7 business days. Wallet refunds are available immediately.', orderId: claimed.orderDisplayId, items: claimed.items || [] }) }).then(result => {
            if (!result?.ok) console.error(`[return-refund] customer email failed for ${claimed.orderDisplayId}: ${result?.error || 'unknown'}`)
        }).catch(error => console.error(`[return-refund] customer email failed for ${claimed.orderDisplayId}: ${error?.message || error}`))
        notifyAdminOrderEvent({
            event: 'Refund',
            order,
            customer: { name: user?.name, phone: order.delivery_address_snapshot?.mobile || user?.mobile, email: user?.email },
            returnInfo: { status: onlineInitiated ? 'Refund Initiated' : 'Refunded', reason: claimed.reason, amount: claimed.totalAmt },
            refund: {
                amount: refundAmount,
                walletAmount: result.walletRefund,
                onlineAmount: result.razorpayRefund,
                method: result.razorpayRefund > 0 && result.walletRefund > 0 ? 'Wallet + Razorpay (original payment method)'
                    : result.razorpayRefund > 0 ? 'Razorpay (original payment method)' : 'Wallet',
                status: onlineInitiated ? 'Initiated — bank 5-7 working days' : 'Completed (wallet)',
            },
        })
        const mobile = order.delivery_address_snapshot?.mobile || user?.mobile
        if (mobile) sendReturnStatusWhatsApp({ mobile, name: order.delivery_address_snapshot?.name || user?.name, orderId: claimed.orderDisplayId, status: 'Refunded', refundAmount, paymentMethod: claimed.paymentMethod }).catch(() => {})
        return res.json({ message: onlineInitiated ? `Refund of ₹${refundAmount} initiated to original payment method` : `Refund of ₹${refundAmount} processed`, data: finalReturn, autoAction: onlineInitiated ? 'refund_initiated' : 'refund_completed', error: false, success: true })
    } catch {
        await ReturnModel.updateOne(
            { _id: claimed._id, status: 'Refund Initiated', refundStatus: 'processing' },
            { status: previousStatus === 'Refund Initiated' ? 'Refund Initiated' : previousStatus, refundStatus: 'pending_manual_review' }
        ).catch(() => {})
        audit(req, 'return.refund_failed', 'return', String(claimed._id),
            `Refund failed for order ${claimed.orderDisplayId}; manual review needed`, { refundAmount })
        console.error(`[return-refund] refund failed for ${claimed.orderDisplayId}, manual review needed`)
        OrderModel.findById(claimed.orderId).lean().then(order => {
            if (order) notifyAdminOrderEvent({
                event: 'Refund',
                order,
                returnInfo: { status: 'Refund failed — manual review', reason: claimed.reason, amount: claimed.totalAmt },
                refund: { amount: refundAmount, status: 'Needs manual review', failed: true },
                type: 'error',
            })
        }).catch(error => console.error(`[return-refund] admin alert lookup failed: ${error?.message || error}`))
        return res.status(502).json({ message: 'Refund could not be completed automatically. Please review it manually, then use Retry refund.', error: true, success: false })
    }
}

// PUT /api/return/admin/retry-refund/:returnId (admin)
export const retryReturnRefund = async (req, res) => {
    const returnId = String(req.params.returnId || '')
    if (!isObjectId(returnId)) return res.status(400).json({ message: 'Invalid return request', error: true, success: false })
    try {
        const current = await ReturnModel.findById(returnId).lean()
        if (!current) return res.status(404).json({ message: 'Return request not found', error: true, success: false })
        if (current.status === 'Refunded' || current.refundStatus === 'completed') {
            return res.status(409).json({ message: 'This return has already been refunded', error: true, success: false })
        }
        if (current.refundStatus === 'processing') {
            return res.status(409).json({ message: 'Refund is already being processed. Please refresh.', error: true, success: false })
        }
        if (!['Approved', 'Pick Up Scheduled', 'Refund Initiated'].includes(current.status)) {
            return res.status(409).json({ message: `Refund cannot be retried while the return is ${current.status}`, error: true, success: false })
        }
        const refundAmount = req.body?.refundAmount === undefined
            ? money(current.refundAmount || current.totalAmt)
            : money(req.body.refundAmount)
        if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > money(current.totalAmt)) {
            return res.status(400).json({ message: 'Refund amount must be above zero and cannot exceed the return total', error: true, success: false })
        }
        // Claim only from the exact refundStatus we just validated.
        const claimFilter = {
            _id: returnId,
            status: current.status,
            refundStatus: current.refundStatus ? current.refundStatus : { $in: ['', null] },
        }
        return executeClaimedRefund(req, res, claimFilter, refundAmount, undefined)
    } catch {
        return res.status(500).json({ message: 'Unable to retry refund', error: true, success: false })
    }
}

export const updateReturnStatus = async (req, res) => {
    const returnId = String(req.params.returnId || '')
    if (!isObjectId(returnId)) return res.status(400).json({ message: 'Invalid return request', error: true, success: false })
    const requestedStatus = cleanString(req.body?.status, 40)
    const adminNote = req.body?.adminNote === undefined ? undefined : cleanString(req.body.adminNote, 1000)
    try {
        const current = await ReturnModel.findById(returnId).lean()
        if (!current) return res.status(404).json({ message: 'Return request not found', error: true, success: false })
        const newStatus = requestedStatus || current.status
        if (newStatus !== current.status && !TRANSITIONS[current.status]?.includes(newStatus)) {
            return res.status(400).json({ message: `Return cannot move from ${current.status} to ${newStatus}`, error: true, success: false })
        }
        const refundAmount = req.body?.refundAmount === undefined
            ? money(current.refundAmount || current.totalAmt)
            : money(req.body.refundAmount)
        if (!Number.isFinite(refundAmount) || refundAmount < 0 || refundAmount > money(current.totalAmt)) {
            return res.status(400).json({ message: 'Refund amount cannot exceed the return total', error: true, success: false })
        }

        if (current.refundStatus === 'processing') {
            return res.status(409).json({ message: 'Refund is already being processed. Please refresh.', error: true, success: false })
        }
        // Refund only at the refund stage (after pickup/quality check), NOT on
        // mere approval — approving used to refund before the saree came back.
        const shouldRefund = ['Refund Initiated', 'Refunded'].includes(newStatus) && current.status !== 'Refunded'
        if (!shouldRefund) {
            const updated = await ReturnModel.findOneAndUpdate(
                { _id: returnId, status: current.status },
                { status: newStatus, ...(adminNote !== undefined && { adminNote }), refundAmount },
                { new: true }
            )
            if (!updated) return res.status(409).json({ message: 'Return was updated by someone else. Please refresh.', error: true, success: false })
            audit(req, 'return.update_status', 'return', returnId,
                `Return for order ${current.orderDisplayId} moved ${current.status} → ${newStatus}`,
                { from: current.status, to: newStatus })
            if (newStatus !== current.status) {
                const cust = await UserModel.findById(current.userId).select('name email mobile').lean().catch(() => null)
                OrderModel.findById(current.orderId).lean().then(order => {
                    if (order) notifyAdminOrderEvent({
                        event: 'Return Update',
                        order: { ...order, items: current.items || order.items },
                        customer: { name: cust?.name, phone: order.delivery_address_snapshot?.mobile || cust?.mobile, email: cust?.email },
                        returnInfo: { status: newStatus, reason: current.reason, amount: current.totalAmt },
                        extraRows: adminNote ? [['Admin note', adminNote]] : [],
                    })
                }).catch(error => console.error(`[return] admin alert lookup failed: ${error?.message || error}`))
                if (cust?.email) sendEmail({ sendTo: cust.email, subject: `Return update — Akshara Collection ${current.orderDisplayId}`, html: premiumEmail({ title: 'Return Update', greeting: `Namaste ${cust.name || ''},`, intro: 'There is an update on your return request.', rows: [['Order ID', current.orderDisplayId, true], ['Return status', newStatus, true], ['Return amount', `₹${current.totalAmt}`]], note: newStatus === 'Pick Up Scheduled' ? 'Please keep the saree with blouse piece and packing ready. Our courier partner will come for pickup.' : 'We will email you again on the next update.', orderId: current.orderDisplayId, items: current.items || [] }) }).then(result => {
                    if (!result?.ok) console.error(`[return] customer update email failed for ${current.orderDisplayId}: ${result?.error || 'unknown'}`)
                }).catch(error => console.error(`[return] customer update email failed for ${current.orderDisplayId}: ${error?.message || error}`))
                createNotification(current.userId, `Your return for order ${current.orderDisplayId} is now ${newStatus}.`, 'info', '/dashboard/my-returns').catch(() => {})
            }
            return res.json({ message: 'Return request updated', data: updated, error: false, success: true })
        }
        if (refundAmount <= 0) {
            return res.status(400).json({ message: 'Refund amount must be above zero', error: true, success: false })
        }
        // Claim the refund exactly once (status + refundStatus must still
        // match what we validated), then run the idempotent refund legs.
        const claimFilter = {
            _id: returnId,
            status: current.status,
            refundStatus: current.refundStatus ? current.refundStatus : { $in: ['', null] },
        }
        return executeClaimedRefund(req, res, claimFilter, refundAmount, adminNote)
    } catch {
        return res.status(500).json({ message: 'Unable to update return request', error: true, success: false })
    }
}
