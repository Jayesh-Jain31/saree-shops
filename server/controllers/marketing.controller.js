import BackInStockModel from '../models/backInStock.model.js'
import ProductModel from '../models/product.model.js'
import UserModel from '../models/user.model.js'
import OrderModel from '../models/order.model.js'
import ReviewModel from '../models/review.model.js'
import sendEmail from '../config/sendEmail.js'
import { sendFreeTextWhatsApp } from '../utils/whatsapp.js'
import { cleanString, escapeHtml, isObjectId } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const MAX_RECIPIENTS = 5000
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
// Plain-text campaign copy -> safe email HTML (all interpolated values escaped).
const textToHtml = (text) => `<p>${escapeHtml(text).replace(/\n/g, '<br/>')}</p>`
const storeUrl = () => String(process.env.STORE_URL || '').replace(/\/$/, '')

// ─── Back-in-Stock: Customer Subscribe ────────────────────────────────────────
export async function subscribeBackInStock(req, res) {
    try {
        const productId = String(req.body?.productId || '')
        const userId = req.userId
        if (!isObjectId(productId)) return res.status(400).json({ message: 'Valid productId required', error: true, success: false })

        const [user, product] = await Promise.all([
            UserModel.findById(userId).select('name email mobile').lean(),
            ProductModel.findById(productId).select('_id publish').lean(),
        ])
        if (!user) return res.status(404).json({ message: 'User not found', error: true, success: false })
        if (!product || product.publish === false) return res.status(404).json({ message: 'Product not found', error: true, success: false })

        const existing = await BackInStockModel.findOne({ productId, userId })
        if (existing && !existing.notified) return res.json({ message: "You're already on the notify list!", success: true, error: false })
        if (existing) {
            existing.notified = false
            existing.notifiedAt = null
            existing.mobile = user.mobile
            existing.email = user.email
            await existing.save()
        } else {
            await BackInStockModel.create({ productId, userId, mobile: user.mobile, email: user.email })
        }
        return res.json({ message: "You'll be notified when it's back in stock!", success: true, error: false })
    } catch {
        return res.status(500).json({ message: 'Unable to join the notify list', error: true, success: false })
    }
}

// ─── Back-in-Stock: Admin — list products with subscribers ────────────────────
export async function backInStockSubscribersAdmin(req, res) {
    try {
        const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 30))
        const agg = await BackInStockModel.aggregate([
            { $match: { notified: false } },
            { $group: { _id: '$productId', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
                $lookup: {
                    from: 'products', localField: '_id', foreignField: '_id',
                    as: 'product',
                    pipeline: [{ $project: { name: 1, image: 1, stock: 1 } }]
                }
            },
            { $unwind: { path: '$product', preserveNullAndEmpty: true } }
        ])
        const totalAgg = await BackInStockModel.aggregate([
            { $match: { notified: false } },
            { $group: { _id: '$productId' } },
            { $count: 'total' },
        ])
        return res.json({ data: agg, total: totalAgg[0]?.total || 0, page, limit, success: true, error: false })
    } catch {
        return res.status(500).json({ message: 'Unable to load subscribers', error: true, success: false })
    }
}

// ─── Back-in-Stock: Admin — trigger notify for a product ─────────────────────
export async function triggerBackInStockNotify(req, res) {
    try {
        const productId = String(req.body?.productId || '')
        if (!isObjectId(productId)) return res.status(400).json({ message: 'Valid productId required', error: true, success: false })

        const product = await ProductModel.findById(productId).select('name stock publish').lean()
        if (!product) return res.status(404).json({ message: 'Product not found', error: true, success: false })
        if (product.publish === false) return res.status(409).json({ message: 'Product is not published yet', error: true, success: false })
        if (product.stock !== null && product.stock !== undefined && Number(product.stock) <= 0) {
            return res.status(409).json({ message: 'Product is still out of stock', error: true, success: false })
        }

        const result = await notifyBackInStockSubscribers(productId, product.name)
        audit(req, 'marketing.back_in_stock_notify', 'product', productId,
            `Back-in-stock notify for "${product.name}": ${result.sent} sent, ${result.failed} failed`, result)
        return res.json({
            message: `Back-in-stock notifications for "${product.name}" — ✅ ${result.sent} sent, ❌ ${result.failed} failed`,
            data: result,
            success: true, error: false,
        })
    } catch {
        return res.status(500).json({ message: 'Unable to send notifications', error: true, success: false })
    }
}

// ─── Back-in-Stock: Internal helper (called from product controller) ──────────
// A subscriber is marked notified ONLY when a channel confirms delivery.
export async function notifyBackInStockSubscribers(productId, productName) {
    const result = { total: 0, sent: 0, failed: 0 }
    try {
        const subs = await BackInStockModel.find({ productId, notified: false }).limit(MAX_RECIPIENTS).lean()
        result.total = subs.length
        if (!subs.length) return result

        const url = storeUrl()
        const safeName = cleanString(productName, 200) || 'Your saree'
        const msg = `🎉 Good news! *${safeName}* is back in stock!${url ? `\n\nShop now before it sells out again → ${url}` : ''}`

        for (const sub of subs) {
            let delivered = false
            if (sub.mobile) {
                const wa = await sendFreeTextWhatsApp(sub.mobile, msg)
                if (wa?.ok) delivered = true
            }
            if (!delivered && sub.email) {
                const email = await sendEmail({
                    sendTo: sub.email,
                    subject: `${safeName} is back in stock!`,
                    html: `<p>Great news! <strong>${escapeHtml(safeName)}</strong> is back in stock.${url ? ` <a href="${escapeHtml(url)}">Shop now</a> before it sells out again!` : ''}</p>`,
                })
                if (email?.ok) delivered = true
            }
            if (delivered) {
                await BackInStockModel.updateOne({ _id: sub._id, notified: false }, { notified: true, notifiedAt: new Date() })
                result.sent++
            } else {
                result.failed++
            }
        }
        return result
    } catch (err) {
        console.error('[BackInStock] Notify error:', err.message)
        result.failed = Math.max(result.failed, result.total - result.sent)
        return result
    }
}

// ─── Email Newsletter Blast ───────────────────────────────────────────────────
export async function emailNewsletterController(req, res) {
    try {
        const subject = cleanString(req.body?.subject, 300)
        const html = typeof req.body?.html === 'string' ? req.body.html.slice(0, 100000) : ''
        const text = typeof req.body?.text === 'string' ? req.body.text.slice(0, 20000) : ''
        if (!subject) return res.status(400).json({ message: 'Subject required', error: true, success: false })
        if (!html.trim() && !text.trim()) return res.status(400).json({ message: 'Email body required', error: true, success: false })

        const users = await UserModel.find({ email: { $nin: [null, ''] }, status: 'Active' })
            .select('name email').limit(MAX_RECIPIENTS).lean()
        let sent = 0, failed = 0

        for (const user of users) {
            // Admin-supplied HTML is intentional markup; the per-user values
            // substituted into it are escaped.
            const personalised = html.trim()
                ? html.replace(/{{name}}/gi, escapeHtml(user.name || 'Customer')).replace(/{{email}}/gi, escapeHtml(user.email))
                : textToHtml(text.replace(/{{name}}/gi, user.name || 'Customer').replace(/{{email}}/gi, user.email))
            const result = await sendEmail({ sendTo: user.email, subject, html: personalised })
            if (result?.ok) sent++; else failed++
            await sleep(80)
        }

        audit(req, 'marketing.newsletter', 'marketing', 'newsletter',
            `Newsletter "${subject}": ${sent} sent, ${failed} failed`, { total: users.length, sent, failed })
        return res.json({
            message: `Newsletter sent — ✅ ${sent} delivered, ❌ ${failed} failed`,
            data: { total: users.length, sent, failed },
            success: true, error: false
        })
    } catch {
        return res.status(500).json({ message: 'Unable to send newsletter', error: true, success: false })
    }
}

// ─── Win-Back Campaign ────────────────────────────────────────────────────────
export async function winBackController(req, res) {
    try {
        const daysNum = Math.min(3650, Math.max(1, parseInt(req.body?.days) || 30))
        const customMsg = cleanString(req.body?.message, 2000)
        const cutoff = new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000)

        const recentUserIds = await OrderModel.distinct('userId', { createdAt: { $gt: cutoff } })
        const recentSet = new Set(recentUserIds.map(String))
        const oldUserIds = await OrderModel.distinct('userId', { createdAt: { $lte: cutoff } })
        const lapsedIds = oldUserIds.filter(id => !recentSet.has(String(id)))

        if (!lapsedIds.length) return res.json({
            message: 'No lapsed customers found',
            data: { total: 0, sent: 0, failed: 0 },
            success: true, error: false
        })

        const users = await UserModel.find({ _id: { $in: lapsedIds }, status: 'Active' })
            .select('name email mobile').limit(MAX_RECIPIENTS).lean()

        const defaultMsg = `💖 Hi {{name}}, we miss you at our store!\n\nIt's been a while since your last order. Come back and discover our latest saree collection — we have something special waiting for you! 🛍️`
        const msgTemplate = customMsg || defaultMsg

        let sent = 0, failed = 0
        for (const user of users) {
            const personalised = msgTemplate.replace(/{{name}}/gi, user.name || 'there')
            let delivered = false
            if (user.mobile) {
                const wa = await sendFreeTextWhatsApp(user.mobile, personalised)
                if (wa?.ok) delivered = true
            }
            if (!delivered && user.email) {
                const email = await sendEmail({
                    sendTo: user.email,
                    subject: 'We miss you! Come back for something special 💖',
                    html: textToHtml(personalised),
                })
                if (email?.ok) delivered = true
            }
            if (delivered) sent++; else failed++
            await sleep(100)
        }

        audit(req, 'marketing.win_back', 'marketing', 'win-back',
            `Win-back (${daysNum} days): ${sent} sent, ${failed} failed`, { total: users.length, sent, failed, daysNum })
        return res.json({
            message: `Win-back campaign done — ✅ ${sent} reached, ❌ ${failed} failed`,
            data: { total: users.length, sent, failed, daysNum },
            success: true, error: false
        })
    } catch {
        return res.status(500).json({ message: 'Unable to run win-back campaign', error: true, success: false })
    }
}

// ─── Review Request ───────────────────────────────────────────────────────────
export async function reviewRequestController(req, res) {
    try {
        const daysNum = Math.min(3650, Math.max(0, parseInt(req.body?.daysAfterDelivery ?? 3) || 0))
        const customMsg = cleanString(req.body?.message, 2000)
        const cutoff = new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000)

        const deliveredOrders = await OrderModel.find({
            orderStatus: 'Delivered',
            deliveredAt: { $ne: null, $lte: cutoff },
            reviewRequested: { $ne: true }
        }).populate('userId', 'name email mobile').limit(MAX_RECIPIENTS).lean()

        if (!deliveredOrders.length) return res.json({
            message: 'No eligible orders found',
            data: { total: 0, sent: 0, failed: 0 },
            success: true, error: false
        })

        const alreadyReviewed = await ReviewModel.distinct('userId', {
            productId: { $in: deliveredOrders.flatMap(o => (o.items || []).map(i => i.productId)) }
        })
        const reviewedSet = new Set(alreadyReviewed.map(String))

        const defaultMsg = `⭐ Hi {{name}}, how was your recent order from us?\n\nWe'd love to hear your feedback! Your review helps other shoppers and improves our service.\n\nTap here to leave a review: {{link}}`
        const msgTemplate = customMsg || defaultMsg
        const url = storeUrl()

        let sent = 0, failed = 0, skipped = 0
        for (const order of deliveredOrders) {
            const user = order.userId
            if (!user || reviewedSet.has(String(user._id))) { skipped++; continue }

            const personalised = msgTemplate
                .replace(/{{name}}/gi, user.name || 'Customer')
                .replace(/{{link}}/gi, `${url}/my-orders`)
                .replace(/{{orderId}}/gi, String(order.orderId || ''))

            let delivered = false
            if (user.mobile) {
                const wa = await sendFreeTextWhatsApp(user.mobile, personalised)
                if (wa?.ok) delivered = true
            }
            if (!delivered && user.email) {
                const email = await sendEmail({
                    sendTo: user.email,
                    subject: 'How was your order? Leave a review ⭐',
                    html: textToHtml(personalised),
                })
                if (email?.ok) delivered = true
            }

            if (delivered) {
                await OrderModel.updateOne({ _id: order._id, reviewRequested: { $ne: true } }, { reviewRequested: true })
                sent++
            } else {
                failed++
            }
            await sleep(100)
        }

        audit(req, 'marketing.review_request', 'marketing', 'review-request',
            `Review requests: ${sent} sent, ${failed} failed, ${skipped} skipped`,
            { total: deliveredOrders.length, sent, failed, skipped })
        return res.json({
            message: `Review requests sent — ✅ ${sent} sent, ❌ ${failed} failed`,
            data: { total: deliveredOrders.length, sent, failed, skipped },
            success: true, error: false
        })
    } catch {
        return res.status(500).json({ message: 'Unable to send review requests', error: true, success: false })
    }
}
