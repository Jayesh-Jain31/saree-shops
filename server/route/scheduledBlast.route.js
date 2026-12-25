import { Router } from 'express'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import ScheduledBlastModel from '../models/scheduledBlast.model.js'
import CouponModel from '../models/coupon.model.js'
import { cleanString, isObjectId } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const fail = (res, status, message) => res.status(status).json({ message, error: true, success: false })

const blastRouter = Router()

blastRouter.post('/schedule', auth, admin, async (req, res) => {
    try {
        const couponCode = cleanString(req.body?.couponCode, 64).toUpperCase()
        const message = cleanString(req.body?.message, 1000)
        const note = cleanString(req.body?.note, 300)
        if (!couponCode) return fail(res, 400, 'Coupon code required')
        if (!message) return fail(res, 400, 'Message required')
        if (!req.body?.scheduledAt) return fail(res, 400, 'Schedule date/time required')

        const schedDate = new Date(req.body.scheduledAt)
        if (Number.isNaN(schedDate.getTime())) return fail(res, 400, 'Invalid date/time')
        if (schedDate <= new Date()) return fail(res, 400, 'Schedule time must be in the future')
        if (schedDate.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000) {
            return fail(res, 400, 'Schedule time must be within the next year')
        }

        const coupon = await CouponModel.findOne({ code: couponCode, isActive: true }).lean()
        if (!coupon) return fail(res, 404, `Coupon "${couponCode}" not found or inactive`)
        if (coupon.expiresAt && new Date(coupon.expiresAt) <= schedDate) {
            return fail(res, 400, 'This coupon expires before the scheduled blast time')
        }
        if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && (coupon.usageCount || 0) >= coupon.usageLimit) {
            return fail(res, 400, 'This coupon has already reached its usage limit')
        }

        const blast = await ScheduledBlastModel.create({
            couponCode: coupon.code,
            message,
            scheduledAt: schedDate,
            note,
            createdBy: req.userId
        })
        audit(req, 'scheduled_blast.schedule', 'scheduled_blast', String(blast._id),
            `Scheduled blast for coupon ${coupon.code}`, { scheduledAt: schedDate.toISOString() })

        return res.json({ message: `Blast scheduled for ${schedDate.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`, data: blast, success: true, error: false })
    } catch {
        return fail(res, 500, 'Unable to schedule blast')
    }
})

blastRouter.get('/list', auth, admin, async (req, res) => {
    try {
        const filter = {}
        if (['pending', 'sending', 'sent', 'failed', 'cancelled'].includes(req.query.status)) {
            filter.status = req.query.status
        }
        const search = cleanString(req.query.search, 100)
        if (search) filter.couponCode = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
        const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 30))
        const [blasts, total] = await Promise.all([
            ScheduledBlastModel.find(filter).sort({ scheduledAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            ScheduledBlastModel.countDocuments(filter),
        ])
        return res.json({ data: blasts, total, page, limit, success: true, error: false })
    } catch {
        return fail(res, 500, 'Unable to load scheduled blasts')
    }
})

blastRouter.put('/cancel/:id', auth, admin, async (req, res) => {
    try {
        if (!isObjectId(String(req.params.id || ''))) return fail(res, 404, 'Scheduled blast not found')
        // Atomic: only a still-pending blast can be cancelled.
        const blast = await ScheduledBlastModel.findOneAndUpdate(
            { _id: req.params.id, status: 'pending' },
            { status: 'cancelled' },
            { new: true }
        ).lean()
        if (!blast) return fail(res, 409, 'Scheduled blast not found or already sending/sent')
        audit(req, 'scheduled_blast.cancel', 'scheduled_blast', String(blast._id),
            `Cancelled blast for coupon ${blast.couponCode}`, {})
        return res.json({ message: 'Blast cancelled', data: blast, success: true, error: false })
    } catch {
        return fail(res, 500, 'Unable to cancel blast')
    }
})

blastRouter.delete('/:id', auth, admin, async (req, res) => {
    try {
        if (!isObjectId(String(req.params.id || ''))) return fail(res, 404, 'Scheduled blast not found')
        const blast = await ScheduledBlastModel.findById(req.params.id).lean()
        if (!blast) return fail(res, 404, 'Scheduled blast not found')
        if (['pending', 'sending'].includes(blast.status)) {
            return fail(res, 409, 'Cancel the blast before deleting it')
        }
        await ScheduledBlastModel.deleteOne({ _id: blast._id, status: blast.status })
        audit(req, 'scheduled_blast.delete', 'scheduled_blast', String(blast._id),
            `Deleted ${blast.status} blast for coupon ${blast.couponCode}`, {})
        return res.json({ message: 'Deleted', success: true, error: false })
    } catch {
        return fail(res, 500, 'Unable to delete blast')
    }
})

export default blastRouter
