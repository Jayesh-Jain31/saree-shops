import BundleModel from '../models/bundle.model.js'
import ProductModel from '../models/product.model.js'
import { cleanString, isObjectId, isPlainObject } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const fail = (res, status, message) => res.status(status).json({ message, error: true, success: false })

const populateProducts = (query) =>
    query.populate({ path: 'products.productId', select: 'name image price discount publish stock' })

// Allowlisted, validated bundle fields (never mass-assign req.body).
function bundleFields(body = {}, { partial = false } = {}) {
    const fields = {}
    if (!partial || body.name !== undefined) {
        fields.name = cleanString(body.name, 200)
        if (!fields.name) return { error: 'Bundle name is required' }
    }
    if (body.description !== undefined) fields.description = cleanString(body.description, 2000)
    else if (!partial) fields.description = ''
    if (body.label !== undefined) fields.label = cleanString(body.label, 60) || 'Bundle Deal'
    else if (!partial) fields.label = 'Bundle Deal'
    if (body.image !== undefined) {
        const image = cleanString(body.image, 1000)
        if (image && !(image.startsWith('/') && !image.startsWith('//')) && !/^https:\/\//i.test(image)) {
            return { error: 'Bundle image must be an https URL' }
        }
        fields.image = image
    } else if (!partial) fields.image = ''

    if (!partial || body.products !== undefined) {
        if (!Array.isArray(body.products) || !body.products.length || body.products.length > 20) {
            return { error: 'Add 1-20 products to the bundle' }
        }
        const merged = new Map()
        for (const entry of body.products) {
            if (!isPlainObject(entry)) return { error: 'Check the bundle products' }
            const productId = String(entry.productId?._id || entry.productId || '')
            const quantity = Number(entry.quantity ?? 1)
            if (!isObjectId(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
                return { error: 'Check the bundle products and quantities' }
            }
            merged.set(productId, Math.min(20, (merged.get(productId) || 0) + quantity))
        }
        fields.products = [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity }))
    }

    const discountType = body.discountType
    if (!partial || discountType !== undefined) {
        if (discountType !== undefined && !['percentage', 'flat'].includes(discountType)) {
            return { error: 'Discount type must be percentage or flat' }
        }
        fields.discountType = discountType || 'percentage'
    }
    if (!partial || body.discountValue !== undefined) {
        const value = Number(body.discountValue ?? 10)
        const type = fields.discountType || body.discountType || 'percentage'
        const max = type === 'percentage' ? 100 : 1000000
        if (!Number.isFinite(value) || value < 0 || value > max) {
            return { error: type === 'percentage' ? 'Discount must be between 0 and 100 percent' : 'Discount amount is out of range' }
        }
        fields.discountValue = value
    }
    if (body.active !== undefined) {
        if (typeof body.active !== 'boolean') return { error: 'active must be true or false' }
        fields.active = body.active
    } else if (!partial) fields.active = true
    if (body.displayOrder !== undefined) {
        const order = Number(body.displayOrder)
        if (!Number.isInteger(order) || order < 0 || order > 10000) return { error: 'Display order is out of range' }
        fields.displayOrder = order
    } else if (!partial) fields.displayOrder = 0
    return { fields }
}

async function productsExist(fields) {
    if (!fields.products) return null
    const ids = fields.products.map(p => p.productId)
    const count = await ProductModel.countDocuments({ _id: { $in: ids } })
    return count === ids.length ? null : 'One or more bundle products do not exist'
}

export const createBundle = async (req, res) => {
    try {
        const { fields, error } = bundleFields(req.body || {})
        if (error) return fail(res, 400, error)
        const problem = await productsExist(fields)
        if (problem) return fail(res, 400, problem)
        const bundle = await BundleModel.create(fields)
        const populated = await populateProducts(BundleModel.findById(bundle._id))
        audit(req, 'bundle.create', 'bundle', String(bundle._id),
            `Created bundle "${fields.name}"`, { products: fields.products.length, discountType: fields.discountType, discountValue: fields.discountValue })
        return res.json({ message: 'Bundle created', data: populated, error: false, success: true })
    } catch { return fail(res, 500, 'Unable to create bundle') }
}

export const getBundles = async (req, res) => {
    try {
        const filter = {}
        if (req.query.activeOnly === 'true') filter.active = true
        const search = cleanString(req.query.search, 100)
        if (search) filter.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
        const hasPaging = req.query.page !== undefined || req.query.limit !== undefined
        const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50))
        const query = populateProducts(BundleModel.find(filter).sort({ displayOrder: 1, createdAt: -1 }))
        if (hasPaging) query.skip((page - 1) * limit).limit(limit)
        else query.limit(200)
        const [bundles, total] = await Promise.all([query.lean(), BundleModel.countDocuments(filter)])
        return res.json({ data: bundles, total, page, limit, error: false, success: true })
    } catch { return fail(res, 500, 'Unable to load bundles') }
}

export const getBundleById = async (req, res) => {
    try {
        if (!isObjectId(String(req.params.id || ''))) return fail(res, 404, 'Bundle not found')
        const bundle = await populateProducts(BundleModel.findById(req.params.id))
        if (!bundle) return fail(res, 404, 'Bundle not found')
        return res.json({ data: bundle, error: false, success: true })
    } catch { return fail(res, 500, 'Unable to load bundle') }
}

export const updateBundle = async (req, res) => {
    try {
        if (!isObjectId(String(req.params.id || ''))) return fail(res, 404, 'Bundle not found')
        const existing = await BundleModel.findById(req.params.id).lean()
        if (!existing) return fail(res, 404, 'Bundle not found')
        const { fields, error } = bundleFields(req.body || {}, { partial: true })
        if (error) return fail(res, 400, error)
        if (!Object.keys(fields).length) return fail(res, 400, 'Nothing to update')
        // Discount value must fit the (possibly unchanged) discount type.
        const effectiveType = fields.discountType || existing.discountType || 'percentage'
        const effectiveValue = fields.discountValue !== undefined ? fields.discountValue : existing.discountValue
        if (effectiveType === 'percentage' && Number(effectiveValue) > 100) {
            return fail(res, 400, 'Discount must be between 0 and 100 percent')
        }
        const problem = await productsExist(fields)
        if (problem) return fail(res, 400, problem)
        const bundle = await BundleModel.findByIdAndUpdate(req.params.id, fields, { new: true, runValidators: true })
        const populated = await populateProducts(BundleModel.findById(bundle._id))
        audit(req, 'bundle.update', 'bundle', String(req.params.id),
            `Updated bundle "${bundle.name}"`, { fields: Object.keys(fields) })
        return res.json({ message: 'Bundle updated', data: populated, error: false, success: true })
    } catch { return fail(res, 500, 'Unable to update bundle') }
}

export const deleteBundle = async (req, res) => {
    try {
        if (!isObjectId(String(req.params.id || ''))) return fail(res, 404, 'Bundle not found')
        const deleted = await BundleModel.findByIdAndDelete(req.params.id)
        if (!deleted) return fail(res, 404, 'Bundle not found')
        audit(req, 'bundle.delete', 'bundle', String(req.params.id), `Deleted bundle "${deleted.name}"`, {})
        return res.json({ message: 'Bundle deleted', error: false, success: true })
    } catch { return fail(res, 500, 'Unable to delete bundle') }
}

export const getBundlesByProduct = async (req, res) => {
    try {
        const { productId } = req.params
        if (!isObjectId(String(productId || ''))) return res.json({ data: [], total: 0, error: false, success: true })
        const bundles = await populateProducts(
            BundleModel.find({ active: true, 'products.productId': productId }).limit(50)
        ).lean()
        return res.json({ data: bundles, total: bundles.length, error: false, success: true })
    } catch { return fail(res, 500, 'Unable to load bundles') }
}
