import FraudFlagModel from '../models/fraudFlag.model.js'
import UserModel from '../models/user.model.js'
import { assessUserRisk } from '../utils/fraudDetection.js'
import { logAdminAction } from '../utils/auditLog.js'
import { sendAdminAlert } from '../utils/adminAlerts.js'
import { cleanString, isObjectId } from '../utils/security.js'

const FLAG_STATUSES = ['flagged', 'cleared', 'blocked']
const RISK_LEVELS = ['low', 'medium', 'high', 'critical']
const FLAG_TYPES = ['order', 'user']
const fail = (res, status, message) => res.status(status).json({ message, error: true, success: false })
const clampPage = (value) => Math.min(10000, Math.max(1, parseInt(value) || 1))
const clampLimit = (value, fallback = 50) => Math.min(100, Math.max(1, parseInt(value) || fallback))

// Keep the user-level block in sync with their flags: blocked while any flag
// is blocked, unblocked only when no blocked flag remains.
async function syncUserFraudBlock(userId, reason = '') {
    const blockedCount = await FraudFlagModel.countDocuments({ userId, status: 'blocked' })
    const blocked = blockedCount > 0
    await UserModel.updateOne(
        { _id: userId },
        blocked
            ? { isFraudBlocked: true, fraudBlockedAt: new Date(), fraudBlockReason: cleanString(reason, 500) }
            : { isFraudBlocked: false, fraudBlockedAt: null, fraudBlockReason: '' }
    )
    return blocked
}

export const getFraudFlags = async (req, res) => {
    try {
        const type = cleanString(req.query.type, 20)
        const status = cleanString(req.query.status, 20) || 'all'
        const riskLevel = cleanString(req.query.riskLevel, 20)
        const page = clampPage(req.query.page)
        const limit = clampLimit(req.query.limit)
        const filter = {}
        if (type && type !== 'all') {
            if (!FLAG_TYPES.includes(type)) return fail(res, 400, 'Invalid flag type')
            filter.type = type
        }
        if (status !== 'all') {
            if (!FLAG_STATUSES.includes(status)) return fail(res, 400, 'Invalid flag status')
            filter.status = status
        }
        if (riskLevel && riskLevel !== 'all') {
            if (!RISK_LEVELS.includes(riskLevel)) return fail(res, 400, 'Invalid risk level')
            filter.riskLevel = riskLevel
        }

        const [flags, total] = await Promise.all([
            FraudFlagModel.find(filter)
                .populate('userId', 'name email mobile role status codRestricted isFraudBlocked createdAt')
                .populate('orderId', 'orderId totalAmt prepaidAmount codAmount payment_status orderStatus createdAt')
                .sort({ riskScore: -1, createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            FraudFlagModel.countDocuments(filter),
        ])

        return res.json({
            data: flags, total, page, totalPages: Math.ceil(total / limit),
            error: false, success: true,
        })
    } catch {
        return fail(res, 500, 'Unable to load fraud flags')
    }
}

export const getFraudStats = async (req, res) => {
    try {
        const [total, flagged, blocked, cleared, critical, high, medium, orderFlags, userFlags, blockedUsers] = await Promise.all([
            FraudFlagModel.countDocuments(),
            FraudFlagModel.countDocuments({ status: 'flagged' }),
            FraudFlagModel.countDocuments({ status: 'blocked' }),
            FraudFlagModel.countDocuments({ status: 'cleared' }),
            FraudFlagModel.countDocuments({ riskLevel: 'critical' }),
            FraudFlagModel.countDocuments({ riskLevel: 'high' }),
            FraudFlagModel.countDocuments({ riskLevel: 'medium' }),
            FraudFlagModel.countDocuments({ type: 'order' }),
            FraudFlagModel.countDocuments({ type: 'user' }),
            UserModel.countDocuments({ isFraudBlocked: true }),
        ])

        return res.json({
            data: { total, flagged, blocked, cleared, critical, high, medium, orderFlags, userFlags, blockedUsers },
            error: false, success: true,
        })
    } catch {
        return fail(res, 500, 'Unable to load fraud stats')
    }
}

export const updateFraudFlag = async (req, res) => {
    try {
        const id = String(req.params.id || '')
        const status = cleanString(req.body?.status, 20)
        const reviewNote = cleanString(req.body?.reviewNote, 500)
        if (!isObjectId(id)) return fail(res, 400, 'Invalid flag')
        if (!FLAG_STATUSES.includes(status)) return fail(res, 400, 'Invalid flag status')

        const flag = await FraudFlagModel.findById(id)
        if (!flag) return fail(res, 404, 'Flag not found')

        const targetUser = await UserModel.findById(flag.userId).select('name email role isFraudBlocked').lean()
        if (status === 'blocked') {
            if (String(flag.userId) === String(req.userId)) return fail(res, 400, 'You cannot fraud-block your own account')
            if (targetUser?.role === 'ADMIN') return fail(res, 400, 'Admin accounts cannot be fraud-blocked')
        }

        const previousStatus = flag.status
        flag.status = status
        flag.reviewNote = reviewNote
        flag.reviewedBy = req.userId
        flag.reviewedAt = new Date()
        await flag.save()

        // Blocking any flag (order or user) blocks the customer from COD /
        // Partial COD; clearing only unblocks when no blocked flag remains.
        const isFraudBlocked = await syncUserFraudBlock(flag.userId, reviewNote || `Fraud flag ${flag._id} blocked`)

        await logAdminAction(req, 'fraud.flag.update', {
            entityType: 'fraudFlag', entityId: String(flag._id),
            summary: `Fraud flag ${previousStatus} → ${status}`,
            metadata: { userId: String(flag.userId), type: flag.type, previousStatus, status, reviewNote, isFraudBlocked },
        })
        if (status === 'blocked' && previousStatus !== 'blocked') {
            sendAdminAlert({
                title: 'Customer fraud-blocked',
                message: `${targetUser?.name || 'Customer'} (${targetUser?.email || 'no email'}) is now blocked from COD orders.${reviewNote ? `\nReason: ${reviewNote}` : ''}`,
                link: '/dashboard/fraud-detection', type: 'warning',
            }).catch(() => {})
        }

        return res.json({ data: { ...flag.toObject(), isFraudBlocked }, error: false, success: true })
    } catch {
        return fail(res, 500, 'Unable to update fraud flag')
    }
}

export const runUserFraudScan = async (req, res) => {
    try {
        const limit = Math.min(500, Math.max(1, parseInt(req.body?.limit) || 200))
        const users = await UserModel.find({ role: { $ne: 'ADMIN' } })
            .select('name email mobile isFraudBlocked')
            .sort({ createdAt: -1 })
            .limit(limit)
            .lean()
        let flaggedCount = 0
        let updatedCount = 0
        let clearedCount = 0

        for (const user of users) {
            const { riskScore, riskLevel, reasons } = await assessUserRisk(user._id)
            const existing = await FraudFlagModel.findOne({ userId: user._id, type: 'user' }).sort({ createdAt: -1 })
            if (riskScore >= 30) {
                if (!existing) {
                    await FraudFlagModel.create({
                        type: 'user',
                        userId: user._id,
                        riskScore,
                        riskLevel,
                        reasons,
                        snapshot: { name: user.name, email: user.email, mobile: user.mobile },
                    })
                    flaggedCount++
                } else if (existing.status === 'flagged') {
                    existing.riskScore = riskScore
                    existing.riskLevel = riskLevel
                    existing.reasons = reasons
                    await existing.save()
                    updatedCount++
                }
                // Blocked/cleared flags were reviewed by an admin; a rescan
                // must not silently undo that decision.
            } else if (existing?.status === 'flagged') {
                // Risk has dropped below the threshold since the flag was
                // raised, so the stale flag no longer needs review.
                existing.riskScore = riskScore
                existing.riskLevel = riskLevel
                existing.reasons = reasons
                existing.status = 'cleared'
                existing.reviewNote = 'Auto-cleared on rescan: risk below threshold'
                existing.reviewedAt = new Date()
                await existing.save()
                clearedCount++
            }
        }

        await logAdminAction(req, 'fraud.scan', {
            entityType: 'fraudFlag', entityId: '',
            summary: `Fraud scan of ${users.length} users: ${flaggedCount} new, ${updatedCount} updated, ${clearedCount} auto-cleared`,
            metadata: { scanned: users.length, flaggedCount, updatedCount, clearedCount },
        })

        return res.json({
            message: `Scan complete. ${flaggedCount} new user(s) flagged, ${updatedCount} updated, ${clearedCount} auto-cleared.`,
            data: { scanned: users.length, flaggedCount, updatedCount, clearedCount },
            error: false, success: true,
        })
    } catch {
        return fail(res, 500, 'Unable to run fraud scan')
    }
}

export const deleteFraudFlag = async (req, res) => {
    try {
        const id = String(req.params.id || '')
        if (!isObjectId(id)) return fail(res, 400, 'Invalid flag')
        const flag = await FraudFlagModel.findByIdAndDelete(id).lean()
        if (!flag) return fail(res, 404, 'Flag not found')
        const isFraudBlocked = await syncUserFraudBlock(flag.userId)
        await logAdminAction(req, 'fraud.flag.delete', {
            entityType: 'fraudFlag', entityId: id,
            summary: `Fraud flag deleted (was ${flag.status})`,
            metadata: { userId: String(flag.userId), type: flag.type, previousStatus: flag.status, isFraudBlocked },
        })
        return res.json({ message: 'Flag removed', data: { isFraudBlocked }, error: false, success: true })
    } catch {
        return fail(res, 500, 'Unable to delete fraud flag')
    }
}
