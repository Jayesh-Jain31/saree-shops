import { GoogleGenerativeAI } from '@google/generative-ai'
import OrderModel from '../models/order.model.js'
import ProductModel from '../models/product.model.js'
import UserModel from '../models/user.model.js'
import CouponModel from '../models/coupon.model.js'
import { cleanString, isObjectId } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
// Mutating actions are propose-only by default. They run only when the
// request carries confirm:true AND the action type is allowlisted here.
const MUTATING_ACTIONS = new Set(['cancel_order', 'update_order_status', 'create_coupon', 'toggle_product'])
const READ_ONLY_ACTIONS = new Set(['find_order'])
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const orderQuery = (orderId) => {
    const id = cleanString(String(orderId ?? ''), 100)
    if (!id) return null
    return isObjectId(id) ? { $or: [{ orderId: id }, { _id: id }] } : { orderId: id }
}

let ai = null

function getGeminiClient() {
    if (!process.env.GEMINI_API_KEY) return null
    if (!ai) ai = new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
    return ai
}

async function gatherStoreContext() {
    const now = new Date()
    const todayStart  = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const weekStart   = new Date(now - 7  * 24 * 60 * 60 * 1000)
    const monthStart  = new Date(now.getFullYear(), now.getMonth(), 1)

    const [
        todayOrders, weekOrders, monthOrders, totalOrders,
        pendingOrders, confirmedOrders, shippedOrders,
        totalProducts, totalCustomers,
        recentOrders, topProducts,
        todayRev, weekRev, monthRev, totalRev,
        lowStockProducts, activeCoupons,
    ] = await Promise.all([
        OrderModel.countDocuments({ createdAt: { $gte: todayStart } }),
        OrderModel.countDocuments({ createdAt: { $gte: weekStart } }),
        OrderModel.countDocuments({ createdAt: { $gte: monthStart } }),
        OrderModel.countDocuments({}),
        OrderModel.countDocuments({ orderStatus: 'Pending' }),
        OrderModel.countDocuments({ orderStatus: 'Confirmed' }),
        OrderModel.countDocuments({ orderStatus: 'Shipped' }),
        ProductModel.countDocuments({ publish: true }),
        UserModel.countDocuments({ role: 'USER' }),
        OrderModel.find({}).sort({ createdAt: -1 }).limit(8)
            .select('orderId orderStatus totalAmt createdAt payment_status delivery_address_snapshot'),
        OrderModel.aggregate([
            { $unwind: '$items' },
            { $match: { 'items.isFreeGift': { $ne: true } } },
            { $group: { _id: '$items.product_details.name', orders: { $sum: 1 } } },
            { $sort: { orders: -1 } }, { $limit: 5 },
        ]),
        OrderModel.aggregate([{ $match: { createdAt: { $gte: todayStart }, payment_status: 'PAID' } }, { $group: { _id: null, t: { $sum: '$totalAmt' } } }]),
        OrderModel.aggregate([{ $match: { createdAt: { $gte: weekStart  }, payment_status: 'PAID' } }, { $group: { _id: null, t: { $sum: '$totalAmt' } } }]),
        OrderModel.aggregate([{ $match: { createdAt: { $gte: monthStart }, payment_status: 'PAID' } }, { $group: { _id: null, t: { $sum: '$totalAmt' } } }]),
        OrderModel.aggregate([{ $match: { payment_status: 'PAID' } },                                  { $group: { _id: null, t: { $sum: '$totalAmt' } } }]),
        ProductModel.find({ stock: { $lt: 5 }, publish: true }).select('name stock').limit(5),
        CouponModel.countDocuments({ isActive: true }),
    ])

    return {
        orders: { today: todayOrders, thisWeek: weekOrders, thisMonth: monthOrders, total: totalOrders, pending: pendingOrders, confirmed: confirmedOrders, shipped: shippedOrders },
        revenue: { today: todayRev[0]?.t || 0, thisWeek: weekRev[0]?.t || 0, thisMonth: monthRev[0]?.t || 0, total: totalRev[0]?.t || 0 },
        products: { active: totalProducts, lowStock: lowStockProducts.map(p => `${p.name} (${p.stock} left)`) },
        customers: { total: totalCustomers },
        activeCoupons,
        recentOrders: recentOrders.map(o => ({
            id: o.orderId, status: o.orderStatus, amount: o.totalAmt,
            date: new Date(o.createdAt).toLocaleDateString('en-IN'),
            customer: o.delivery_address_snapshot?.name || 'N/A',
            payment: o.payment_status,
        })),
        topProducts: topProducts.map(p => ({ name: p._id, orders: p.orders })),
    }
}

async function executeAction(action) {
    try {
        switch (action.type) {
            case 'cancel_order': {
                const query = orderQuery(action.orderId)
                if (!query) return { success: false, message: 'Order ID is required.' }
                const existing = await OrderModel.findOne(query).select('orderId orderStatus').lean()
                if (!existing) return { success: false, message: `Order "${action.orderId}" not found.` }
                if (['Delivered', 'Cancelled'].includes(existing.orderStatus)) {
                    return { success: false, message: `Order #${existing.orderId} is ${existing.orderStatus} and cannot be cancelled here.` }
                }
                const order = await OrderModel.findOneAndUpdate(
                    { _id: existing._id, orderStatus: existing.orderStatus },
                    { orderStatus: 'Cancelled' }, { new: true }
                )
                if (!order) return { success: false, message: 'Order changed in the meantime. Please refresh.' }
                return { success: true, message: `Order #${order.orderId} has been cancelled.` }
            }
            case 'update_order_status': {
                const validStatuses = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled']
                if (!validStatuses.includes(action.status)) return { success: false, message: `Invalid status "${action.status}".` }
                const query = orderQuery(action.orderId)
                if (!query) return { success: false, message: 'Order ID is required.' }
                const existing = await OrderModel.findOne(query).select('orderId orderStatus').lean()
                if (!existing) return { success: false, message: `Order "${action.orderId}" not found.` }
                if (['Delivered', 'Cancelled'].includes(existing.orderStatus) && action.status !== existing.orderStatus) {
                    return { success: false, message: `Order #${existing.orderId} is ${existing.orderStatus} and cannot be changed here.` }
                }
                const order = await OrderModel.findOneAndUpdate(
                    { _id: existing._id, orderStatus: existing.orderStatus },
                    { orderStatus: action.status }, { new: true }
                )
                if (!order) return { success: false, message: 'Order changed in the meantime. Please refresh.' }
                return { success: true, message: `Order #${order.orderId} status → ${action.status}.` }
            }
            case 'find_order': {
                const query = orderQuery(action.orderId)
                if (!query) return { success: false, message: 'Order ID is required.' }
                const order = await OrderModel.findOne(query).select('orderId orderStatus totalAmt createdAt payment_status delivery_address_snapshot items')
                if (!order) return { success: false, message: `Order "${action.orderId}" not found.` }
                return {
                    success: true,
                    data: {
                        id: order.orderId, status: order.orderStatus,
                        amount: order.totalAmt, payment: order.payment_status,
                        customer: order.delivery_address_snapshot?.name,
                        date: new Date(order.createdAt).toLocaleDateString('en-IN'),
                        items: order.items.map(i => `${i.product_details?.name} x${i.quantity}`).join(', '),
                    }
                }
            }
            case 'create_coupon': {
                const code = cleanString(String(action.code ?? ''), 64).toUpperCase()
                const discountType = ['percentage', 'flat'].includes(action.discountType) ? action.discountType : 'percentage'
                const discountValue = Number(action.discountValue)
                const minOrderAmount = Number(action.minOrderAmount ?? 0)
                const maxUses = Number(action.maxUses ?? action.usageLimit ?? 100)
                if (!/^[A-Z0-9_-]{2,64}$/.test(code)) return { success: false, message: 'Coupon code must be 2-64 letters, numbers, - or _.' }
                if (!Number.isFinite(discountValue) || discountValue <= 0 || discountValue > (discountType === 'percentage' ? 100 : 1000000)) {
                    return { success: false, message: 'Coupon discount value is out of range.' }
                }
                if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0 || minOrderAmount > 10000000) return { success: false, message: 'Coupon minimum order amount is out of range.' }
                if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000000) return { success: false, message: 'Coupon usage limit is out of range.' }
                const existing = await CouponModel.findOne({ code })
                if (existing) return { success: false, message: `Coupon "${code}" already exists.` }
                const coupon = await CouponModel.create({
                    code,
                    discountType,
                    discountValue,
                    minOrderAmount,
                    usageLimit: maxUses,
                    isActive: true,
                })
                return { success: true, message: `Coupon **${coupon.code}** created! ${coupon.discountType === 'percentage' ? coupon.discountValue + '%' : '₹' + coupon.discountValue} off, min order ₹${coupon.minOrderAmount}.` }
            }
            case 'toggle_product': {
                const productId = String(action.productId || '')
                const productName = cleanString(String(action.productName ?? ''), 200)
                if (!isObjectId(productId) && !productName) return { success: false, message: 'Product ID or name is required.' }
                if (action.publish !== undefined && typeof action.publish !== 'boolean') return { success: false, message: 'publish must be true or false.' }
                const product = isObjectId(productId)
                    ? await ProductModel.findById(productId)
                    : await ProductModel.findOne({ name: { $regex: escapeRegex(productName), $options: 'i' } })
                if (!product) return { success: false, message: 'Product not found.' }
                product.publish = action.publish !== undefined ? action.publish : !product.publish
                await product.save()
                return { success: true, message: `Product "${product.name}" is now ${product.publish ? 'published' : 'unpublished'}.` }
            }
            default:
                return { success: false, message: 'Unknown action type.' }
        }
    } catch (err) {
        return { success: false, message: err.message }
    }
}

export async function aiAgentChat(req, res) {
    try {
        const { message, history = [], confirm = false, action: requestedAction = null } = req.body || {}

        // Direct confirmed action (admin tapped Confirm on a proposal).
        // Runs only for allowlisted mutating actions, and is audited.
        if (requestedAction && typeof requestedAction === 'object') {
            if (confirm !== true) {
                return res.json({
                    success: true,
                    response: 'This action needs your confirmation before anything changes.',
                    action: { success: false, proposed: true, requiresConfirmation: true, action: requestedAction },
                    proposedAction: requestedAction,
                })
            }
            if (!MUTATING_ACTIONS.has(requestedAction.type) && !READ_ONLY_ACTIONS.has(requestedAction.type)) {
                return res.status(400).json({ success: false, message: 'That action is not allowed.' })
            }
            const result = await executeAction(requestedAction)
            if (MUTATING_ACTIONS.has(requestedAction.type)) {
                audit(req, `ai_agent.${requestedAction.type}`, 'ai_agent', String(requestedAction.orderId || requestedAction.code || requestedAction.productId || requestedAction.productName || ''),
                    `AI agent confirmed action ${requestedAction.type}: ${result.success ? 'done' : 'failed'}`,
                    { action: requestedAction.type, success: result.success })
            }
            return res.json({
                success: result.success,
                response: result.message || (result.success ? 'Done.' : 'That action could not be completed.'),
                action: result,
            })
        }

        if (typeof message !== 'string' || !message.trim() || message.length > 4000) {
            return res.status(400).json({ success: false, message: 'Message required (max 4000 characters)' })
        }

        const ctx = await gatherStoreContext()
        const istTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })

        const systemPrompt = `You are Aria, a smart AI admin assistant for a premium saree e-commerce store. You help the admin manage orders, analytics, inventory, and coupons.

Current Store Snapshot (${istTime} IST):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ORDERS
• Today: ${ctx.orders.today} | This week: ${ctx.orders.thisWeek} | This month: ${ctx.orders.thisMonth} | Total: ${ctx.orders.total}
• Pending: ${ctx.orders.pending} | Confirmed: ${ctx.orders.confirmed} | Shipped: ${ctx.orders.shipped}

REVENUE (Online paid orders only)
• Today: ₹${ctx.revenue.today.toLocaleString('en-IN')} | This week: ₹${ctx.revenue.thisWeek.toLocaleString('en-IN')}
• This month: ₹${ctx.revenue.thisMonth.toLocaleString('en-IN')} | All time: ₹${ctx.revenue.total.toLocaleString('en-IN')}

PRODUCTS & CUSTOMERS
• Active products: ${ctx.products.active} | Total customers: ${ctx.customers.total} | Active coupons: ${ctx.activeCoupons}
• Low stock (< 5 units): ${ctx.products.lowStock.length ? ctx.products.lowStock.join(', ') : 'None'}

TOP SELLING PRODUCTS
${ctx.topProducts.map((p, i) => `${i + 1}. ${p.name} — ${p.orders} orders`).join('\n')}

RECENT ORDERS
${ctx.recentOrders.map(o => `• #${o.id} | ${o.customer} | ₹${o.amount} | ${o.status} | ${o.date}`).join('\n')}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

IMPORTANT — If the admin asks you to perform an action, include a JSON action block at the END of your response like this:
<<<ACTION>>>
{"type": "action_type", "param": "value"}
<<<END>>>

Available actions:
• cancel_order:         {"type":"cancel_order","orderId":"ORD-123"}
• update_order_status:  {"type":"update_order_status","orderId":"ORD-123","status":"Confirmed"}  (statuses: Pending/Confirmed/Shipped/Out for Delivery/Delivered/Cancelled)
• find_order:           {"type":"find_order","orderId":"ORD-123"}
• create_coupon:        {"type":"create_coupon","code":"SAVE20","discountType":"percentage","discountValue":20,"minOrderAmount":500,"maxUses":100}
• toggle_product:       {"type":"toggle_product","productName":"Silk Saree","publish":false}

Rules:
- Be concise and friendly. Use bullet points and emojis for readability.
- Format all prices in Indian Rupee style (₹1,000).
- If you don't know something, say so — don't make up data.
- Only include an ACTION block if a real action should be taken. Do NOT include it for read-only questions.
- Mutating actions are PROPOSALS only: nothing changes until the admin confirms. Never claim an action is done; say it is ready for confirmation.
- Respond in the same language the admin uses.`

        // Build conversation history — starts with system context as first user turn,
        // then alternate user/model turns. Gemini requires history to start with 'user'.
        const chatHistory = []

        // Inject system prompt as initial user/model exchange so it's always in context
        chatHistory.push({ role: 'user', parts: [{ text: systemPrompt }] })
        chatHistory.push({ role: 'model', parts: [{ text: 'Understood! I am Aria, your AI admin assistant. How can I help you today?' }] })

        // Append actual conversation history (exclude the current message — last entry)
        const safeHistory = Array.isArray(history) ? history : []
        const prevHistory = safeHistory.slice(0, -1).slice(-10)
        for (const h of prevHistory) {
            if (!h || typeof h.content !== 'string' || !h.content.trim()) continue
            chatHistory.push({
                role: h.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: h.content.slice(0, 4000) }],
            })
        }

        const gemini = getGeminiClient()
        if (!gemini) {
            return res.status(503).json({
                success: false,
                message: 'AI agent is not configured. Please add GEMINI_API_KEY in the backend environment variables.'
            })
        }

        const model = gemini.getGenerativeModel({
            model: 'gemini-2.5-flash',
            generationConfig: {
                maxOutputTokens: 8192,
            },
        })

        const response = await model.generateContent({
            contents: [
                ...chatHistory,
                { role: 'user', parts: [{ text: message }] }
            ],
        })

        let responseText = response.response.text()

        let actionResult = null
        let proposedAction = null
        const actionMatch = responseText.match(/<<<ACTION>>>([\s\S]*?)<<<END>>>/)
        if (actionMatch) {
            try {
                const actionJson = JSON.parse(actionMatch[1].trim())
                responseText = responseText.replace(/<<<ACTION>>>([\s\S]*?)<<<END>>>/, '').trim()
                if (READ_ONLY_ACTIONS.has(actionJson.type)) {
                    actionResult = await executeAction(actionJson)
                    if (actionResult?.message) responseText += `\n\n${actionResult.message}`
                } else if (MUTATING_ACTIONS.has(actionJson.type) && confirm === true) {
                    actionResult = await executeAction(actionJson)
                    audit(req, `ai_agent.${actionJson.type}`, 'ai_agent', String(actionJson.orderId || actionJson.code || actionJson.productId || actionJson.productName || ''),
                        `AI agent confirmed action ${actionJson.type}: ${actionResult.success ? 'done' : 'failed'}`,
                        { action: actionJson.type, success: actionResult.success })
                    if (actionResult?.message) responseText += `\n\n✅ **${actionResult.message}**`
                } else if (MUTATING_ACTIONS.has(actionJson.type)) {
                    // Propose-only: no DB mutation from chat without confirm:true.
                    proposedAction = actionJson
                    actionResult = {
                        success: false,
                        proposed: true,
                        requiresConfirmation: true,
                        action: actionJson,
                        message: 'Proposed only — nothing has changed yet. Confirm to apply.',
                    }
                    responseText += `\n\n⏸️ **Proposed action (not done yet):** ${actionJson.type}. Please confirm to apply it.`
                } else {
                    actionResult = { success: false, message: 'That action is not allowed.' }
                }
            } catch (e) {
                if (process.env.NODE_ENV !== 'production') console.error('[AI] Action parse error:', e.message)
            }
        }

        return res.json({ success: true, response: responseText, action: actionResult, proposedAction })
    } catch (error) {
        if (process.env.NODE_ENV !== 'production') console.error('[AI Agent] Error:', error.message)
        return res.status(500).json({ success: false, message: 'AI agent is unavailable. Please try again.' })
    }
}
