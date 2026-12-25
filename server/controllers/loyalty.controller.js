import LoyaltyModel from '../models/loyalty.model.js'
import SettingModel from '../models/settings.model.js'
import OrderModel from '../models/order.model.js'
import UserModel from '../models/user.model.js'
import { cleanString, isObjectId } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const csvCell = (value) => {
    let text = String(value ?? '')
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
}
const loyaltySearchFilter = async (search) => {
    const term = cleanString(search, 100)
    if (!term) return {}
    const regex = { $regex: escapeRegex(term), $options: 'i' }
    const users = await UserModel.find({ $or: [{ name: regex }, { email: regex }, { mobile: regex }] })
        .select('_id').limit(1000).lean()
    return { userId: { $in: users.map(u => u._id) } }
}

export const getLoyaltySettings = async () => {
    const keys = ['loyalty_earn_per_100', 'loyalty_point_value', 'loyalty_min_redeem', 'loyalty_max_redeem_pct']
    const settings = await SettingModel.find({ key: { $in: keys } })
    const map = {}
    settings.forEach(s => { map[s.key] = parseFloat(s.value) || 0 })
    const positive = (value, fallback, max) => Number.isFinite(value) && value > 0 ? Math.min(value, max) : fallback
    return {
        earnPer100: positive(map['loyalty_earn_per_100'], 10, 1000),
        pointValue: positive(map['loyalty_point_value'], 0.25, 100),
        minRedeem: Math.floor(positive(map['loyalty_min_redeem'], 50, 1000000)),
        maxRedeemPct: positive(map['loyalty_max_redeem_pct'], 50, 100),
    }
}

export const getMyLoyalty = async (req, res) => {
    try {
        const userId = req.userId
        let loyalty = await LoyaltyModel.findOne({ userId })
        if (!loyalty) loyalty = { points: 0, totalEarned: 0, totalRedeemed: 0, transactions: [] }
        const settings = await getLoyaltySettings()
        return res.json({
            data: {
                points: loyalty.points || 0,
                totalEarned: loyalty.totalEarned || 0,
                totalRedeemed: loyalty.totalRedeemed || 0,
                transactions: (loyalty.transactions || []).slice(0, 50),
                settings,
                rupeeValue: parseFloat(((loyalty.points || 0) * settings.pointValue).toFixed(2))
            },
            error: false, success: true
        })
    } catch (e) {
        return res.status(500).json({ message: 'Unable to process loyalty request', error: true, success: false })
    }
}

export const redeemPreview = async (req, res) => {
    try {
        const userId = req.userId
        const orderAmount = Math.max(0, Number(req.body?.orderAmount) || 0)
        const pointsToRedeem = Math.max(0, Math.floor(Number(req.body?.pointsToRedeem) || 0))
        const settings = await getLoyaltySettings()
        const loyalty = await LoyaltyModel.findOne({ userId })
        const availablePoints = loyalty?.points || 0

        if (availablePoints < settings.minRedeem) {
            return res.json({ eligible: false, message: `Minimum ${settings.minRedeem} points required to redeem`, data: null, error: false, success: true })
        }

        const maxByPct = Math.floor((orderAmount * settings.maxRedeemPct) / 100 / settings.pointValue)
        const maxRedeemable = Math.min(availablePoints, maxByPct)
        const toRedeem = pointsToRedeem ? Math.min(pointsToRedeem, maxRedeemable) : maxRedeemable
        const discount = parseFloat((toRedeem * settings.pointValue).toFixed(2))

        return res.json({
            eligible: true,
            data: { availablePoints, toRedeem, discount, maxRedeemable, pointValue: settings.pointValue },
            error: false, success: true
        })
    } catch (e) {
        return res.status(500).json({ message: 'Unable to process loyalty request', error: true, success: false })
    }
}

export const getMyPendingLoyalty = async (req, res) => {
    try {
        const userId = req.userId
        const settings = await getLoyaltySettings()

        const returnPeriodSetting = await SettingModel.findOne({ key: 'loyalty_return_period_days' }).lean()
        const returnPeriodDays = parseInt(returnPeriodSetting?.value) || 7

        const pendingOrders = await OrderModel.find({
            userId,
            loyaltyPointsPending: { $gt: 0 },
            loyaltyPointsProcessed: { $ne: true }
        }).select('orderId loyaltyPointsPending orderStatus deliveredAt createdAt totalAmt').sort({ createdAt: -1 }).lean()

        const now = Date.now()
        const items = pendingOrders.map(o => {
            const baseDate = o.deliveredAt ? new Date(o.deliveredAt) : new Date(new Date(o.createdAt).getTime() + 15 * 24 * 60 * 60 * 1000)
            const creditDate = new Date(baseDate.getTime() + returnPeriodDays * 24 * 60 * 60 * 1000)
            const daysLeft = Math.max(0, Math.ceil((creditDate - now) / (24 * 60 * 60 * 1000)))
            const rupeeValue = parseFloat((o.loyaltyPointsPending * settings.pointValue).toFixed(2))
            return {
                orderId: o.orderId,
                points: o.loyaltyPointsPending,
                rupeeValue,
                orderStatus: o.orderStatus,
                creditDate: creditDate.toISOString(),
                daysLeft,
                ready: daysLeft === 0
            }
        })

        const totalPendingRupees = parseFloat(items.reduce((s, i) => s + i.rupeeValue, 0).toFixed(2))

        return res.json({
            data: { items, totalPendingRupees, returnPeriodDays, pointValue: settings.pointValue },
            error: false, success: true
        })
    } catch (e) {
        return res.status(500).json({ message: 'Unable to process loyalty request', error: true, success: false })
    }
}

export const getPendingPointsCount = async (orderAmount) => {
    try {
        const settings = await getLoyaltySettings()
        return Math.floor((orderAmount / 100) * settings.earnPer100)
    } catch { return Math.floor(orderAmount / 10) }
}

const applyLoyaltyChange = async (userId, pointsDelta, type, description, reference = '') => {
    const points = Math.floor(Math.abs(Number(pointsDelta) || 0))
    if (!points) return null
    await LoyaltyModel.updateOne({ userId }, { $setOnInsert: { userId, points: 0, totalEarned: 0, totalRedeemed: 0, transactions: [] } }, { upsert: true })
    const isDebit = pointsDelta < 0
    const filter = isDebit ? { userId, points: { $gte: points } } : { userId }
    const loyalty = await LoyaltyModel.findOneAndUpdate(filter, [
        { $set: {
            points: { $add: ['$points', isDebit ? -points : points] },
            totalEarned: { $add: ['$totalEarned', !isDebit && type === 'earned' ? points : 0] },
            totalRedeemed: { $add: ['$totalRedeemed', isDebit && type === 'redeemed' ? points : 0] },
        } },
        { $set: { transactions: { $slice: [{ $concatArrays: [[{
            type, points: isDebit ? -points : points,
            description: String(description || '').slice(0, 300),
            reference: String(reference || '').slice(0, 120),
            balanceAfter: '$points', createdAt: new Date(),
        }], '$transactions'] }, 500] } } },
    ], { new: true })
    if (!loyalty) throw new Error('Insufficient loyalty points')
    return loyalty
}

export const earnPointsInternal = async (userId, orderAmount, orderId) => {
    const settings = await getLoyaltySettings()
    const pointsEarned = Math.floor((Math.max(0, Number(orderAmount) || 0) / 100) * settings.earnPer100)
    if (pointsEarned <= 0) return 0
    await applyLoyaltyChange(userId, pointsEarned, 'earned', `Earned for order ${orderId}`, orderId)
    return pointsEarned
}

export const redeemPointsInternal = async (userId, pointsToRedeem, orderId) => {
    const points = Math.floor(Number(pointsToRedeem) || 0)
    if (points <= 0) return 0
    const settings = await getLoyaltySettings()
    await applyLoyaltyChange(userId, -points, 'redeemed', `Redeemed for order ${orderId}`, orderId)
    return Math.round(points * settings.pointValue * 100) / 100
}

export const restorePointsInternal = async (userId, pointsToRestore, orderId) => {
    const points = Math.floor(Number(pointsToRestore) || 0)
    if (points <= 0) return 0
    await applyLoyaltyChange(userId, points, 'bonus', `Points restored for order ${orderId}`, orderId)
    return points
}

export const deductPointsInternal = async (userId, points, reason, reference) => {
    const amount = Math.floor(Number(points) || 0)
    if (amount <= 0) return
    const loyalty = await LoyaltyModel.findOne({ userId }).select('points').lean()
    const deduct = Math.min(loyalty?.points || 0, amount)
    if (deduct > 0) await applyLoyaltyChange(userId, -deduct, 'deducted', reason || 'Points deducted', reference || '')
}

export const getAllLoyalty = async (req, res) => {
    try {
        const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50))
        const skip = (page - 1) * limit
        const filter = await loyaltySearchFilter(req.query.search)
        const [loyalties, total] = await Promise.all([
            LoyaltyModel.find(filter).populate('userId', 'name email mobile').sort({ points: -1 }).skip(skip).limit(limit).lean(),
            LoyaltyModel.countDocuments(filter)
        ])
        return res.json({ data: loyalties, total, page, limit, pages: Math.ceil(total / limit), error: false, success: true })
    } catch (e) {
        return res.status(500).json({ message: 'Unable to process loyalty request', error: true, success: false })
    }
}

export const adminAdjustPoints = async (req, res) => {
    try {
        const userId = String(req.body?.userId || '')
        const rawPoints = Number(req.body?.points)
        const reason = cleanString(req.body?.reason, 300)
        if (!isObjectId(userId) || !Number.isInteger(rawPoints) || rawPoints === 0 ||
            Math.abs(rawPoints) > 1000000 || !reason) {
            return res.status(400).json({ message: 'Valid userId, whole-number points and a reason are required', error: true, success: false })
        }
        if (!(await UserModel.exists({ _id: userId }))) {
            return res.status(404).json({ message: 'Customer not found', error: true, success: false })
        }
        const loyalty = await applyLoyaltyChange(userId, rawPoints, rawPoints > 0 ? 'bonus' : 'deducted', reason, 'admin')
        audit(req, 'loyalty.adjust', 'loyalty', userId,
            `Adjusted loyalty points by ${rawPoints}: ${reason}`,
            { points: rawPoints, reason, balanceAfter: loyalty?.points })
        return res.json({ message: `Points adjusted by ${rawPoints}`, data: loyalty, error: false, success: true })
    } catch (e) {
        const message = e?.message === 'Insufficient loyalty points'
            ? 'Customer does not have that many points to deduct'
            : 'Unable to adjust points'
        return res.status(400).json({ message, error: true, success: false })
    }
}

// GET /api/loyalty/admin/export.csv (admin, bounded)
export const exportLoyaltyCsv = async (req, res) => {
    try {
        const filter = await loyaltySearchFilter(req.query.search)
        const loyalties = await LoyaltyModel.find(filter)
            .populate('userId', 'name email mobile')
            .sort({ points: -1 }).limit(5000).lean()
        const header = ['Customer', 'Email', 'Mobile', 'Points', 'Total Earned', 'Total Redeemed', 'Updated At']
        const rows = loyalties.map(l => [
            l.userId?.name || '', l.userId?.email || '', l.userId?.mobile || '',
            l.points || 0, l.totalEarned || 0, l.totalRedeemed || 0,
            l.updatedAt ? new Date(l.updatedAt).toISOString() : '',
        ].map(csvCell).join(','))
        audit(req, 'loyalty.export', 'loyalty', '', `Exported ${loyalties.length} loyalty balances to CSV`, { count: loyalties.length })
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', 'attachment; filename="loyalty.csv"')
        return res.send([header.map(csvCell).join(','), ...rows].join('\n'))
    } catch { return res.status(500).json({ message: 'Unable to export loyalty balances', error: true, success: false }) }
}
