import FreeGiftModel from '../models/freeGift.model.js'
import ProductModel from '../models/product.model.js'
import { cleanString, isObjectId } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
// publish + stock must be populated so selection can enforce them everywhere
// (active, progress and checkout all go through the helpers below).
const POPULATE = 'name image price discount publish stock'

function normaliseGift(gift) {
    if (!gift) return null
    const g = gift.toObject ? gift.toObject() : { ...gift }
    if (!g.productId && g.customGift?.name) {
        g.isCustomGift = true
        g.productId = {
            _id: g._id,
            name: g.customGift.name,
            image: g.customGift.image ? [g.customGift.image] : [],
            price: g.customGift.price || 0,
            discount: 0,
            // Not a real product: checkout must not try to reserve stock for
            // the gift document id. It is shown to the customer as a gift,
            // but only real-product gifts are added as order items.
            publish: false,
            stock: null,
        }
    }
    return g
}

// Shared usability rule: active window is filtered in the query; here a gift
// is usable only as a custom gift, or a published product with stock left
// (stock null/undefined = unlimited).
function isUsableGift(gift) {
    if (!gift) return false
    if (gift.productId && typeof gift.productId === 'object') {
        if (gift.productId.publish !== true) return false
        const stock = gift.productId.stock
        return stock === null || stock === undefined || Number(stock) > 0
    }
    return Boolean(gift.customGift?.name)
}

async function fetchUsableGifts() {
    const now = new Date()
    const gifts = await FreeGiftModel.find({
        isActive: true,
        $or: [{ startDate: null }, { startDate: { $lte: now } }],
        $and: [{ $or: [{ endDate: null }, { endDate: { $gte: now } }] }],
    }).populate('productId', POPULATE).sort({ minOrderAmount: 1, createdAt: -1 }).limit(100).lean()
    return gifts.filter(isUsableGift)
}

const validCartAmount = (value) => {
    const amount = Number(value)
    return Number.isFinite(amount) && amount >= 0 && amount <= 10000000 ? amount : 0
}

// ── Internal helper used by checkout pricing ─────────────────────────────────
// Highest qualifying threshold wins (same rule as the progress endpoint).
export async function getActiveFreeGiftInternal(cartAmount = 0) {
    try {
        const amount = validCartAmount(cartAmount)
        const qualified = (await fetchUsableGifts()).filter(g => Number(g.minOrderAmount || 0) <= amount)
        if (!qualified.length) return null
        return normaliseGift(qualified[qualified.length - 1])
    } catch { return null }
}

// GET /api/free-gift/active?cartAmount=X  (public)
export async function getActiveFreeGift(req, res) {
    try {
        const gift = await getActiveFreeGiftInternal(validCartAmount(req.query.cartAmount))
        return res.json({ success: true, data: gift || null })
    } catch {
        return res.status(500).json({ success: false, message: 'Unable to load free gift offer' })
    }
}

// GET /api/free-gift/progress?cartAmount=X  (public)
export async function getFreeGiftProgress(req, res) {
    try {
        const cartAmount = validCartAmount(req.query.cartAmount)
        const validGifts = await fetchUsableGifts()
        if (!validGifts.length) return res.json({ success: true, data: null })

        const qualified = validGifts.filter(g => Number(g.minOrderAmount || 0) <= cartAmount)
        const upcoming = validGifts.filter(g => Number(g.minOrderAmount || 0) > cartAmount)

        let gift = null
        let isQualified = false
        if (qualified.length) {
            gift = qualified[qualified.length - 1]
            isQualified = true
        } else if (upcoming.length) {
            gift = upcoming[0]
        }
        if (!gift) return res.json({ success: true, data: null })

        const normalised = normaliseGift(gift)
        const minOrderAmount = Number(gift.minOrderAmount || 0)
        const shortfall = Math.max(0, minOrderAmount - cartAmount)
        const progress = minOrderAmount > 0
            ? Math.min(100, Math.round((cartAmount / minOrderAmount) * 100))
            : 100
        return res.json({ success: true, data: { ...normalised, isQualified, shortfall, progress } })
    } catch {
        return res.status(500).json({ success: false, message: 'Unable to load free gift offer' })
    }
}

// GET /api/free-gift/all  (admin)
export async function getAllFreeGifts(req, res) {
    try {
        const search = cleanString(req.query.search, 100)
        const filter = search ? { title: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } } : {}
        const hasPaging = req.query.page !== undefined || req.query.limit !== undefined
        const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50))
        const query = FreeGiftModel.find(filter).populate('productId', POPULATE).sort({ createdAt: -1 })
        if (hasPaging) query.skip((page - 1) * limit).limit(limit)
        else query.limit(200)
        const [gifts, total] = await Promise.all([query.lean(), FreeGiftModel.countDocuments(filter)])
        return res.json({ success: true, data: gifts, total, page, limit })
    } catch {
        return res.status(500).json({ success: false, message: 'Unable to load free gift offers' })
    }
}

function giftFields(body = {}) {
    const productId = body.productId ? String(body.productId) : ''
    const customName = cleanString(body.customGift?.name, 200)
    const customImage = cleanString(body.customGift?.image, 1000).replace(/^http:\/\//i, 'https://')
    const customPrice = Number(body.customGift?.price ?? 0)
    const hasProduct = Boolean(productId)
    const hasCustomGift = Boolean(customName && customImage)
    if (hasProduct && !isObjectId(productId)) return { error: 'Select a valid product' }
    if (!hasProduct && !hasCustomGift) return { error: 'Select an existing product or provide custom gift details (name + image).' }
    if (hasCustomGift && !/^https:\/\//i.test(customImage)) return { error: 'Custom gift image must be an https URL' }
    if (!Number.isFinite(customPrice) || customPrice < 0 || customPrice > 1000000) return { error: 'Custom gift price is out of range' }
    const minOrderAmount = Number(body.minOrderAmount ?? 0)
    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0 || minOrderAmount > 10000000) return { error: 'Minimum order amount is out of range' }
    const startDate = body.startDate ? new Date(body.startDate) : null
    const endDate = body.endDate ? new Date(body.endDate) : null
    if ((startDate && Number.isNaN(startDate.getTime())) || (endDate && Number.isNaN(endDate.getTime()))) return { error: 'Start/end dates are invalid' }
    if (startDate && endDate && endDate < startDate) return { error: 'End date cannot be before the start date' }
    if (body.isActive !== undefined && typeof body.isActive !== 'boolean') return { error: 'isActive must be true or false' }
    return {
        fields: {
            productId: hasProduct ? productId : null,
            customGift: hasCustomGift && !hasProduct
                ? { name: customName, image: customImage, price: customPrice }
                : { name: '', image: '', price: 0 },
            title: cleanString(body.title, 200) || 'Free Gift with your order!',
            minOrderAmount,
            isActive: body.isActive !== false,
            startDate,
            endDate,
        },
    }
}

// POST /api/free-gift/create  (admin)
export async function createFreeGift(req, res) {
    try {
        const { fields, error } = giftFields(req.body || {})
        if (error) return res.status(400).json({ success: false, message: error })
        if (fields.productId && !(await ProductModel.exists({ _id: fields.productId }))) {
            return res.status(404).json({ success: false, message: 'Product not found' })
        }
        const gift = await FreeGiftModel.create(fields)
        await gift.populate('productId', POPULATE)
        audit(req, 'free_gift.create', 'free_gift', String(gift._id), `Created free gift offer "${fields.title}"`, { minOrderAmount: fields.minOrderAmount })
        return res.json({ success: true, data: gift, message: 'Free gift offer created!' })
    } catch {
        return res.status(500).json({ success: false, message: 'Unable to create free gift offer' })
    }
}

// PUT /api/free-gift/update/:id  (admin)
export async function updateFreeGift(req, res) {
    try {
        const { id } = req.params
        if (!isObjectId(String(id || ''))) return res.status(400).json({ success: false, message: 'Invalid gift ID' })
        const { fields, error } = giftFields(req.body || {})
        if (error) return res.status(400).json({ success: false, message: error })
        if (fields.productId && !(await ProductModel.exists({ _id: fields.productId }))) {
            return res.status(404).json({ success: false, message: 'Product not found' })
        }
        const gift = await FreeGiftModel.findByIdAndUpdate(id, fields, { new: true }).populate('productId', POPULATE)
        if (!gift) return res.status(404).json({ success: false, message: 'Gift not found' })
        audit(req, 'free_gift.update', 'free_gift', String(id), `Updated free gift offer "${fields.title}"`, { minOrderAmount: fields.minOrderAmount, isActive: fields.isActive })
        return res.json({ success: true, data: gift, message: 'Updated!' })
    } catch {
        return res.status(500).json({ success: false, message: 'Unable to update free gift offer' })
    }
}

// PUT /api/free-gift/toggle/:id  (admin)
export async function toggleFreeGift(req, res) {
    try {
        const { id } = req.params
        if (!isObjectId(String(id || ''))) return res.status(400).json({ success: false, message: 'Invalid gift ID' })
        const gift = await FreeGiftModel.findById(id)
        if (!gift) return res.status(404).json({ success: false, message: 'Gift not found' })
        gift.isActive = !gift.isActive
        await gift.save()
        await gift.populate('productId', POPULATE)
        audit(req, 'free_gift.toggle', 'free_gift', String(id), `${gift.isActive ? 'Activated' : 'Deactivated'} free gift offer`, { isActive: gift.isActive })
        return res.json({ success: true, data: gift, message: gift.isActive ? 'Gift activated!' : 'Gift deactivated!' })
    } catch {
        return res.status(500).json({ success: false, message: 'Unable to update free gift offer' })
    }
}

// DELETE /api/free-gift/delete/:id  (admin)
export async function deleteFreeGift(req, res) {
    try {
        const { id } = req.params
        if (!isObjectId(String(id || ''))) return res.status(400).json({ success: false, message: 'Invalid gift ID' })
        const deleted = await FreeGiftModel.findByIdAndDelete(id)
        if (!deleted) return res.status(404).json({ success: false, message: 'Gift not found' })
        audit(req, 'free_gift.delete', 'free_gift', String(id), 'Deleted free gift offer', {})
        return res.json({ success: true, message: 'Free gift offer deleted!' })
    } catch {
        return res.status(500).json({ success: false, message: 'Unable to delete free gift offer' })
    }
}
