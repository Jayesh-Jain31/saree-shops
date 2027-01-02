import mongoose from 'mongoose'
import ProductModel from '../models/product.model.js'
import CouponModel from '../models/coupon.model.js'
import OrderModel from '../models/order.model.js'
import DeliveryZoneModel from '../models/deliveryZone.model.js'
import WalletModel from '../models/wallet.model.js'
import LoyaltyModel from '../models/loyalty.model.js'
import BundleModel from '../models/bundle.model.js'
import { getLoyaltySettings } from '../controllers/loyalty.controller.js'
import { getActiveFreeGiftInternal } from '../controllers/freeGift.controller.js'
import { selectDeliveryZoneForPincode } from '../controllers/deliveryZone.controller.js'
import { cleanString, isObjectId, money } from './security.js'

export class CheckoutError extends Error {
    constructor(message, status = 400) { super(message); this.status = status }
}

// Razorpay Magic Checkout policy for Akshara Collection (27 Dec 2026):
// full online payment OR full Cash on Delivery only. Razorpay's order
// amount is the full order value excluding this COD fee; a COD customer
// pays grand total + COD fee on delivery.
export const COD_FEE_RUPEES = 20

// Advertised on the homepage banner. Code-authoritative while the banner
// is live so the popup offer always matches the banner: 10% off the
// merchandise total after bundle discount, capped, first order only.
export const WELCOME_COUPON_CODE = 'WELCOME10'
export const WELCOME_COUPON_MAX_DISCOUNT = 500

// Seed the advertised coupon record once so it is visible/manageable in
// admin. $setOnInsert only: an existing record is never rewritten, so
// admin deactivating WELCOME10 (isActive=false) is a working kill-switch
// and is not silently re-activated by the next checkout.
export async function ensureWelcomeCoupon() {
    try {
        return await CouponModel.findOneAndUpdate(
            { code: WELCOME_COUPON_CODE },
            {
                $setOnInsert: {
                    discountType: 'first_order',
                    discountValue: 10,
                    minOrderAmount: 0,
                    maxDiscount: WELCOME_COUPON_MAX_DISCOUNT,
                    isActive: true,
                    expiresAt: null,
                    usageLimit: null,
                    usageCount: 0,
                },
            },
            { upsert: true, new: true }
        ).lean()
    } catch (error) {
        // Concurrent first checkouts can race the upsert on the unique
        // code index; the winner's record is the one to use.
        if (error?.code === 11000) return CouponModel.findOne({ code: WELCOME_COUPON_CODE }).lean()
        throw error
    }
}

export const offerPrice = (price, discount = 0) => {
    const base = Number(price)
    const pct = Math.min(99, Math.max(0, Number(discount) || 0))
    if (!Number.isFinite(base) || base <= 0) return 0
    return money(base - Math.ceil((base * pct) / 100))
}

export function parseRequestedItems(body = {}) {
    const raw = Array.isArray(body.list_items) ? body.list_items : Array.isArray(body.items) ? body.items : []
    if (!raw.length || raw.length > 50) throw new CheckoutError('Your bag is empty or contains too many items')
    const merged = new Map()
    for (const entry of raw) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new CheckoutError('Invalid item in bag')
        const productRef = entry.productId
        const productId = typeof productRef === 'string'
            ? productRef
            : String(productRef?._id || productRef?.id || entry.product_id || entry.id || '')
        if (!isObjectId(productId)) throw new CheckoutError('Invalid item in bag')
        const variantName = cleanString(entry.variant?.name ?? entry.variantName ?? '', 120)
        const quantity = Number(entry.quantity ?? 1)
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw new CheckoutError('Invalid item quantity')
        const key = `${productId}:${variantName}`
        const existing = merged.get(key)
        if (existing) {
            existing.quantity += quantity
            if (existing.quantity > 20) throw new CheckoutError('Invalid item quantity')
        } else merged.set(key, { productId, variantName, quantity })
    }
    return [...merged.values()]
}

export function chooseBundleVariant(product, variantName = '', quantity = 1, existingQuantity = 0) {
    const variants = Array.isArray(product?.variants) ? product.variants : []
    if (!variants.length) return null
    const wanted = cleanString(variantName, 120)
    if (wanted) return variants.find(variant => cleanString(variant?.name, 120) === wanted) || null
    const needed = Math.max(1, Number(quantity) || 1) + Math.max(0, Number(existingQuantity) || 0)
    return variants.find(variant => variant?.stock === null || variant?.stock === undefined || Number(variant.stock) >= needed) || null
}

export function bundleLineOfferPrice(product, variant = null) {
    return offerPrice(Number(variant?.price ?? product?.price), product?.discount)
}

// Server-authoritative combo savings. A discount is earned only by complete
// bundle sets in the priced items; extra/partial quantities earn nothing and
// units are allocated once, so overlapping bundles cannot double-discount
// the same saree. Removing one combo item therefore removes the saving.
export async function computeBundleOffers(items = []) {
    for (const item of items) {
        item.bundleId = null
        item.bundleName = ''
        item.bundleDiscountAllocated = 0
    }
    const bundles = await BundleModel.find({ active: true })
        .sort({ displayOrder: 1, createdAt: 1 }).limit(200).lean().catch(() => [])
    const remaining = items.map(item => item.isFreeGift ? 0 : Math.max(0, Number(item.quantity) || 0))
    const offers = []
    let bundleDiscount = 0

    for (const bundle of bundles) {
        const requirements = []
        const seen = new Set()
        for (const entry of bundle.products || []) {
            const productId = String(entry?.productId?._id || entry?.productId || '')
            const quantity = Number(entry?.quantity ?? 1)
            const variantName = cleanString(entry?.variantName, 120)
            const key = `${productId}:${variantName}`
            if (!isObjectId(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || seen.has(key)) {
                requirements.length = 0
                break
            }
            seen.add(key)
            requirements.push({ productId, quantity, variantName })
        }
        if (requirements.length < 2) continue

        const matchesFor = (requirement) => items
            .map((item, index) => ({ item, index }))
            .filter(({ item, index }) => remaining[index] > 0
                && String(item.productId?._id || item.productId) === requirement.productId
                && (!requirement.variantName || cleanString(item.variant?.name, 120) === requirement.variantName))
        const sets = Math.min(...requirements.map(requirement => {
            const available = matchesFor(requirement).reduce((sum, { index }) => sum + remaining[index], 0)
            return Math.floor(available / requirement.quantity)
        }))
        if (!Number.isFinite(sets) || sets < 1) continue

        const allocations = []
        for (const requirement of requirements) {
            let needed = requirement.quantity * sets
            for (const { item, index } of matchesFor(requirement)) {
                if (!needed) break
                const quantity = Math.min(needed, remaining[index])
                if (quantity <= 0) continue
                remaining[index] -= quantity
                needed -= quantity
                allocations.push({ item, quantity, amount: money((Number(item.offerPrice) || 0) * quantity) })
            }
            if (needed > 0) break
        }
        const comboSubtotal = money(allocations.reduce((sum, allocation) => sum + allocation.amount, 0))
        if (comboSubtotal <= 0) continue
        const rawDiscount = bundle.discountType === 'flat'
            ? Math.max(0, Number(bundle.discountValue) || 0) * sets
            : comboSubtotal * Math.min(90, Math.max(0, Number(bundle.discountValue) || 0)) / 100
        const discount = money(Math.min(comboSubtotal, rawDiscount))
        if (discount <= 0) continue

        let allocatedDiscount = 0
        allocations.forEach((allocation, index) => {
            const share = index === allocations.length - 1
                ? money(discount - allocatedDiscount)
                : money(discount * allocation.amount / comboSubtotal)
            allocatedDiscount = money(allocatedDiscount + share)
            allocation.item.bundleId = bundle._id
            allocation.item.bundleName = cleanString(bundle.name, 200)
            allocation.item.bundleDiscountAllocated = money((Number(allocation.item.bundleDiscountAllocated) || 0) + share)
        })
        bundleDiscount = money(bundleDiscount + discount)
        offers.push({
            bundleId: String(bundle._id),
            name: cleanString(bundle.name, 200),
            sets,
            comboSubtotal,
            discount,
            finalPrice: money(comboSubtotal - discount),
        })
    }
    return { bundleDiscount, bundleOffers: offers }
}

export async function buildPricedItems(requested, { includeFreeGift = true } = {}) {
    const ids = [...new Set(requested.map(item => item.productId))]
    const products = await ProductModel.find({ _id: { $in: ids }, publish: true }).lean()
    const byId = new Map(products.map(product => [String(product._id), product]))
    const items = requested.map(({ productId, variantName, quantity }) => {
        const product = byId.get(productId)
        if (!product) throw new CheckoutError('A saree in your bag is no longer available', 409)
        let variant = null
        if (variantName) {
            variant = (product.variants || []).find(candidate => cleanString(candidate?.name, 120) === variantName)
            if (!variant) throw new CheckoutError('A selected saree option is no longer available', 409)
        }
        const basePrice = Number(variant?.price ?? product.price)
        if (!Number.isFinite(basePrice) || basePrice <= 0 || basePrice > 10000000) throw new CheckoutError('A saree in your bag has an invalid price', 409)
        const stock = variant ? variant.stock : product.stock
        if (stock !== null && stock !== undefined && (!Number.isFinite(Number(stock)) || Number(stock) < quantity)) {
            throw new CheckoutError(`${product.name || 'A saree'} does not have enough stock`, 409)
        }
        const unitOfferPrice = offerPrice(basePrice, product.discount)
        return {
            productId: product._id,
            product_details: {
                name: cleanString(product.name, 200) || 'Saree',
                image: Array.isArray(product.image) ? product.image.slice(0, 10) : [],
                discount: Math.min(99, Math.max(0, Number(product.discount) || 0)),
            },
            variant: {
                name: variantName,
                image: cleanString(variant?.image, 1000),
            },
            quantity,
            price: money(basePrice),
            offerPrice: unitOfferPrice,
            bundleId: null,
            bundleName: '',
            bundleDiscountAllocated: 0,
            isFreeGift: false,
            stockReserved: false,
        }
    })
    let subTotalAmt = money(items.reduce((sum, item) => sum + item.offerPrice * item.quantity, 0))
    if (subTotalAmt <= 0) throw new CheckoutError('Invalid order amount')
    const { bundleDiscount, bundleOffers } = await computeBundleOffers(items)
    let freeGift = null
    if (includeFreeGift) {
        const gift = await getActiveFreeGiftInternal(Math.max(0, subTotalAmt - bundleDiscount)).catch(() => null)
        const giftProduct = gift?.productId
        if (giftProduct?._id && giftProduct.publish !== false && !items.some(item => String(item.productId) === String(giftProduct._id) && item.isFreeGift)) {
            const giftStock = giftProduct.stock
            if (giftStock === null || giftStock === undefined || Number(giftStock) >= 1) {
                const giftItem = {
                    productId: giftProduct._id,
                    product_details: { name: cleanString(giftProduct.name, 200) || 'Free Gift', image: Array.isArray(giftProduct.image) ? giftProduct.image.slice(0, 10) : [], discount: 0 },
                    variant: { name: '', image: '' },
                    quantity: 1,
                    price: 0,
                    offerPrice: 0,
                    bundleId: null,
                    bundleName: '',
                    bundleDiscountAllocated: 0,
                    isFreeGift: true,
                    stockReserved: false,
                }
                items.push(giftItem)
                freeGift = { productId: String(giftProduct._id), giftVariantId: 'GIFT', name: giftItem.product_details.name, image: String(giftProduct.image?.[0] || '').replace(/^http:\/\//i, 'https://') }
            }
        }
    }
    subTotalAmt = money(items.reduce((sum, item) => sum + item.offerPrice * item.quantity, 0))
    return { items, subTotalAmt, bundleDiscount, bundleOffers, freeGift }
}

// Same zone selection as the PIN check: exact PIN beats prefix/range,
// then lowest effective charge. No matching zone = no zone charge.
export async function deliveryZoneForPincode(pincode, subTotalAmt) {
    const pin = cleanString(pincode, 10)
    if (!/^[1-9]\d{5}$/.test(pin)) return null
    const zones = await DeliveryZoneModel.find({ isActive: true }).limit(500).lean()
    return selectDeliveryZoneForPincode(zones, pin, subTotalAmt)
}

export async function deliveryChargeForPincode(pincode, subTotalAmt) {
    const selected = await deliveryZoneForPincode(pincode, subTotalAmt)
    return selected ? money(selected.charge) : 0
}

// A coupon can never make the Razorpay order zero-value: at least ₹1
// stays payable online / collectible on COD (+ fee). Delivery is part
// of the cap so free-shipping / 100% coupons still reconcile exactly:
// grand = merchandise - discount + delivery >= 1.
export function capCouponDiscount(discount, basis, deliveryCharge = 0) {
    const maxDiscount = Math.max(0, money(basis) + money(Math.max(0, Number(deliveryCharge) || 0)) - 1)
    return money(Math.max(0, Math.min(Number(discount) || 0, maxDiscount)))
}

// Customer-facing coupon wording shared by the bag list and the
// Razorpay promotions callbacks. Never includes usage counts or any
// admin-only field.
export function describeCoupon(coupon = {}) {
    const value = Math.max(0, Number(coupon.discountValue) || 0)
    const summary = coupon.discountType === 'free_shipping'
        ? 'Free shipping'
        : coupon.discountType === 'flat'
            ? `₹${money(value)} off`
            : `${money(value)}% off${coupon.discountType === 'first_order' ? ' your first order' : ''}`
    const terms = []
    if (coupon.discountType === 'first_order' || coupon.code === WELCOME_COUPON_CODE) terms.push('First order only')
    if (Number(coupon.minOrderAmount) > 0) terms.push(`Minimum order ₹${money(coupon.minOrderAmount)}`)
    if (Number(coupon.maxDiscount) > 0 && coupon.discountType !== 'flat' && coupon.discountType !== 'free_shipping') terms.push(`Up to ₹${money(coupon.maxDiscount)} off`)
    if (coupon.expiresAt) terms.push(`Valid till ${new Date(coupon.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}`)
    terms.push('Cannot be combined with wallet balance')
    return { summary, terms, description: `${summary}. ${terms.join('. ')}.` }
}

export async function quoteCoupon({ code, userId, amount, deliveryCharge = 0 }) {
    const couponCode = cleanString(code, 64).toUpperCase()
    const basis = money(Math.max(0, Number(amount) || 0))
    if (!couponCode) return { code: '', discount: 0, freeShipping: false, coupon: null }
    if (couponCode === WELCOME_COUPON_CODE) {
        // Hard rule matching the banner (10% of merchandise, cap ₹500,
        // first order only); the DB record is the admin kill-switch /
        // usage counter, seeded on first use if missing. A missing or
        // inactive record must give a clear reason, never a generic
        // checkout failure.
        const record = await ensureWelcomeCoupon()
        if (!record || record.isActive === false) throw new CheckoutError('WELCOME10 is not available right now')
        if (record.expiresAt && new Date(record.expiresAt) <= new Date()) throw new CheckoutError('WELCOME10 has expired')
        if (record.usageLimit !== null && record.usageLimit !== undefined && Number(record.usageCount || 0) >= Number(record.usageLimit)) {
            throw new CheckoutError('WELCOME10 has reached its usage limit')
        }
        if (!isObjectId(String(userId || ''))) throw new CheckoutError('WELCOME10 is valid only on your first order')
        const previous = await OrderModel.countDocuments({ userId, orderStatus: { $ne: 'Cancelled' } })
        if (previous > 0) throw new CheckoutError('WELCOME10 is valid only on your first order')
        const discount = money(Math.min(Math.round(basis * 0.10), WELCOME_COUPON_MAX_DISCOUNT, basis))
        return { code: WELCOME_COUPON_CODE, discount: capCouponDiscount(discount, basis, deliveryCharge), freeShipping: false, coupon: record }
    }
    const coupon = await CouponModel.findOne({ code: couponCode, isActive: true }).lean()
    if (!coupon) throw new CheckoutError('Invalid or expired coupon code')
    if (coupon.expiresAt && new Date(coupon.expiresAt) <= new Date()) throw new CheckoutError('This coupon has expired')
    if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && Number(coupon.usageCount || 0) >= Number(coupon.usageLimit)) throw new CheckoutError('This coupon has reached its usage limit')
    if (basis < Math.max(0, Number(coupon.minOrderAmount) || 0)) throw new CheckoutError(`Minimum order amount of ₹${coupon.minOrderAmount} required for this coupon`)
    if (coupon.discountType === 'first_order') {
        if (!isObjectId(String(userId || ''))) throw new CheckoutError('This coupon is valid only on your first order')
        const previous = await OrderModel.countDocuments({ userId, orderStatus: { $ne: 'Cancelled' } })
        if (previous > 0) throw new CheckoutError('This coupon is valid only on your first order')
    }
    let discount = 0
    let freeShipping = false
    const value = Math.max(0, Number(coupon.discountValue) || 0)
    if (coupon.discountType === 'percentage' || coupon.discountType === 'first_order') {
        discount = Math.round((basis * Math.min(100, value)) / 100)
        if (coupon.maxDiscount) discount = Math.min(discount, Math.max(0, Number(coupon.maxDiscount) || 0))
    } else if (coupon.discountType === 'flat') {
        discount = Math.min(value, basis)
    } else if (coupon.discountType === 'free_shipping') {
        freeShipping = true
        discount = Math.min(Math.max(0, Number(deliveryCharge) || 0), basis)
    } else {
        throw new CheckoutError('Invalid coupon code')
    }
    return { code: coupon.code, discount: capCouponDiscount(discount, basis, deliveryCharge), freeShipping, coupon }
}

export async function claimCoupon(quote) {
    if (!quote?.code) return null
    // Record must exist for the usage counter even if it was removed
    // between apply and payment; an inactive record still blocks claim.
    if (quote.code === WELCOME_COUPON_CODE) await ensureWelcomeCoupon()
    const now = new Date()
    const claimed = await CouponModel.findOneAndUpdate(
        {
            code: quote.code,
            isActive: true,
            $and: [
                { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
                { $or: [{ usageLimit: null }, { usageLimit: { $exists: false } }, { $expr: { $lt: ['$usageCount', '$usageLimit'] } }] },
            ],
        },
        { $inc: { usageCount: 1 } },
        { new: true }
    ).lean()
    if (!claimed) throw new CheckoutError('This coupon is no longer available', 409)
    return claimed
}

export async function releaseCoupon(code) {
    const couponCode = cleanString(code, 64).toUpperCase()
    if (!couponCode) return
    await CouponModel.updateOne({ code: couponCode, usageCount: { $gt: 0 } }, { $inc: { usageCount: -1 } }).catch(() => {})
}

export async function quoteWallet(userId, requested, maxAmount) {
    const wallet = await WalletModel.findOne({ userId }).select('balance').lean()
    const balance = money(Math.max(0, Number(wallet?.balance) || 0))
    const wanted = requested === undefined || requested === null
        ? balance
        : money(Math.max(0, Number(requested) || 0))
    return money(Math.min(balance, wanted, Math.max(0, Number(maxAmount) || 0)))
}

export async function quoteLoyalty(userId, requestedPoints, amountBasis) {
    const requested = Math.max(0, Math.floor(Number(requestedPoints) || 0))
    if (!requested) return { points: 0, discount: 0 }
    const settings = await getLoyaltySettings()
    const loyalty = await LoyaltyModel.findOne({ userId }).select('points').lean()
    const available = Math.max(0, Math.floor(Number(loyalty?.points) || 0))
    if (available < settings.minRedeem || requested < settings.minRedeem) {
        throw new CheckoutError(`Minimum ${settings.minRedeem} loyalty points required to redeem`)
    }
    const maxByAmount = Math.floor(((Math.max(0, Number(amountBasis) || 0) * settings.maxRedeemPct) / 100) / settings.pointValue)
    const points = Math.min(requested, available, Math.max(0, maxByAmount))
    if (points < settings.minRedeem) throw new CheckoutError('Loyalty points cannot be applied to this order amount')
    return { points, discount: money(points * settings.pointValue) }
}

async function reserveOne(item) {
    const product = await ProductModel.findOne({ _id: item.productId, publish: true }).select('stock variants').lean()
    if (!product) throw new CheckoutError('A saree in your bag is no longer available', 409)
    if (item.variant?.name) {
        const variant = (product.variants || []).find(candidate => cleanString(candidate?.name, 120) === item.variant.name)
        if (!variant) throw new CheckoutError('A selected saree option is no longer available', 409)
        if (variant.stock === null || variant.stock === undefined) return false
        const updated = await ProductModel.findOneAndUpdate(
            { _id: item.productId, publish: true, variants: { $elemMatch: { name: item.variant.name, stock: { $gte: item.quantity } } } },
            { $inc: { 'variants.$[elem].stock': -item.quantity } },
            { arrayFilters: [{ 'elem.name': item.variant.name, 'elem.stock': { $gte: item.quantity } }], new: true }
        ).select('_id').lean()
        if (!updated) throw new CheckoutError('A saree in your bag does not have enough stock', 409)
        return true
    }
    if (product.stock === null || product.stock === undefined) return false
    const updated = await ProductModel.findOneAndUpdate(
        { _id: item.productId, publish: true, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { new: true }
    ).select('_id').lean()
    if (!updated) throw new CheckoutError('A saree in your bag does not have enough stock', 409)
    return true
}

export async function reserveStock(items) {
    const reserved = []
    try {
        for (const item of items) {
            item.stockReserved = await reserveOne(item)
            if (item.stockReserved) reserved.push(item)
        }
        return items
    } catch (error) {
        await releaseStock(reserved)
        throw error
    }
}

export async function releaseStock(items = []) {
    for (const item of items) {
        if (!item?.stockReserved) continue
        try {
            if (item.variant?.name) {
                await ProductModel.findOneAndUpdate(
                    { _id: item.productId, 'variants.name': item.variant.name },
                    { $inc: { 'variants.$[elem].stock': item.quantity } },
                    { arrayFilters: [{ 'elem.name': item.variant.name }] }
                )
            } else {
                await ProductModel.updateOne({ _id: item.productId, stock: { $type: 'number' } }, { $inc: { stock: item.quantity } })
            }
            item.stockReserved = false
        } catch {}
    }
}

export const toPaise = (rupees) => Math.round(money(rupees) * 100)
export const fromPaise = (paise) => money((Number(paise) || 0) / 100)
export const amountsMatchPaise = (actualPaise, expectedRupees, tolerancePaise = 100) =>
    Math.abs((Number(actualPaise) || 0) - toPaise(expectedRupees)) <= tolerancePaise
