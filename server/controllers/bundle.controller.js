import BundleModel from '../models/bundle.model.js'
import ProductModel from '../models/product.model.js'
import CartProductModel from '../models/cartproduct.model.js'
import UserModel from '../models/user.model.js'
import { cleanString, isObjectId, isPlainObject, money } from '../utils/security.js'
import { bundleLineOfferPrice, chooseBundleVariant } from '../utils/checkoutPricing.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const fail = (res, status, message) => res.status(status).json({ message, error: true, success: false })

const populateProducts = (query) =>
    query.populate({ path: 'products.productId', select: 'name image price discount publish stock variants' })

function decorateBundle(bundle) {
    const plain = typeof bundle?.toObject === 'function' ? bundle.toObject() : { ...(bundle || {}) }
    let mrpTotal = 0
    let offerTotal = 0
    let available = Array.isArray(plain.products) && plain.products.length >= 2
    plain.products = (plain.products || []).map(entry => {
        const product = entry.productId && typeof entry.productId === 'object' ? entry.productId : null
        const quantity = Math.max(1, Number(entry.quantity) || 1)
        const variant = product ? chooseBundleVariant(product, entry.variantName, quantity) : null
        const variantMissing = !!(product?.variants?.length && !variant)
        const stock = variant ? variant.stock : product?.stock
        const lineAvailable = !!product && product.publish !== false && !variantMissing
            && (stock === null || stock === undefined || Number(stock) >= quantity)
        if (!lineAvailable) available = false
        const basePrice = Number(variant?.price ?? product?.price) || 0
        const unitOfferPrice = product ? bundleLineOfferPrice(product, variant) : 0
        mrpTotal = money(mrpTotal + basePrice * quantity)
        offerTotal = money(offerTotal + unitOfferPrice * quantity)
        return {
            ...entry,
            quantity,
            variantName: cleanString(entry.variantName, 120),
            selectedVariant: variant ? { name: variant.name || '', price: variant.price ?? null, image: variant.image || '', stock: variant.stock ?? null } : null,
            unitOfferPrice,
            lineOfferTotal: money(unitOfferPrice * quantity),
            available: lineAvailable,
        }
    })
    const rawDiscount = plain.discountType === 'flat'
        ? Math.max(0, Number(plain.discountValue) || 0)
        : offerTotal * Math.min(90, Math.max(0, Number(plain.discountValue) || 0)) / 100
    const bundleDiscount = money(Math.min(offerTotal, rawDiscount))
    return {
        ...plain,
        mrpTotal,
        offerTotal,
        bundleDiscount,
        finalPrice: money(Math.max(0, offerTotal - bundleDiscount)),
        available: available && plain.active !== false,
    }
}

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
        if (!Array.isArray(body.products) || body.products.length < 2 || body.products.length > 20) {
            return { error: 'Add at least 2 sarees to make a combo' }
        }
        const merged = new Map()
        for (const entry of body.products) {
            if (!isPlainObject(entry)) return { error: 'Check the bundle products' }
            const productId = String(entry.productId?._id || entry.productId || '')
            const quantity = Number(entry.quantity ?? 1)
            const variantName = cleanString(entry.variantName, 120)
            if (!isObjectId(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
                return { error: 'Check the bundle products and quantities' }
            }
            const key = `${productId}:${variantName}`
            const existing = merged.get(key)
            merged.set(key, {
                productId,
                variantName,
                quantity: Math.min(20, (existing?.quantity || 0) + quantity),
            })
        }
        fields.products = [...merged.values()]
        if (fields.products.length < 2) return { error: 'Add at least 2 sarees to make a combo' }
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
        const max = type === 'percentage' ? 90 : 1000000
        if (!Number.isFinite(value) || value < 0 || value > max) {
            return { error: type === 'percentage' ? 'Discount must be between 0 and 90 percent' : 'Discount amount is out of range' }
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

async function validateBundleProducts(bundle) {
    const entries = bundle.products || []
    if (entries.length < 2) return 'Add at least 2 sarees to make a combo'
    const ids = [...new Set(entries.map(p => String(p.productId?._id || p.productId)))]
    const products = await ProductModel.find({ _id: { $in: ids } })
        .select('name price discount publish stock variants').lean()
    if (products.length !== ids.length) return 'One or more bundle products do not exist'
    const byId = new Map(products.map(product => [String(product._id), product]))
    let offerTotal = 0
    for (const entry of entries) {
        const product = byId.get(String(entry.productId?._id || entry.productId))
        const variant = chooseBundleVariant(product, entry.variantName, entry.quantity)
        if (entry.variantName && !variant) return `Selected option is not available for ${product.name || 'a bundle saree'}`
        if (bundle.active !== false && product.publish === false) {
            return `${product.name || 'A bundle saree'} is not published, so this combo cannot be active`
        }
        offerTotal = money(offerTotal + bundleLineOfferPrice(product, variant) * entry.quantity)
    }
    if (bundle.discountType === 'percentage' && Number(bundle.discountValue) > 90) {
        return 'Discount must be between 0 and 90 percent'
    }
    if (bundle.discountType === 'flat' && Number(bundle.discountValue) > offerTotal) {
        return 'Flat combo discount cannot be more than the combo price'
    }
    return null
}

export const createBundle = async (req, res) => {
    try {
        const { fields, error } = bundleFields(req.body || {})
        if (error) return fail(res, 400, error)
        const problem = await validateBundleProducts(fields)
        if (problem) return fail(res, 400, problem)
        const bundle = await BundleModel.create(fields)
        const populated = await populateProducts(BundleModel.findById(bundle._id))
        audit(req, 'bundle.create', 'bundle', String(bundle._id),
            `Created bundle "${fields.name}"`, { products: fields.products.length, discountType: fields.discountType, discountValue: fields.discountValue })
        return res.json({ message: 'Bundle created', data: decorateBundle(populated), error: false, success: true })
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
        return res.json({ data: bundles.map(decorateBundle), total, page, limit, error: false, success: true })
    } catch { return fail(res, 500, 'Unable to load bundles') }
}

export const getBundleById = async (req, res) => {
    try {
        if (!isObjectId(String(req.params.id || ''))) return fail(res, 404, 'Bundle not found')
        const bundle = await populateProducts(BundleModel.findById(req.params.id))
        if (!bundle) return fail(res, 404, 'Bundle not found')
        return res.json({ data: decorateBundle(bundle), error: false, success: true })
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
        const effective = { ...existing, ...fields }
        const problem = await validateBundleProducts(effective)
        if (problem) return fail(res, 400, problem)
        const bundle = await BundleModel.findByIdAndUpdate(req.params.id, fields, { new: true, runValidators: true })
        const populated = await populateProducts(BundleModel.findById(bundle._id))
        audit(req, 'bundle.update', 'bundle', String(req.params.id),
            `Updated bundle "${bundle.name}"`, { fields: Object.keys(fields) })
        return res.json({ message: 'Bundle updated', data: decorateBundle(populated), error: false, success: true })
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
        return res.json({ data: bundles.map(decorateBundle), total: bundles.length, error: false, success: true })
    } catch { return fail(res, 500, 'Unable to load bundles') }
}

// One-click combo add: validate every saree first, then add/increment all
// lines together. Any write failure rolls back lines touched by this call,
// so the customer never gets a silently incomplete combo.
export const addBundleToCart = async (req, res) => {
    const touched = []
    try {
        const userId = req.userId
        if (!isObjectId(String(req.params.id || ''))) return fail(res, 404, 'Combo not found')
        const bundle = await BundleModel.findOne({ _id: req.params.id, active: true }).lean()
        if (!bundle || !Array.isArray(bundle.products) || bundle.products.length < 2) {
            return fail(res, 404, 'This combo is not available')
        }
        const productIds = [...new Set(bundle.products.map(entry => String(entry.productId)))]
        const [products, cartItems] = await Promise.all([
            ProductModel.find({ _id: { $in: productIds }, publish: true })
                .select('name image price discount publish stock variants').lean(),
            CartProductModel.find({ userId }).lean(),
        ])
        const byId = new Map(products.map(product => [String(product._id), product]))
        const planned = []
        for (const entry of bundle.products) {
            const product = byId.get(String(entry.productId))
            const quantity = Number(entry.quantity ?? 1)
            if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
                return fail(res, 409, 'One saree in this combo is no longer available')
            }
            // Existing quantity for the eventual variant is needed for the
            // default-variant choice; approximate with all lines of this
            // product, then re-check exactly below.
            const existingForProduct = cartItems
                .filter(item => String(item.productId) === String(product._id))
                .reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)
            const variant = chooseBundleVariant(product, entry.variantName, quantity, existingForProduct)
            if (product.variants?.length && !variant) {
                return fail(res, 409, `${product.name || 'A combo saree'} does not have enough stock for this combo`)
            }
            const variantName = variant?.name || ''
            const existing = cartItems.find(item => String(item.productId) === String(product._id)
                && cleanString(item.variant?.name, 120) === cleanString(variantName, 120))
            const existingQuantity = Number(existing?.quantity) || 0
            const stock = variant ? variant.stock : product.stock
            if (existingQuantity + quantity > 20) {
                return fail(res, 400, `Your bag already has the maximum quantity of ${product.name || 'a combo saree'}`)
            }
            if (stock !== null && stock !== undefined && Number(stock) < existingQuantity + quantity) {
                return fail(res, 409, `${product.name || 'A combo saree'} does not have enough stock for this combo`)
            }
            planned.push({ product, variant, quantity, existing })
        }

        for (const plan of planned) {
            const variantData = plan.variant ? {
                name: plan.variant.name || '',
                price: plan.variant.price ?? null,
                image: plan.variant.image || '',
            } : null
            if (plan.existing) {
                const updated = await CartProductModel.findOneAndUpdate(
                    { _id: plan.existing._id, userId },
                    {
                        $inc: { quantity: plan.quantity },
                        $set: { variant: variantData, bundleId: bundle._id, bundleName: cleanString(bundle.name, 200) },
                    },
                    { new: true }
                ).lean()
                if (!updated) throw new Error('cart line changed')
                touched.push({ existing: plan.existing, quantity: plan.quantity, createdId: null })
            } else {
                const created = await CartProductModel.create({
                    userId,
                    productId: plan.product._id,
                    quantity: plan.quantity,
                    variant: variantData,
                    bundleId: bundle._id,
                    bundleName: cleanString(bundle.name, 200),
                })
                touched.push({ existing: null, quantity: plan.quantity, createdId: created._id })
            }
        }
        const remainingCart = await CartProductModel.find({ userId }).select('_id').lean()
        await UserModel.updateOne({ _id: userId }, { shopping_cart: remainingCart.map(item => item._id) }).catch(() => {})
        const populated = await populateProducts(BundleModel.findById(bundle._id))
        return res.json({
            message: 'Combo added to your bag',
            data: decorateBundle(populated),
            addedQuantity: planned.reduce((sum, plan) => sum + plan.quantity, 0),
            error: false,
            success: true,
        })
    } catch {
        for (const touch of touched.reverse()) {
            try {
                if (touch.createdId) await CartProductModel.deleteOne({ _id: touch.createdId, userId: req.userId })
                else if (touch.existing) {
                    await CartProductModel.updateOne(
                        { _id: touch.existing._id, userId: req.userId },
                        {
                            quantity: touch.existing.quantity,
                            variant: touch.existing.variant || null,
                            bundleId: touch.existing.bundleId || null,
                            bundleName: touch.existing.bundleName || '',
                        }
                    )
                }
            } catch {}
        }
        return fail(res, 500, 'Unable to add this combo. Nothing was added to your bag.')
    }
}
