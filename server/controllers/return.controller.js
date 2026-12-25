import ReturnModel from '../models/return.model.js'
import OrderModel from '../models/order.model.js'
import Razorpay from '../config/razorpay.js'
import UserModel from '../models/user.model.js'
import SettingModel from '../models/settings.model.js'
import { sendReturnStatusWhatsApp, sendAdminNewReturnAlert } from '../utils/whatsapp.js'
import { createNotification } from '../utils/notificationHelper.js'
import { creditWalletInternal } from './wallet.controller.js'
import { restorePointsInternal } from './loyalty.controller.js'
import { cleanString, isObjectId, money } from '../utils/security.js'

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

        const selectedSubtotal = returnItems.reduce((sum, item) => sum + (Number(item.offerPrice ?? item.price) || 0) * (item.quantity || 1), 0)
        const fraction = order.subTotalAmt > 0 ? Math.min(1, selectedSubtotal / order.subTotalAmt) : 1
        const totalAmt = money(Math.min(order.totalAmt || 0, (order.totalAmt || 0) * fraction))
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
            const user = await UserModel.findById(userId).select('name mobile').lean()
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
            .populate({ path: 'orderId', select: 'payment_status paymentId subTotalAmt totalAmt orderId orderStatus delivery_address_snapshot' })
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

export const getAllReturnsAdmin = async (req, res) => {
    try {
        const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20))
        const status = cleanString(req.query.status, 40)
        const filter = status && status !== 'all' && TRANSITIONS[status] ? { status } : {}
        const [returns, total] = await Promise.all([
            ReturnModel.find(filter).populate('userId', 'name email mobile').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            ReturnModel.countDocuments(filter),
        ])
        return res.json({ data: returns, total, page, error: false, success: true })
    } catch { return res.status(500).json({ message: 'Unable to load returns', error: true, success: false }) }
}

async function processRefund(returnReq, order, refundAmount) {
    const fraction = order.totalAmt > 0 ? Math.min(1, refundAmount / order.totalAmt) : 0
    const walletRefund = money(Math.min(order.walletDeduction || 0, refundAmount, (order.walletDeduction || 0) * fraction || 0))
    const loyaltyPoints = Math.floor((order.loyaltyPointsUsed || 0) * fraction)
    let remaining = money(Math.max(0, refundAmount - walletRefund))
    const refundIds = []
    let razorpayRefund = 0

    if (walletRefund > 0) {
        await creditWalletInternal(returnReq.userId, walletRefund, `Refund for return on order ${returnReq.orderDisplayId}`, `RET-${returnReq._id}`)
    }
    if (loyaltyPoints > 0) await restorePointsInternal(returnReq.userId, loyaltyPoints, returnReq.orderDisplayId)

    const paymentId = returnReq.paymentId || order.paymentId
    const prepaidCap = money(Math.min(returnReq.prepaidAmount || order.prepaidAmount || 0, remaining))
    if (prepaidCap > 0 && paymentId && paymentId !== 'WALLET') {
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
            remaining = money(Math.max(0, remaining - razorpayRefund))
        }
    }
    // Delivered COD / Partial COD cash portion and wallet-only orders are
    // refunded to wallet. Uncollected money is never included because
    // return total is based on the delivered order grand total.
    if (remaining > 0) {
        await creditWalletInternal(returnReq.userId, remaining, `Refund for return on order ${returnReq.orderDisplayId}`, `RET-${returnReq._id}`)
    }
    return { refundIds, walletRefund: money(walletRefund + remaining), razorpayRefund, loyaltyPoints }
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

        const shouldRefund = ['Approved', 'Refund Initiated', 'Refunded'].includes(newStatus) && current.status !== 'Refunded'
        if (!shouldRefund) {
            const updated = await ReturnModel.findOneAndUpdate(
                { _id: returnId, status: current.status },
                { status: newStatus, ...(adminNote !== undefined && { adminNote }), refundAmount },
                { new: true }
            )
            if (!updated) return res.status(409).json({ message: 'Return was updated by someone else. Please refresh.', error: true, success: false })
            return res.json({ message: 'Return request updated', data: updated, error: false, success: true })
        }

        // Claim the refund exactly once by moving to Refund Initiated first.
        const claimed = await ReturnModel.findOneAndUpdate(
            { _id: returnId, status: current.status },
            { status: 'Refund Initiated', refundStatus: 'processing', refundAmount, ...(adminNote !== undefined && { adminNote }) },
            { new: true }
        )
        if (!claimed) return res.status(409).json({ message: 'Return refund is already being processed. Please refresh.', error: true, success: false })

        try {
            const order = await OrderModel.findById(claimed.orderId).lean()
            if (!order) throw new Error('Order not found')
            const result = await processRefund(claimed, order, refundAmount)
            claimed.status = 'Refunded'
            claimed.refundStatus = 'completed'
            claimed.refundIds = [...(claimed.refundIds || []), ...result.refundIds]
            await claimed.save()
            createNotification(claimed.userId, `₹${refundAmount} refund for order ${claimed.orderDisplayId} has been processed.`, 'success', '/dashboard/my-returns').catch(() => {})
            const user = await UserModel.findById(claimed.userId).select('name mobile').lean()
            const mobile = order.delivery_address_snapshot?.mobile || user?.mobile
            if (mobile) sendReturnStatusWhatsApp({ mobile, name: order.delivery_address_snapshot?.name || user?.name, orderId: claimed.orderDisplayId, status: 'Refunded', refundAmount, paymentMethod: claimed.paymentMethod }).catch(() => {})
            return res.json({ message: `Refund of ₹${refundAmount} processed`, data: claimed, autoAction: 'refund_completed', error: false, success: true })
        } catch {
            await ReturnModel.updateOne({ _id: returnId, status: 'Refund Initiated' }, { status: current.status, refundStatus: 'pending_manual_review' }).catch(() => {})
            return res.status(502).json({ message: 'Refund could not be completed automatically. Please review it manually.', error: true, success: false })
        }
    } catch {
        return res.status(500).json({ message: 'Unable to update return request', error: true, success: false })
    }
}
