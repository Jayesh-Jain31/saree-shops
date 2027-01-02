import OrderModel from "../models/order.model.js";
import ProductModel from "../models/product.model.js";
import UserModel from "../models/user.model.js";
import WalletModel from "../models/wallet.model.js";
import ReturnModel from "../models/return.model.js";
import CouponModel from "../models/coupon.model.js";
import AuditLogModel from "../models/auditLog.model.js";
import sendEmail from "../config/sendEmail.js";
import { premiumEmail } from "../utils/premiumEmail.js";
import orderStatusTemplate from "../utils/orderStatusTemplate.js";
import { createNotification } from '../utils/notificationHelper.js'
import { sendOrderStatusWhatsApp, sendFreeTextWhatsApp } from "../utils/whatsapp.js";
import {
    cancelOrderInternal, creditReferralRewardForDeliveredOrder,
    orderPaymentSummary, orderStatusWhatsAppAmount,
} from "./order.controller.js";
import { adjustWalletInternal, ADMIN_WALLET_ADJUST_MAX } from "./wallet.controller.js";
import { CheckoutError } from "../utils/checkoutPricing.js";
import { logAdminAction } from "../utils/auditLog.js";
import { sendAdminAlert } from "../utils/adminAlerts.js";
import { clampInt, cleanString, isObjectId, money } from "../utils/security.js";

const ORDER_STATUSES = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled']
const PAYMENT_STATUSES = ['PAID', 'CASH ON DELIVERY', 'PARTIAL COD', 'WALLET', 'COD']
const CUSTOMER_FIELDS = '_id name email mobile avatar role status codRestricted isFraudBlocked fraudBlockedAt verify_email last_login_date referralCode createdAt updatedAt'
const EXPORT_LIMIT = 5000

const fail = (response, status, message) => response.status(status).json({ message, error: true, success: false })
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const pagination = (source = {}) => ({
    page: clampInt(source.page, 1, 1, 10000),
    limit: clampInt(source.limit, 20, 1, 100),
})
const withPaymentSummary = (order) => {
    const plain = typeof order?.toObject === 'function' ? order.toObject() : order
    return { ...plain, paymentSummary: orderPaymentSummary(plain) }
}

// Returns a createdAt filter, {} when no dates given, or null when invalid.
function dateRangeFilter(source = {}) {
    const fromRaw = cleanString(source.dateFrom || source.from || source.startDate, 40)
    const toRaw = cleanString(source.dateTo || source.to || source.endDate, 40)
    if (!fromRaw && !toRaw) return {}
    const range = {}
    if (fromRaw) {
        const from = new Date(fromRaw)
        if (Number.isNaN(from.getTime())) return null
        range.$gte = from
    }
    if (toRaw) {
        const to = new Date(toRaw)
        if (Number.isNaN(to.getTime())) return null
        // A date-only "to" means the whole of that day.
        if (/^\d{4}-\d{2}-\d{2}$/.test(toRaw)) to.setUTCHours(23, 59, 59, 999)
        range.$lte = to
    }
    if (range.$gte && range.$lte && range.$gte > range.$lte) return null
    return { createdAt: range }
}

function csvCell(value) {
    if (value === null || value === undefined) return ''
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    let text = value instanceof Date ? value.toISOString() : String(value)
    // Formula-injection guard: spreadsheet apps must not execute cell text.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function sendCsv(response, filename, headers, rows) {
    const body = [headers.join(','), ...rows.map(row => row.map(csvCell).join(','))].join('\r\n')
    response.setHeader('Content-Type', 'text/csv; charset=utf-8')
    response.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    response.setHeader('Cache-Control', 'no-store')
    return response.send(`\ufeff${body}`)
}

export async function getAnalyticsController(request, response) {
    try {
        const totalOrders = await OrderModel.countDocuments()
        const totalProducts = await ProductModel.countDocuments()
        const totalUsers = await UserModel.countDocuments()

        const moneyAgg = await OrderModel.aggregate([
            { $group: { _id: null,
                orderValue: { $sum: { $cond: [{ $ne: ['$orderStatus', 'Cancelled'] }, { $add: [{ $ifNull: ['$totalAmt', 0] }, { $ifNull: ['$walletDeduction', 0] }] }, 0] } },
                collectedRevenue: { $sum: { $cond: [{ $eq: ['$orderStatus', 'Cancelled'] }, 0, { $add: [
                    { $ifNull: ['$walletDeduction', 0] },
                    { $ifNull: ['$prepaidAmount', 0] },
                    { $cond: [{ $eq: ['$orderStatus', 'Delivered'] }, { $ifNull: ['$codAmount', 0] }, 0] },
                    { $cond: [{ $and: [
                        { $eq: [{ $ifNull: ['$prepaidAmount', 0] }, 0] },
                        { $not: [{ $regexMatch: { input: { $toUpper: { $ifNull: ['$payment_status', ''] } }, regex: 'COD|CASH|PARTIAL|WALLET' } }] },
                        { $ne: [{ $ifNull: ['$payment_status', ''] }, ''] },
                    ] }, { $ifNull: ['$totalAmt', 0] }, 0] },
                ] }] } },
                codDue: { $sum: { $cond: [{ $in: ['$orderStatus', ['Delivered', 'Cancelled']] }, 0, { $cond: [{ $gt: [{ $ifNull: ['$codAmount', 0] }, 0] }, '$codAmount', { $cond: [{ $regexMatch: { input: { $toUpper: { $ifNull: ['$payment_status', ''] } }, regex: 'COD|CASH' } }, { $max: [0, { $subtract: [{ $ifNull: ['$totalAmt', 0] }, { $ifNull: ['$prepaidAmount', 0] }] }] }, 0] }] }] } },
                refunds: { $sum: { $cond: [{ $eq: ['$orderStatus', 'Cancelled'] }, 0, { $ifNull: ['$refundedAmount', 0] }] } },
            } }
        ])
        const moneyTotals = moneyAgg[0] || {}
        const totalRevenue = moneyTotals.orderValue || 0
        const collectedRevenue = Math.round((moneyTotals.collectedRevenue || 0) * 100) / 100
        const codDue = Math.round((moneyTotals.codDue || 0) * 100) / 100
        const refunds = Math.round((moneyTotals.refunds || 0) * 100) / 100
        const netRevenue = Math.round((collectedRevenue - refunds) * 100) / 100

        const statusCounts = await OrderModel.aggregate([
            { $group: { _id: '$orderStatus', count: { $sum: 1 } } }
        ])

        const paymentCounts = await OrderModel.aggregate([
            { $group: { _id: '$payment_status', count: { $sum: 1 } } }
        ])

        const recentOrders = (await OrderModel.find()
            .sort({ createdAt: -1 })
            .limit(10)
            .populate('userId', 'name email')
            .populate('delivery_address')
            .lean()).map(withPaymentSummary)

        const monthlyRevenueRaw = await OrderModel.aggregate([
            { $match: { orderStatus: { $ne: 'Cancelled' } } },
            {
                $group: {
                    _id: {
                        year: { $year: { date: '$createdAt', timezone: 'Asia/Kolkata' } },
                        month: { $month: { date: '$createdAt', timezone: 'Asia/Kolkata' } }
                    },
                    revenue: { $sum: { $add: [{ $ifNull: ['$totalAmt', 0] }, { $ifNull: ['$walletDeduction', 0] }] } },
                    count: { $sum: 1 }
                }
            },
            { $sort: { '_id.year': -1, '_id.month': -1 } },
            { $limit: 12 }
        ])
        // Zero-fill the last 12 IST months so charts don't skip empty months.
        const monthlyByKey = new Map(monthlyRevenueRaw.map(m => [`${m._id.year}-${m._id.month}`, m]))
        const istNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }))
        const monthlyRevenue = []
        for (let i = 11; i >= 0; i--) {
            const d = new Date(istNow.getFullYear(), istNow.getMonth() - i, 1)
            const key = `${d.getFullYear()}-${d.getMonth() + 1}`
            monthlyRevenue.push(monthlyByKey.get(key) || { _id: { year: d.getFullYear(), month: d.getMonth() + 1 }, revenue: 0, count: 0 })
        }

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
                orderValue: totalRevenue,
                collectedRevenue,
                codDue,
                refunds,
                netRevenue,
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

function orderAdminFilter(source = {}) {
    const status = cleanString(source.status, 40)
    const paymentStatus = cleanString(source.paymentStatus || source.payment_status, 40).toUpperCase()
    const search = cleanString(source.search, 80)
    const filter = {}
    if (status && status !== 'all') {
        if (!ORDER_STATUSES.includes(status)) return null
        filter.orderStatus = status
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
        if (!PAYMENT_STATUSES.includes(paymentStatus)) return null
        filter.payment_status = paymentStatus
    }
    const dates = dateRangeFilter(source)
    if (dates === null) return null
    Object.assign(filter, dates)
    if (search) {
        const regex = { $regex: escapeRegex(search), $options: 'i' }
        filter.$or = [
            { orderId: regex },
            { paymentId: regex },
            { 'delivery_address_snapshot.name': regex },
            { 'delivery_address_snapshot.mobile': regex },
        ]
        if (isObjectId(search)) filter.$or.push({ _id: search })
    }
    return filter
}

export async function getAllOrdersAdminController(request, response) {
    try {
        const source = { ...(request.query || {}), ...(request.body || {}) }
        const { page, limit } = pagination(source)
        const filter = orderAdminFilter(source)
        if (!filter) return fail(response, 400, 'Invalid order filter')

        const [totalCount, orders] = await Promise.all([
            OrderModel.countDocuments(filter),
            OrderModel.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .populate('userId', 'name email mobile')
                .populate('delivery_address')
                .lean(),
        ])

        return response.json({
            message: "All orders",
            data: {
                orders: orders.map(withPaymentSummary),
                totalCount, totalPages: Math.ceil(totalCount / limit), currentPage: page, page, limit,
            },
            error: false,
            success: true
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function getOrderDetailAdminController(request, response) {
    try {
        const orderId = String(request.params?.orderId || request.params?.id || request.query.orderId || request.query.id || '')
        if (!isObjectId(orderId)) return fail(response, 400, 'Invalid order')
        const order = await OrderModel.findById(orderId)
            .populate('userId', 'name email mobile avatar role status codRestricted isFraudBlocked')
            .populate('delivery_address')
            .lean()
        if (!order) return fail(response, 404, 'Order not found')
        return response.json({ data: withPaymentSummary(order), error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function updateOrderStatusAdminController(request, response) {
    try {
        // Supports PUT /order-status/:orderId {status} and the legacy
        // PUT /order-status {orderId, status} body form.
        const orderId = String(request.params?.orderId || request.params?.id || request.body?.orderId || request.body?.id || '')
        const status = cleanString(request.body?.status, 40)
        const transitions = {
            Pending: ['Confirmed', 'Cancelled'],
            Confirmed: ['Shipped', 'Cancelled'],
            Shipped: ['Out for Delivery'],
            'Out for Delivery': ['Delivered'],
            Delivered: [],
            Cancelled: [],
        }
        if (!isObjectId(orderId)) return fail(response, 400, 'Invalid order')
        if (!Object.prototype.hasOwnProperty.call(transitions, status)) return fail(response, 400, 'Invalid order status')
        const order = await OrderModel.findById(orderId).lean()
        if (!order) return fail(response, 404, 'Order not found')

        // Same status is a successful no-op: no duplicate customer
        // notifications and no audit noise.
        if (status === order.orderStatus) {
            const current = await OrderModel.findById(orderId)
                .populate('userId', 'name email mobile')
                .lean()
            return response.json({
                message: 'Order status unchanged', unchanged: true,
                data: withPaymentSummary(current), error: false, success: true,
            })
        }
        if (status === 'Cancelled') {
            return fail(response, 400, 'Use the cancel order action so refunds and stock are handled safely')
        }
        if (!transitions[order.orderStatus]?.includes(status)) {
            return fail(response, 400, `Order cannot move from ${order.orderStatus} to ${status}`)
        }
        const updated = await OrderModel.findOneAndUpdate(
            { _id: orderId, orderStatus: order.orderStatus },
            { orderStatus: status, ...(status === 'Delivered' && !order.deliveredAt ? { deliveredAt: new Date() } : {}) },
            { new: true }
        ).populate('userId', 'name email mobile')
        if (!updated) return fail(response, 409, 'Order was updated by someone else. Please refresh.')
        if (status === 'Delivered') creditReferralRewardForDeliveredOrder(updated).catch(() => {})

        await logAdminAction(request, 'order.status', {
            entityType: 'order', entityId: String(updated._id),
            summary: `Order ${updated.orderId} ${order.orderStatus} → ${status}`,
            metadata: { orderId: updated.orderId, from: order.orderStatus, to: status },
        })
        if (status === 'Shipped' || status === 'Delivered') {
            sendAdminAlert({
                title: `Order ${updated.orderId} ${status}`,
                message: `Order ${updated.orderId} is now ${status}.`,
                link: '/dashboard/admin-orders', type: 'info', channels: ['bell'],
            }).catch(() => {})
        }
        try {
            const user = updated.userId
            const snapshot = updated.delivery_address_snapshot || {}
            const mobile = snapshot.mobile || user?.mobile
            const name = snapshot.name || user?.name || 'Customer'
            const summary = orderPaymentSummary(updated)
            if (mobile) {
                sendOrderStatusWhatsApp({
                    mobile, name, orderId: updated.orderId, status,
                    totalAmt: orderStatusWhatsAppAmount(updated),
                }).catch(() => {})
            }
            if (user?.email) {
                sendEmail({
                    sendTo: user.email,
                    subject: `Order ${updated.orderId} — ${status}`,
                    html: premiumEmail({
                        title: `Order ${status}`,
                        greeting: `Namaste ${name},`,
                        intro: `Your order ${updated.orderId} is now ${status}.`,
                        items: updated.items || [],
                        rows: [
                            ['Order ID', updated.orderId, true],
                            ['Status', status, true],
                            ...(updated.awbCode ? [['Tracking ID (AWB)', updated.awbCode, true]] : []),
                            ...(updated.courierName ? [['Courier', updated.courierName]] : []),
                            ...(summary.amountDue > 0 ? [['Amount to pay on delivery', `₹${summary.amountDue}`, true]] : []),
                            ...(status === 'Delivered' && summary.amountCollected > 0 ? [['Amount collected', `₹${summary.amountCollected}`, true]] : []),
                        ],
                        note: 'Use the Track Your Order button below to see live status.',
                        orderId: updated.orderId,
                    }),
                }).then(result => {
                    if (!result?.ok) console.error(`[order-status] customer email failed for ${updated.orderId}: ${result?.error || 'unknown'}`)
                }).catch(error => console.error(`[order-status] customer email failed for ${updated.orderId}: ${error?.message || error}`))
            }
            createNotification(user, `Your order ${updated.orderId} is now ${status}.`, 'info', '/dashboard/myorders').catch(() => {})
        } catch {}
        return response.json({
            message: 'Order status updated', unchanged: false,
            data: withPaymentSummary(updated), error: false, success: true,
        })
    } catch {
        return response.status(500).json({ message: 'Unable to update order status', error: true, success: false })
    }
}

export async function cancelOrderAdminController(request, response) {
    try {
        const orderId = String(request.params?.orderId || request.params?.id || request.body?.orderId || '')
        const reason = cleanString(request.body?.reason, 500)
        if (!isObjectId(orderId)) return fail(response, 400, 'Invalid order')
        if (request.body?.confirm !== true && request.body?.confirm !== 'true') {
            return fail(response, 400, 'Please confirm the cancellation')
        }
        if (!reason) return fail(response, 400, 'Cancellation reason is required')

        const result = await cancelOrderInternal({ orderId, admin: true, reason })
        const order = result.order
        await logAdminAction(request, 'order.cancel', {
            entityType: 'order', entityId: String(order._id),
            summary: `Order ${order.orderId} cancelled by admin`,
            // The order schema has no cancellationReason field, so the
            // reason is preserved here and in the customer notification.
            metadata: {
                orderId: order.orderId, reason,
                walletRefunded: result.walletRefunded,
                razorpayRefunded: result.razorpayRefunded,
                refundFailed: result.refundFailed,
                cancellationRefundStatus: order.cancellationRefundStatus,
            },
        })
        // Admin alert (premium email + Telegram/bell) is sent inside
        // cancelOrderInternal, so it fires for admin cancellations too
        // without duplicating here.
        return response.json({
            message: result.message,
            walletRefunded: result.walletRefunded,
            razorpayRefundInitiated: result.razorpayRefundInitiated,
            refundFailed: result.refundFailed,
            reason,
            data: withPaymentSummary(order), error: false, success: true,
        })
    } catch (error) {
        if (error instanceof CheckoutError) return fail(response, error.status, error.message)
        return response.status(500).json({ message: 'Unable to cancel order. Please contact support.', error: true, success: false })
    }
}

function customerFilter(source = {}) {
    const search = cleanString(source.search, 80)
    const status = cleanString(source.status, 20)
    const role = cleanString(source.role, 20).toUpperCase()
    const filter = {}
    if (status && status !== 'all') {
        if (!['Active', 'Inactive', 'Suspended'].includes(status)) return null
        filter.status = status
    }
    if (role && role !== 'ALL') {
        if (!['ADMIN', 'USER'].includes(role)) return null
        filter.role = role
    }
    const dates = dateRangeFilter(source)
    if (dates === null) return null
    Object.assign(filter, dates)
    if (search) {
        const regex = escapeRegex(search)
        filter.$or = [
            { name: { $regex: regex, $options: 'i' } },
            { email: { $regex: regex, $options: 'i' } },
            { $expr: { $regexMatch: { input: { $toString: { $ifNull: ['$mobile', ''] } }, regex } } },
        ]
    }
    return filter
}

export async function getCustomersAdminController(request, response) {
    try {
        const { page, limit } = pagination(request.query)
        const filter = customerFilter(request.query)
        if (!filter) return fail(response, 400, 'Invalid customer filter')

        const [result] = await UserModel.aggregate([
            { $match: filter },
            { $sort: { createdAt: -1 } },
            {
                $facet: {
                    data: [
                        { $skip: (page - 1) * limit },
                        { $limit: limit },
                        {
                            $lookup: {
                                from: 'orders',
                                let: { uid: '$_id' },
                                pipeline: [
                                    { $match: { $expr: { $eq: ['$userId', '$$uid'] } } },
                                    {
                                        $group: {
                                            _id: null,
                                            orderCount: { $sum: 1 },
                                            totalSpent: { $sum: { $cond: [{ $ne: ['$orderStatus', 'Cancelled'] }, '$totalAmt', 0] } },
                                            lastOrderAt: { $max: '$createdAt' },
                                        },
                                    },
                                ],
                                as: 'orderStats',
                            },
                        },
                        {
                            $addFields: {
                                orderCount: { $ifNull: [{ $arrayElemAt: ['$orderStats.orderCount', 0] }, 0] },
                                totalSpent: { $ifNull: [{ $arrayElemAt: ['$orderStats.totalSpent', 0] }, 0] },
                                lastOrderAt: { $ifNull: [{ $arrayElemAt: ['$orderStats.lastOrderAt', 0] }, null] },
                            },
                        },
                        {
                            $project: {
                                _id: 1, name: 1, email: 1, mobile: 1, avatar: 1, role: 1, status: 1,
                                codRestricted: 1, isFraudBlocked: 1, fraudBlockedAt: 1, verify_email: 1,
                                last_login_date: 1, referralCode: 1, createdAt: 1, updatedAt: 1,
                                orderCount: 1, totalSpent: 1, lastOrderAt: 1,
                            },
                        },
                    ],
                    total: [{ $count: 'count' }],
                },
            },
        ])
        const total = result?.total?.[0]?.count || 0
        return response.json({
            success: true, error: false,
            data: result?.data || [],
            total, page, limit, totalPages: Math.ceil(total / limit),
        })
    } catch {
        return response.status(500).json({ message: 'Unable to load customers', error: true, success: false })
    }
}

export async function exportCustomersCsvController(request, response) {
    try {
        const filter = customerFilter(request.query)
        if (!filter) return fail(response, 400, 'Invalid customer filter')
        const customers = await UserModel.find(filter)
            .select(CUSTOMER_FIELDS)
            .sort({ createdAt: -1 })
            .limit(EXPORT_LIMIT)
            .lean()
        const stats = await OrderModel.aggregate([
            { $match: { userId: { $in: customers.map(customer => customer._id) } } },
            {
                $group: {
                    _id: '$userId',
                    orderCount: { $sum: 1 },
                    totalSpent: { $sum: { $cond: [{ $ne: ['$orderStatus', 'Cancelled'] }, '$totalAmt', 0] } },
                    lastOrderAt: { $max: '$createdAt' },
                },
            },
        ])
        const statsByUser = new Map(stats.map(entry => [String(entry._id), entry]))
        await logAdminAction(request, 'customers.export', {
            entityType: 'user', summary: `Exported ${customers.length} customers to CSV`,
            metadata: { count: customers.length },
        })
        return sendCsv(response, 'customers.csv',
            ['id', 'name', 'email', 'mobile', 'role', 'status', 'codRestricted', 'isFraudBlocked', 'orderCount', 'totalSpent', 'lastOrderAt', 'createdAt'],
            customers.map(customer => {
                const entry = statsByUser.get(String(customer._id)) || {}
                return [
                    String(customer._id), customer.name, customer.email, customer.mobile ?? '',
                    customer.role, customer.status, !!customer.codRestricted, !!customer.isFraudBlocked,
                    entry.orderCount || 0, money(entry.totalSpent || 0),
                    entry.lastOrderAt ? new Date(entry.lastOrderAt).toISOString() : '',
                    customer.createdAt ? new Date(customer.createdAt).toISOString() : '',
                ]
            }))
    } catch {
        return response.status(500).json({ message: 'Unable to export customers', error: true, success: false })
    }
}

export async function exportOrdersCsvController(request, response) {
    try {
        const filter = orderAdminFilter(request.query)
        if (!filter) return fail(response, 400, 'Invalid order filter')
        const orders = await OrderModel.find(filter)
            .sort({ createdAt: -1 })
            .limit(EXPORT_LIMIT)
            .populate('userId', 'name email mobile')
            .lean()
        await logAdminAction(request, 'orders.export', {
            entityType: 'order', summary: `Exported ${orders.length} orders to CSV`,
            metadata: { count: orders.length },
        })
        return sendCsv(response, 'orders.csv',
            ['orderId', 'createdAt', 'customerName', 'customerEmail', 'customerMobile', 'orderStatus', 'paymentStatus',
                'grandTotal', 'prepaidAmount', 'codAmount', 'amountDue', 'amountCollected', 'walletDeduction',
                'couponCode', 'couponDiscount', 'deliveryCharge', 'refundedAmount', 'itemCount', 'city', 'state', 'pincode'],
            orders.map(order => {
                const summary = orderPaymentSummary(order)
                const snapshot = order.delivery_address_snapshot || {}
                return [
                    order.orderId,
                    order.createdAt ? new Date(order.createdAt).toISOString() : '',
                    snapshot.name || order.userId?.name || '',
                    order.userId?.email || '',
                    snapshot.mobile || order.userId?.mobile || '',
                    order.orderStatus, order.payment_status,
                    summary.grandTotal, summary.prepaidAmount, summary.codAmount,
                    summary.amountDue, summary.amountCollected, summary.walletDeduction,
                    order.couponCode || '', money(order.couponDiscount), money(order.deliveryCharge),
                    summary.refundedAmount, order.items?.length || 0,
                    snapshot.city || '', snapshot.state || '', snapshot.pincode || '',
                ]
            }))
    } catch {
        return response.status(500).json({ message: 'Unable to export orders', error: true, success: false })
    }
}

export async function getAuditLogsController(request, response) {
    try {
        const { page, limit } = pagination(request.query)
        const search = cleanString(request.query.search, 80)
        const action = cleanString(request.query.action, 80)
        const entityType = cleanString(request.query.entityType, 60)
        const filter = {}
        if (action && action !== 'all') filter.action = action
        if (entityType && entityType !== 'all') filter.entityType = entityType
        const dates = dateRangeFilter(request.query)
        if (dates === null) return fail(response, 400, 'Invalid date filter')
        Object.assign(filter, dates)
        if (search) {
            const regex = { $regex: escapeRegex(search), $options: 'i' }
            filter.$or = [{ summary: regex }, { adminEmail: regex }, { action: regex }, { entityId: regex }]
        }
        const [data, total] = await Promise.all([
            AuditLogModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            AuditLogModel.countDocuments(filter),
        ])
        return response.json({
            success: true, error: false, data,
            total, page, limit, totalPages: Math.ceil(total / limit),
        })
    } catch {
        return response.status(500).json({ message: 'Unable to load audit logs', error: true, success: false })
    }
}

export async function getCustomerDetailAdmin(request, response) {
    try {
        const userId = String(request.params.userId || '')
        if (!isObjectId(userId)) return fail(response, 400, 'Invalid customer')
        const user = await UserModel.findById(userId).select(CUSTOMER_FIELDS).lean()
        if (!user) return fail(response, 404, 'Customer not found')

        const [totalOrders, deliveredOrders, cancelledOrders, spentAgg, recentOrders, wallet] = await Promise.all([
            OrderModel.countDocuments({ userId }),
            OrderModel.countDocuments({ userId, orderStatus: 'Delivered' }),
            OrderModel.countDocuments({ userId, orderStatus: 'Cancelled' }),
            OrderModel.aggregate([
                { $match: { userId: user._id, orderStatus: { $ne: 'Cancelled' } } },
                { $group: { _id: null, total: { $sum: '$totalAmt' } } }
            ]),
            OrderModel.find({ userId }).sort({ createdAt: -1 }).limit(15)
                .select('orderId orderStatus totalAmt prepaidAmount codAmount walletDeduction refundedAmount createdAt payment_status items')
                .lean(),
            WalletModel.findOne({ userId }).select('balance transactions updatedAt').lean()
        ])

        return response.json({
            success: true, error: false,
            data: {
                user,
                stats: { totalOrders, deliveredOrders, cancelledOrders, totalSpent: spentAgg[0]?.total || 0 },
                recentOrders: recentOrders.map(withPaymentSummary),
                wallet: wallet
                    ? { balance: wallet.balance, transactions: (wallet.transactions || []).slice(0, 50), updatedAt: wallet.updatedAt }
                    : { balance: 0, transactions: [] }
            }
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function toggleCustomerCOD(request, response) {
    try {
        const userId = String(request.params.userId || '')
        if (!isObjectId(userId)) return fail(response, 400, 'Invalid customer')
        if (userId === String(request.userId)) return fail(response, 400, 'You cannot change COD access for your own account')
        const user = await UserModel.findById(userId).select('name email role codRestricted isFraudBlocked').lean()
        if (!user) return fail(response, 404, 'Customer not found')
        if (user.role === 'ADMIN') return fail(response, 400, 'COD access cannot be restricted for an admin account')

        const requested = typeof request.body?.codRestricted === 'boolean'
            ? request.body.codRestricted
            : typeof request.body?.restricted === 'boolean'
                ? request.body.restricted
                : !user.codRestricted
        // Conditional update on the value just read, so two admins toggling
        // at once cannot silently overwrite each other.
        const updated = await UserModel.findOneAndUpdate(
            { _id: userId, codRestricted: user.codRestricted },
            { codRestricted: requested },
            { new: true }
        ).select('codRestricted isFraudBlocked').lean()
        if (!updated) return fail(response, 409, 'Customer was updated by someone else. Please refresh.')

        await logAdminAction(request, 'customer.cod', {
            entityType: 'user', entityId: userId,
            summary: `COD ${requested ? 'disabled' : 'enabled'} for ${user.email || user.name || userId}`,
            metadata: { codRestricted: requested },
        })
        return response.json({
            success: true, error: false,
            message: requested ? 'COD disabled for this customer' : 'COD enabled for this customer',
            data: { userId, codRestricted: updated.codRestricted, isFraudBlocked: !!updated.isFraudBlocked }
        })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function updateCustomerStatus(request, response) {
    try {
        const userId = String(request.params.userId || '')
        const status = cleanString(request.body?.status, 20)
        if (!isObjectId(userId)) return fail(response, 400, 'Invalid customer')
        if (!['Active', 'Inactive', 'Suspended'].includes(status)) return fail(response, 400, 'Invalid status')
        if (userId === String(request.userId)) return fail(response, 400, 'You cannot change your own account status')

        const target = await UserModel.findById(userId).select('name email role status').lean()
        if (!target) return fail(response, 404, 'Customer not found')
        if (target.role === 'ADMIN' && status !== 'Active') {
            const activeAdmins = await UserModel.countDocuments({ role: 'ADMIN', status: 'Active' })
            if (activeAdmins <= 1) return fail(response, 400, 'The last active admin cannot be deactivated')
        }

        const update = { status }
        // Suspending/deactivating revokes the refresh token so existing
        // sessions cannot silently renew; access tokens expire on their own.
        if (status !== 'Active') {
            update.refresh_token = ''
            update.forgot_password_otp = null
            update.forgot_password_expiry = null
        }
        const user = await UserModel.findByIdAndUpdate(userId, update, { new: true })
            .select(CUSTOMER_FIELDS).lean()
        if (!user) return fail(response, 404, 'Customer not found')

        await logAdminAction(request, 'customer.status', {
            entityType: 'user', entityId: userId,
            summary: `Account ${target.email || userId} ${target.status} → ${status}`,
            metadata: { from: target.status, to: status, role: target.role },
        })
        if (status === 'Suspended') {
            sendAdminAlert({
                title: 'Customer suspended',
                message: `${target.name || 'Customer'} (${target.email || 'no email'}) has been suspended.`,
                link: `/dashboard/customer/${userId}`, type: 'warning',
            }).catch(() => {})
        }
        return response.json({ success: true, error: false, message: `Account status set to ${status}`, data: user })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to complete this request', error: true, success: false })
    }
}

export async function adminWalletAdjust(request, response) {
    try {
        const userId = String(request.params.userId || '')
        const type = cleanString(request.body?.type, 10).toLowerCase()
        const amount = money(request.body?.amount)
        const reason = cleanString(request.body?.reason || request.body?.description, 300)
        if (!isObjectId(userId)) return fail(response, 400, 'Invalid customer')
        if (!['credit', 'debit'].includes(type) || !Number.isFinite(amount) || amount <= 0 || amount > ADMIN_WALLET_ADJUST_MAX) {
            return fail(response, 400, `Invalid wallet adjustment (amount must be between ₹0.01 and ₹${ADMIN_WALLET_ADJUST_MAX})`)
        }
        if (!reason) return fail(response, 400, 'A reason is required for wallet adjustments')
        const user = await UserModel.findById(userId).select('name email').lean()
        if (!user) return fail(response, 404, 'Customer not found')

        let wallet
        try {
            wallet = await adjustWalletInternal({ userId, type, amount, reason, reference: 'ADMIN' })
        } catch (error) {
            if (/insufficient/i.test(error.message)) return fail(response, 400, 'Insufficient wallet balance')
            throw error
        }

        await logAdminAction(request, 'wallet.adjust', {
            entityType: 'user', entityId: userId,
            summary: `Wallet ${type} ₹${amount} for ${user.email || userId}`,
            metadata: { type, amount, reason, balanceAfter: wallet.balance },
        })
        createNotification(
            userId,
            `Your wallet was ${type === 'credit' ? 'credited' : 'debited'} ₹${amount}. ${reason}`,
            'info', '/dashboard/myorders'
        ).catch(() => {})
        const plain = wallet.toObject()
        return response.json({
            success: true, error: false,
            message: `Wallet ${type === 'credit' ? 'credited' : 'debited'} ₹${amount}`,
            data: { ...plain, transactions: (plain.transactions || []).slice(0, 50) },
        })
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
                const r = await sendFreeTextWhatsApp(user.mobile, message.trim())
                if (r?.ok) sent++; else failed++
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
                const r = await sendFreeTextWhatsApp(user.mobile, personalised)
                if (r?.ok) sent++; else failed++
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
                    await sendEmail({ sendTo: user.email, subject: 'Your saree is waiting in your bag — Akshara Collection', html: premiumEmail({ title: 'Your Bag Is Waiting', greeting: `Namaste ${user.name || ''},`, intro: msg, rows: [['Items in your bag', String(cart.itemCount), true], ['Payment', 'Pay online in full or Cash on Delivery'], ['Return', 'Easy 7-day return']], note: 'Complete your order before your favourite saree sells out.', ctaText: 'Complete Your Order', ctaUrl: 'https://saree-shops-iota.vercel.app/' }) })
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
