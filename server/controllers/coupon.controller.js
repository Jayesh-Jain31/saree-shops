import CouponModel from '../models/coupon.model.js'
import { CheckoutError, quoteCoupon } from '../utils/checkoutPricing.js'
import { cleanString, isObjectId, money } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const csvCell = (value) => {
    let text = String(value ?? '')
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
}
const couponAdminFilter = (query = {}) => {
    const search = cleanString(query.search, 100)
    const filter = {}
    if (search) filter.code = { $regex: escapeRegex(search), $options: 'i' }
    if (query.status === 'active') filter.isActive = true
    if (query.status === 'inactive') filter.isActive = false
    return filter
}

const TYPES = new Set(['percentage', 'flat', 'free_shipping', 'first_order'])
const validCode = (code) => /^[A-Z0-9_-]{2,64}$/.test(code)
const boundedNumber = (value, fallback, min, max) => {
    if (value === undefined || value === null || value === '') return fallback
    const number = Number(value)
    return Number.isFinite(number) && number >= min && number <= max ? number : null
}
function couponFields(body = {}, existing = {}) {
    const code = cleanString(body.code ?? existing.code, 64).toUpperCase()
    const discountType = cleanString(body.discountType ?? existing.discountType ?? 'percentage', 32)
    if (!validCode(code) || !TYPES.has(discountType)) return null
    const isFreeShipping = discountType === 'free_shipping'
    const discountValue = isFreeShipping ? 0 : boundedNumber(body.discountValue ?? existing.discountValue, null, 0.01, discountType === 'flat' ? 1000000 : 100)
    const minOrderAmount = boundedNumber(body.minOrderAmount ?? existing.minOrderAmount, 0, 0, 10000000)
    const maxDiscount = body.maxDiscount === null || body.maxDiscount === '' ? null : boundedNumber(body.maxDiscount ?? existing.maxDiscount, null, 0.01, 1000000)
    const usageLimitRaw = body.usageLimit === null || body.usageLimit === '' ? null : boundedNumber(body.usageLimit ?? existing.usageLimit, null, 1, 1000000)
    const usageLimit = usageLimitRaw === null ? null : Math.floor(usageLimitRaw)
    if (discountValue === null || minOrderAmount === null || (body.maxDiscount && maxDiscount === null) || (body.usageLimit && usageLimit === null)) return null
    let expiresAt = body.expiresAt === undefined ? existing.expiresAt || null : body.expiresAt || null
    if (expiresAt) {
        expiresAt = new Date(expiresAt)
        if (Number.isNaN(expiresAt.getTime())) return null
        // A newly supplied expiry must be in the future (an already-expired
        // coupon can still be edited/deactivated without touching expiry).
        if (body.expiresAt !== undefined && expiresAt.getTime() <= Date.now()) return null
    }
    if (maxDiscount !== null && discountType === 'flat' && maxDiscount < discountValue) return null
    return {
        code, discountType, discountValue: money(discountValue), minOrderAmount: money(minOrderAmount),
        maxDiscount: maxDiscount === null ? null : money(maxDiscount), usageLimit,
        isActive: body.isActive === undefined ? existing.isActive !== false : body.isActive === true,
        expiresAt,
        razorpayOfferId: cleanString(body.razorpayOfferId ?? existing.razorpayOfferId, 128) || null,
    }
}

export async function validateCouponController(request, response) {
    try {
        const orderAmount = money(request.body?.orderAmount)
        if (!Number.isFinite(orderAmount) || orderAmount <= 0 || orderAmount > 10000000) {
            return response.status(400).json({ message: 'Invalid order amount', error: true, success: false })
        }
        const quote = await quoteCoupon({
            code: request.body?.code,
            userId: request.userId,
            amount: orderAmount,
            deliveryCharge: money(request.body?.deliveryCharge),
        })
        if (!quote.code) return response.status(400).json({ message: 'Coupon code is required', error: true, success: false })
        return response.json({
            message: quote.freeShipping ? 'Free shipping applied!' : 'Coupon applied successfully!',
            error: false, success: true,
            data: {
                code: quote.code,
                discountType: quote.coupon.discountType,
                discountValue: quote.coupon.discountValue,
                discountAmount: quote.discount,
                finalAmount: money(Math.max(0, orderAmount - quote.discount)),
                freeShipping: quote.freeShipping,
            },
        })
    } catch (error) {
        if (error instanceof CheckoutError) return response.status(error.status).json({ message: error.message, error: true, success: false })
        return response.status(500).json({ message: 'Unable to validate coupon', error: true, success: false })
    }
}

export async function getActiveCouponsPublic(request, response) {
    try {
        const now = new Date()
        const coupons = await CouponModel.find({
            isActive: true,
            discountType: { $ne: 'first_order' },
            $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        }).select('code discountType discountValue minOrderAmount maxDiscount expiresAt usageLimit usageCount').sort({ createdAt: -1 }).limit(50).lean()
        return response.json({
            message: 'Active coupons', error: false, success: true,
            data: coupons.filter(c => c.usageLimit === null || c.usageLimit === undefined || c.usageCount < c.usageLimit),
        })
    } catch { return response.status(500).json({ message: 'Unable to load coupons', error: true, success: false }) }
}

export async function getAllCouponsController(request, response) {
    try {
        const filter = couponAdminFilter(request.query)
        const hasPaging = request.query.page !== undefined || request.query.limit !== undefined
        const page = Math.min(10000, Math.max(1, parseInt(request.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit) || 50))
        const query = CouponModel.find(filter).sort({ createdAt: -1 })
        if (hasPaging) query.skip((page - 1) * limit).limit(limit)
        else query.limit(200)
        const [coupons, total] = await Promise.all([query.lean(), CouponModel.countDocuments(filter)])
        return response.json({ message: 'All coupons', error: false, success: true, data: coupons, total, page, limit })
    } catch { return response.status(500).json({ message: 'Unable to load coupons', error: true, success: false }) }
}

// GET /api/coupon/export.csv (admin, bounded)
export async function exportCouponsCsv(request, response) {
    try {
        const coupons = await CouponModel.find(couponAdminFilter(request.query))
            .sort({ createdAt: -1 }).limit(5000).lean()
        const header = ['Code', 'Discount Type', 'Discount Value', 'Min Order Amount', 'Max Discount', 'Usage Limit', 'Usage Count', 'Active', 'Expires At', 'Created At']
        const rows = coupons.map(c => [
            c.code, c.discountType, money(c.discountValue), money(c.minOrderAmount),
            c.maxDiscount === null || c.maxDiscount === undefined ? '' : money(c.maxDiscount),
            c.usageLimit === null || c.usageLimit === undefined ? '' : c.usageLimit,
            c.usageCount || 0, c.isActive ? 'yes' : 'no',
            c.expiresAt ? new Date(c.expiresAt).toISOString() : '',
            c.createdAt ? new Date(c.createdAt).toISOString() : '',
        ].map(csvCell).join(','))
        audit(request, 'coupon.export', 'coupon', '', `Exported ${coupons.length} coupons to CSV`, { count: coupons.length })
        response.setHeader('Content-Type', 'text/csv; charset=utf-8')
        response.setHeader('Content-Disposition', 'attachment; filename="coupons.csv"')
        return response.send([header.map(csvCell).join(','), ...rows].join('\n'))
    } catch { return response.status(500).json({ message: 'Unable to export coupons', error: true, success: false }) }
}

export async function createCouponController(request, response) {
    try {
        const fields = couponFields(request.body)
        if (!fields) return response.status(400).json({ message: 'Check the coupon details and try again', error: true, success: false })
        if (await CouponModel.exists({ code: fields.code })) return response.status(409).json({ message: 'Coupon code already exists', error: true, success: false })
        const coupon = await new CouponModel({ ...fields, usageCount: 0 }).save()
        audit(request, 'coupon.create', 'coupon', String(coupon._id),
            `Created coupon ${fields.code}`, { discountType: fields.discountType, discountValue: fields.discountValue })
        return response.json({ message: 'Coupon created successfully', error: false, success: true, data: coupon })
    } catch { return response.status(500).json({ message: 'Unable to create coupon', error: true, success: false }) }
}

export async function updateCouponController(request, response) {
    try {
        const id = String(request.body?._id || '')
        if (!isObjectId(id)) return response.status(400).json({ message: 'Coupon ID is required', error: true, success: false })
        const existing = await CouponModel.findById(id).lean()
        if (!existing) return response.status(404).json({ message: 'Coupon not found', error: true, success: false })
        const fields = couponFields(request.body, existing)
        if (!fields) return response.status(400).json({ message: 'Check the coupon details and try again', error: true, success: false })
        if (await CouponModel.exists({ code: fields.code, _id: { $ne: id } })) return response.status(409).json({ message: 'Coupon code already exists', error: true, success: false })
        if (fields.usageLimit !== null && fields.usageLimit < (existing.usageCount || 0)) {
            return response.status(400).json({ message: 'Usage limit cannot be below the number of times this coupon was already used', error: true, success: false })
        }
        const updated = await CouponModel.findByIdAndUpdate(id, fields, { new: true }).lean()
        audit(request, 'coupon.update', 'coupon', id,
            `Updated coupon ${fields.code}`, { discountType: fields.discountType, discountValue: fields.discountValue, isActive: fields.isActive })
        return response.json({ message: 'Coupon updated successfully', error: false, success: true, data: updated })
    } catch { return response.status(500).json({ message: 'Unable to update coupon', error: true, success: false }) }
}

export async function deleteCouponController(request, response) {
    try {
        const id = String(request.body?._id || '')
        if (!isObjectId(id)) return response.status(400).json({ message: 'Coupon ID is required', error: true, success: false })
        const deleted = await CouponModel.findByIdAndDelete(id)
        if (!deleted) return response.status(404).json({ message: 'Coupon not found', error: true, success: false })
        audit(request, 'coupon.delete', 'coupon', id, `Deleted coupon ${deleted.code}`, {})
        return response.json({ message: 'Coupon deleted successfully', error: false, success: true })
    } catch { return response.status(500).json({ message: 'Unable to delete coupon', error: true, success: false }) }
}
