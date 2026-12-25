import OrderModel from "../models/order.model.js";
import ProductModel from "../models/product.model.js";
import UserModel from "../models/user.model.js";
import WalletModel from "../models/wallet.model.js";
import ReturnModel from "../models/return.model.js";
import CouponModel from "../models/coupon.model.js";
import sendEmail from "../config/sendEmail.js";
import orderStatusTemplate from "../utils/orderStatusTemplate.js";
import { createNotification } from '../utils/notificationHelper.js'
import { sendOrderStatusWhatsApp, sendFreeTextWhatsApp } from "../utils/whatsapp.js";
import { creditReferralRewardForDeliveredOrder } from "./order.controller.js";
import { cleanString, escapeHtml, isObjectId } from "../utils/security.js";

export async function getAnalyticsController(request, response) {
    try {
        const totalOrders = await OrderModel.countDocuments()
        const totalProducts = await ProductModel.countDocuments()
        const totalUsers = await UserModel.countDocuments()

        const revenueAgg = await OrderModel.aggregate([
            { $match: { orderStatus: { $ne: 'Cancelled' } } },
            { $group: { _id: null, total: { $sum: '$totalAmt' } } }
        ])
        const totalRevenue = revenueAgg[0]?.total || 0

        const statusCounts = await OrderModel.aggregate([
            { $group: { _id: '$orderStatus', count: { $sum: 1 } } }
        ])

        const paymentCounts = await OrderModel.aggregate([
            { $group: { _id: '$payment_status', count: { $sum: 1 } } }
        ])

        const recentOrders = await OrderModel.find()
            .sort({ createdAt: -1 })
            .limit(10)
            .populate('userId', 'name email')
            .populate('delivery_address')

        const monthlyRevenue = await OrderModel.aggregate([
            { $match: { orderStatus: { $ne: 'Cancelled' } } },
            {
                $group: {
                    _id: {
                        year: { $year: '$createdAt' },
                        month: { $month: '$createdAt' }
                    },
                    revenue: { $sum: '$totalAmt' },
                    count: { $sum: 1 }
                }
            },
            { $sort: { '_id.year': -1, '_id.month': -1 } },
            { $limit: 12 }
        ])

        const topProducts = await OrderModel.aggregate([
            { $match: { orderStatus: { $ne: 'Cancelled' } } },
            { $unwind: '$items' },
            {
                $group: {
                    _id: '$items.product_details.name',
                    totalQty: { $sum: '$items.quantity' },
                    image: { $first: '$items.product_details.image' }
                }
            },
            { $sort: { totalQty: -1 } },
            { $limit: 5 }
        ])

        return response.json({
            message: "Analytics data",
            data: {
                totalOrders,
                totalProducts,
                totalUsers,
                totalRevenue,
                statusCounts,
                paymentCounts,
                recentOrders,
                monthlyRevenue,
                topProducts,
            },
            error: false,
            success: true
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function getAllOrdersAdminController(request, response) {
    try {
        const page = Math.min(10000, Math.max(1, parseInt(request.body?.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(request.body?.limit) || 20))
        const status = cleanString(request.body?.status, 40)
        const search = cleanString(request.body?.search, 80)
        const filter = {}
        if (status && status !== 'all' && ['Pending','Confirmed','Shipped','Out for Delivery','Delivered','Cancelled'].includes(status)) {
            filter.orderStatus = status
        }
        if (search) {
            filter.orderId = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
        }

        const totalCount = await OrderModel.countDocuments(filter)
        const orders = await OrderModel.find(filter)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .populate('userId', 'name email')
            .populate('delivery_address')

        return response.json({
            message: "All orders",
            data: { orders, totalCount, totalPages: Math.ceil(totalCount / limit), currentPage: page },
            error: false,
            success: true
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function getOrderDetailAdminController(request, response) {
    try {
        const orderId = String(request.query.orderId || '')
        if (!isObjectId(orderId)) return response.status(400).json({ message: 'Invalid order', error: true, success: false })
        const order = await OrderModel.findById(orderId)
            .populate('userId', 'name email mobile avatar')
            .populate('delivery_address')
        if (!order) return response.status(404).json({ message: "Order not found", error: true, success: false })
        return response.json({ data: order, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function updateOrderStatusAdminController(request, response) {
    try {
        const orderId = String(request.params.id || '')
        const status = cleanString(request.body?.status, 40)
        const transitions = {
            Pending: ['Confirmed', 'Cancelled'],
            Confirmed: ['Shipped', 'Cancelled'],
            Shipped: ['Out for Delivery'],
            'Out for Delivery': ['Delivered'],
            Delivered: [],
            Cancelled: [],
        }
        if (!isObjectId(orderId) || !Object.prototype.hasOwnProperty.call(transitions, status)) {
            return response.status(400).json({ message: 'Invalid order status', error: true, success: false })
        }
        const order = await OrderModel.findById(orderId).lean()
        if (!order) return response.status(404).json({ message: 'Order not found', error: true, success: false })
        if (status === 'Cancelled') {
            return response.status(400).json({ message: 'Use the cancel order action so refunds and stock are handled safely', error: true, success: false })
        }
        if (status !== order.orderStatus && !transitions[order.orderStatus]?.includes(status)) {
            return response.status(400).json({ message: `Order cannot move from ${order.orderStatus} to ${status}`, error: true, success: false })
        }
        const updated = await OrderModel.findOneAndUpdate(
            { _id: orderId, orderStatus: order.orderStatus },
            { orderStatus: status, ...(status === 'Delivered' && !order.deliveredAt ? { deliveredAt: new Date() } : {}) },
            { new: true }
        ).populate('userId', 'name email mobile')
        if (!updated) return response.status(409).json({ message: 'Order was updated by someone else. Please refresh.', error: true, success: false })
        if (status === 'Delivered' && order.orderStatus !== 'Delivered') creditReferralRewardForDeliveredOrder(updated).catch(() => {})
        try {
            const user = updated.userId
            const snapshot = updated.delivery_address_snapshot || {}
            const mobile = snapshot.mobile || user?.mobile
            const name = snapshot.name || user?.name || 'Customer'
            if (mobile) sendOrderStatusWhatsApp({ mobile, name, orderId: updated.orderId, status }).catch(() => {})
            if (user?.email) {
                sendEmail({
                    sendTo: user.email,
                    subject: `Order ${updated.orderId} — ${status}`,
                    html: `<div style="font-family:sans-serif;max-width:480px;margin:auto"><h2>Order Update</h2><p>Hi ${escapeHtml(name)},</p><p>Your order <strong>${escapeHtml(updated.orderId)}</strong> status is now: <strong>${escapeHtml(status)}</strong>.</p></div>`,
                }).catch(() => {})
            }
            createNotification(updated.userId, `Your order ${updated.orderId} is now ${status}.`, 'info', '/dashboard/myorders').catch(() => {})
        } catch {}
        return response.json({ message: 'Order status updated', data: updated, error: false, success: true })
    } catch {
        return response.status(500).json({ message: 'Unable to update order status', error: true, success: false })
    }
}

export async function getCustomerDetailAdmin(request, response) {
    try {
        const { userId } = request.params
        const user = await UserModel.findById(userId).select('-password -refresh_token -forgot_password_otp')
        if (!user) return response.status(404).json({ message: 'Customer not found', error: true, success: false })

        const [totalOrders, deliveredOrders, cancelledOrders, spentAgg, recentOrders, wallet] = await Promise.all([
            OrderModel.countDocuments({ userId }),
            OrderModel.countDocuments({ userId, orderStatus: 'Delivered' }),
            OrderModel.countDocuments({ userId, orderStatus: 'Cancelled' }),
            OrderModel.aggregate([
                { $match: { userId: user._id, orderStatus: { $ne: 'Cancelled' } } },
                { $group: { _id: null, total: { $sum: '$totalAmt' } } }
            ]),
            OrderModel.find({ userId }).sort({ createdAt: -1 }).limit(15).select('orderId orderStatus totalAmt createdAt payment_status items'),
            WalletModel.findOne({ userId })
        ])

        return response.json({
            success: true, error: false,
            data: {
                user,
                stats: { totalOrders, deliveredOrders, cancelledOrders, totalSpent: spentAgg[0]?.total || 0 },
                recentOrders,
                wallet: wallet || { balance: 0, transactions: [] }
            }
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function toggleCustomerCOD(request, response) {
    try {
        const { userId } = request.params
        const user = await UserModel.findById(userId)
        if (!user) return response.status(404).json({ message: 'Customer not found', error: true, success: false })
        user.codRestricted = !user.codRestricted
        await user.save()
        return response.json({
            success: true, error: false,
            message: user.codRestricted ? 'COD disabled for this customer' : 'COD enabled for this customer',
            data: { codRestricted: user.codRestricted }
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function updateCustomerStatus(request, response) {
    try {
        const { userId } = request.params
        const { status } = request.body
        const validStatuses = ['Active', 'Inactive', 'Suspended']
        if (!validStatuses.includes(status)) return response.status(400).json({ message: 'Invalid status', error: true, success: false })
        const user = await UserModel.findByIdAndUpdate(userId, { status }, { new: true }).select('-password -refresh_token')
        if (!user) return response.status(404).json({ message: 'Customer not found', error: true, success: false })
        return response.json({ success: true, error: false, message: `Account status set to ${status}`, data: user })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function adminWalletAdjust(request, response) {
    try {
        const { userId } = request.params
        const { type, amount, description } = request.body
        if (!['credit', 'debit'].includes(type) || !amount || amount <= 0) {
            return response.status(400).json({ message: 'Invalid wallet adjustment', error: true, success: false })
        }
        let wallet = await WalletModel.findOne({ userId })
        if (!wallet) wallet = await WalletModel.create({ userId, balance: 0, transactions: [] })
        if (type === 'debit' && wallet.balance < amount) {
            return response.status(400).json({ message: 'Insufficient wallet balance', error: true, success: false })
        }
        wallet.balance = type === 'credit' ? wallet.balance + amount : wallet.balance - amount
        wallet.transactions.unshift({ type, amount, description: description || `Admin ${type}`, reference: 'ADMIN', balanceAfter: wallet.balance })
        await wallet.save()
        return response.json({ success: true, error: false, message: `Wallet ${type}ed ₹${amount}`, data: wallet })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

// ─── Return reason analytics ─────────────────────────────────────────────────
export async function getReturnAnalyticsController(request, response) {
    try {
        const [reasons, statuses, recent, monthlyReturns] = await Promise.all([
            ReturnModel.aggregate([
                { $group: { _id: '$reason', count: { $sum: 1 } } },
                { $sort: { count: -1 } }
            ]),
            ReturnModel.aggregate([
                { $group: { _id: '$status', count: { $sum: 1 } } }
            ]),
            ReturnModel.find()
                .sort({ createdAt: -1 })
                .limit(10)
                .populate('userId', 'name email')
                .populate('orderId', 'orderId totalAmt')
                .lean(),
            ReturnModel.aggregate([
                {
                    $group: {
                        _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
                        count: { $sum: 1 }
                    }
                },
                { $sort: { '_id.year': -1, '_id.month': -1 } },
                { $limit: 6 }
            ])
        ])
        const totalReturns = reasons.reduce((sum, r) => sum + r.count, 0)
        return response.json({ data: { reasons, statuses, recent, monthlyReturns, totalReturns }, success: true, error: false })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

// ─── WhatsApp broadcast to all customers ─────────────────────────────────────
export async function whatsappBroadcastController(request, response) {
    try {
        const { message } = request.body
        if (!message?.trim()) return response.status(400).json({ message: 'Message required', error: true, success: false })

        const users = await UserModel.find({ mobile: { $ne: null }, status: 'Active' }).select('mobile name').lean()
        let sent = 0, failed = 0
        for (const user of users) {
            try {
                await sendFreeTextWhatsApp(user.mobile, message.trim())
                sent++
                await new Promise(r => setTimeout(r, 120))
            } catch { failed++ }
        }
        return response.json({ message: `Broadcast done: ${sent} sent, ${failed} failed`, data: { sent, failed }, success: true, error: false })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

// ─── Coupon Offer Blast ───────────────────────────────────────────────────────
export async function couponBlastController(request, response) {
    try {
        const { couponCode, message } = request.body
        if (!couponCode?.trim()) return response.status(400).json({ message: 'Coupon code required', error: true, success: false })
        if (!message?.trim()) return response.status(400).json({ message: 'Message required', error: true, success: false })

        const coupon = await CouponModel.findOne({ code: couponCode.trim().toUpperCase(), isActive: true })
        if (!coupon) return response.status(404).json({ message: `Coupon "${couponCode}" not found or inactive`, error: true, success: false })

        const users = await UserModel.find({ mobile: { $ne: null }, status: 'Active' }).select('mobile name').lean()
        let sent = 0, failed = 0

        for (const user of users) {
            try {
                const personalised = message
                    .replace(/{{name}}/gi, user.name || 'Customer')
                    .replace(/{{code}}/gi, coupon.code)
                await sendFreeTextWhatsApp(user.mobile, personalised)
                sent++
                await new Promise(r => setTimeout(r, 120))
            } catch { failed++ }
        }

        return response.json({
            message: `Offer blast done: ${sent} sent, ${failed} failed`,
            data: { sent, failed },
            success: true, error: false
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

// ─── Loyalty tier helper ──────────────────────────────────────────────────────
export function getLoyaltyTier(totalSpent) {
    if (totalSpent >= 15000) return { tier: 'Gold', color: '#f59e0b', next: null, nextAt: null }
    if (totalSpent >= 5000) return { tier: 'Silver', color: '#94a3b8', next: 'Gold', nextAt: 15000 }
    return { tier: 'Bronze', color: '#cd7c2f', next: 'Silver', nextAt: 5000 }
}

// ─── Customer loyalty tier ────────────────────────────────────────────────────
export async function getCustomerLoyaltyController(request, response) {
    try {
        const userId = request.userId
        const spentAgg = await OrderModel.aggregate([
            { $match: { userId: (await import('mongoose')).default.Types.ObjectId.createFromHexString(userId), orderStatus: { $ne: 'Cancelled' } } },
            { $group: { _id: null, total: { $sum: '$totalAmt' } } }
        ])
        const totalSpent = spentAgg[0]?.total || 0
        const loyalty = getLoyaltyTier(totalSpent)
        return response.json({ data: { totalSpent, ...loyalty }, success: true, error: false })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

// ─── Referral info for current user ──────────────────────────────────────────
export async function getReferralInfoController(request, response) {
    try {
        const userId = request.userId
        const user = await UserModel.findById(userId).select('referralCode referredBy name').lean()
        if (!user) return response.status(404).json({ message: 'User not found', error: true, success: false })
        const referralCount = await UserModel.countDocuments({ referredBy: user._id })
        return response.json({ data: { referralCode: user.referralCode, referralCount }, success: true, error: false })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

// ─── Abandoned Cart Recovery ──────────────────────────────────────────────────
export async function abandonedCartRecoveryController(request, response) {
    try {
        const { hoursThreshold = 2, customMessage = '' } = request.body
        const cutoff = new Date(Date.now() - hoursThreshold * 60 * 60 * 1000)
        const recentOrderCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)

        const CartProductModel = (await import('../models/cartproduct.model.js')).default

        const abandonedCarts = await CartProductModel.aggregate([
            { $match: { updatedAt: { $lt: cutoff } } },
            { $group: { _id: '$userId', itemCount: { $sum: 1 }, lastUpdated: { $max: '$updatedAt' } } }
        ])

        if (!abandonedCarts.length) {
            return response.json({ message: 'No abandoned carts found', data: { notified: 0, skipped: 0, failed: 0 }, error: false, success: true })
        }

        const recentOrderUserIds = (await OrderModel.distinct('userId', { createdAt: { $gt: recentOrderCutoff } })).map(String)

        let notified = 0, skipped = 0, failed = 0

        for (const cart of abandonedCarts) {
            if (recentOrderUserIds.includes(String(cart._id))) { skipped++; continue }

            const user = await UserModel.findById(cart._id).select('name email mobile').lean()
            if (!user) { skipped++; continue }

            const msg = customMessage
                ? customMessage.replace('{{name}}', user.name || 'there').replace('{{items}}', cart.itemCount)
                : `Hi ${user.name || 'there'}, you left ${cart.itemCount} item${cart.itemCount > 1 ? 's' : ''} in your cart! Complete your order before they sell out. 🛍️`

            let sent = false
            if (user.mobile) {
                try { await sendFreeTextWhatsApp(user.mobile, msg); sent = true } catch {}
            }
            if (user.email) {
                try {
                    await sendEmail({ sendTo: user.email, subject: 'You left something in your cart!', html: `<p>${msg}</p>` })
                    sent = true
                } catch {}
            }
            sent ? notified++ : failed++
            await new Promise(r => setTimeout(r, 100))
        }

        return response.json({
            message: `Recovery run complete: ${notified} notified, ${skipped} skipped, ${failed} failed`,
            data: { total: abandonedCarts.length, notified, skipped, failed },
            error: false, success: true
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

// ─── Abandoned Cart Stats ─────────────────────────────────────────────────────
export async function abandonedCartStatsController(request, response) {
    try {
        const { hoursThreshold = 2 } = request.query
        const cutoff = new Date(Date.now() - hoursThreshold * 60 * 60 * 1000)
        const CartProductModel = (await import('../models/cartproduct.model.js')).default

        const agg = await CartProductModel.aggregate([
            { $match: { updatedAt: { $lt: cutoff } } },
            { $group: { _id: '$userId', itemCount: { $sum: 1 } } },
            { $count: 'total' }
        ])
        const total = agg[0]?.total || 0
        return response.json({ data: { total, hoursThreshold }, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}
