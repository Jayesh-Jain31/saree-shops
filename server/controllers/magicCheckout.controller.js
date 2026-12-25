import CouponModel from '../models/coupon.model.js'
import SettingModel from '../models/settings.model.js'
import UserModel from '../models/user.model.js'
import CheckoutSessionModel from '../models/checkoutSession.model.js'
import sendEmail from '../config/sendEmail.js'
import { sendFreeTextWhatsApp } from '../utils/whatsapp.js'
import Razorpay from '../config/razorpay.js'
import { CheckoutError, deliveryChargeForPincode, fromPaise, quoteCoupon, toPaise } from '../utils/checkoutPricing.js'
import { cleanEmail, cleanString, escapeHtml, isValidEmail, money } from '../utils/security.js'

// Short-lived compatibility caches. The persisted CheckoutSession is the
// authority; these are only populated after a session has been validated.
const popupCouponMap = new Map()
const popupAddressMap = new Map()
const abandonedSentMap = new Map()
const TTL = 30 * 60 * 1000

export function getPopupCoupon(razorpayOrderId) {
    const entry = popupCouponMap.get(razorpayOrderId)
    if (!entry) return null
    if (Date.now() - entry.ts > TTL) { popupCouponMap.delete(razorpayOrderId); return null }
    return entry
}

export function getPopupAddresses(razorpayOrderId) {
    const entry = popupAddressMap.get(razorpayOrderId)
    if (!entry) return null
    if (Date.now() - entry.ts > TTL) { popupAddressMap.delete(razorpayOrderId); return null }
    return entry.addresses
}

export function debugController(request, response) {
    return response.status(404).json({ message: 'Not found', error: true, success: false })
}

async function resolveSession(orderId) {
    const id = cleanString(orderId, 128)
    if (!id) return { session: null, razorpayOrder: null, resolvedOrderId: '' }
    let session = await CheckoutSessionModel.findOne({ $or: [{ razorpayOrderId: id }, { receipt: id }] }).lean()
    let razorpayOrder = null
    let resolvedOrderId = session?.razorpayOrderId || ''
    try {
        if (id.startsWith('order_')) {
            razorpayOrder = await Razorpay.orders.fetch(id)
            resolvedOrderId = razorpayOrder?.id || id
        } else {
            const result = await Razorpay.orders.all({ receipt: id })
            razorpayOrder = result?.items?.[0] || null
            resolvedOrderId = razorpayOrder?.id || ''
        }
    } catch {}
    if (!session && resolvedOrderId) session = await CheckoutSessionModel.findOne({ razorpayOrderId: resolvedOrderId }).lean()
    if (!session && razorpayOrder?.receipt) session = await CheckoutSessionModel.findOne({ receipt: razorpayOrder.receipt }).lean()
    if (session && resolvedOrderId && session.razorpayOrderId && session.razorpayOrderId !== resolvedOrderId) return { session: null, razorpayOrder, resolvedOrderId }
    return { session, razorpayOrder, resolvedOrderId }
}

const cleanPopupAddress = (addr = {}) => ({
    id: cleanString(addr.id, 128),
    name: cleanString(addr.name, 100),
    contact: String(addr.contact || '').replace(/\D/g, '').slice(-10),
    line1: cleanString(addr.line1, 300),
    line2: cleanString(addr.line2, 300),
    city: cleanString(addr.city, 100),
    state: cleanString(addr.state, 100),
    zipcode: cleanString(addr.zipcode, 10),
    country: cleanString(addr.country, 60) || 'IN',
    isSelected: addr.isSelected === true || addr.selected === true,
})

export async function shippingInfoController(request, response) {
    const rawAddresses = Array.isArray(request.body?.addresses) ? request.body.addresses.slice(0, 10) : []
    try {
        const { session, resolvedOrderId } = await resolveSession(request.body?.order_id)
        if (!session || session.status === 'completed' || session.status === 'failed' || new Date(session.expiresAt) <= new Date()) {
            return response.status(200).json({
                addresses: rawAddresses.map(addr => ({ id: cleanString(addr?.id, 128), serviceable: false, cod: false, cod_fee: 0, shipping_fee: 0, pickup_available: false })),
            })
        }
        const codSetting = await SettingModel.findOne({ key: 'cod_enabled' }).lean()
        const globalCodOn = codSetting ? codSetting.value !== 'false' : true
        const user = await UserModel.findById(session.userId).select('codRestricted isFraudBlocked').lean()
        const codAvailable = globalCodOn && !user?.codRestricted && !user?.isFraudBlocked
        const addresses = rawAddresses.map(cleanPopupAddress)
        const result = []
        for (const addr of addresses) {
            const validPin = /^[1-9]\d{5}$/.test(addr.zipcode)
            const validCountry = ['IN', 'in', 'India', 'india'].includes(addr.country)
            const serviceable = validPin && validCountry
            const shippingRupees = serviceable ? await deliveryChargeForPincode(addr.zipcode, Math.max(0, money(session.subTotalAmt) - money(session.bundleDiscount))) : 0
            addr._computedShippingRupees = shippingRupees
            result.push({
                id: addr.id,
                serviceable,
                cod: serviceable && codAvailable,
                cod_fee: 0,
                shipping_fee: toPaise(shippingRupees),
                pickup_available: false,
            })
        }
        const selected = addresses.find(addr => addr.isSelected) || addresses[0]
        await CheckoutSessionModel.updateOne(
            { _id: session._id },
            {
                popupAddresses: addresses,
                ...(selected && {
                    deliveryCharge: selected._computedShippingRupees || 0,
                    deliveryAddressSnapshot: {
                        name: selected.name,
                        mobile: selected.contact,
                        address_line: [selected.line1, selected.line2].filter(Boolean).join(', '),
                        city: selected.city,
                        state: selected.state,
                        pincode: selected.zipcode,
                        country: 'India',
                        landmark: selected.line2,
                    },
                }),
            }
        )
        if (resolvedOrderId) popupAddressMap.set(resolvedOrderId, { addresses, ts: Date.now() })
        return response.status(200).json({ addresses: result })
    } catch {
        return response.status(200).json({
            addresses: rawAddresses.map(addr => ({ id: cleanString(addr?.id, 128), serviceable: false, cod: false, cod_fee: 0, shipping_fee: 0, pickup_available: false })),
        })
    }
}

export async function getPromotionsController(request, response) {
    try {
        const orderId = cleanString(request.body?.order_id, 128)
        let session = null
        if (orderId) {
            ;({ session } = await resolveSession(orderId))
            if (!session) return response.status(200).json({ promotions: [] })
        }
        const now = new Date()
        const coupons = await CouponModel.find({
            isActive: true,
            ...(session ? {} : { discountType: { $ne: 'first_order' } }),
            $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
        }).limit(50).lean()
        const promotions = []
        for (const coupon of coupons) {
            if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usageCount >= coupon.usageLimit) continue
            if (session) {
                try {
                    await quoteCoupon({
                        code: coupon.code,
                        userId: session.userId,
                        amount: fromPaise(session.amountPaise) + money(session.deliveryCharge),
                        deliveryCharge: session.deliveryCharge,
                    })
                } catch { continue }
            }
            let summary = ''
            let description = ''
            if (coupon.discountType === 'percentage' || coupon.discountType === 'first_order') {
                summary = `${coupon.discountValue}% off on total cart value`
                description = `${coupon.discountValue}% off on total cart value${coupon.maxDiscount ? ` upto ₹${coupon.maxDiscount}` : ''}${coupon.minOrderAmount ? ` on orders above ₹${coupon.minOrderAmount}` : ''}`
            } else if (coupon.discountType === 'flat') {
                summary = `₹${coupon.discountValue} off on total cart value`
                description = `₹${coupon.discountValue} off${coupon.minOrderAmount ? ` on a minimum cart value of ₹${coupon.minOrderAmount}` : ''}`
            } else if (coupon.discountType === 'free_shipping') {
                summary = 'Free shipping on this order'
                description = 'Free shipping applied on this order'
            }
            promotions.push({ code: coupon.code, summary, description })
        }
        return response.status(200).json({ promotions })
    } catch {
        return response.status(200).json({ promotions: [] })
    }
}

export async function applyPromotionController(request, response) {
    try {
        const code = cleanString(request.body?.code, 64).toUpperCase()
        if (!code) return response.status(200).json({ failure_code: 'INVALID_PROMOTION' })
        const { session, razorpayOrder, resolvedOrderId } = await resolveSession(request.body?.order_id)
        if (!session || !resolvedOrderId || session.status === 'completed' || session.status === 'failed' || new Date(session.expiresAt) <= new Date()) {
            return response.status(200).json({ failure_code: 'INVALID_PROMOTION' })
        }
        // Never trust amount/cart from the callback. The session amount was
        // computed from DB products when the Razorpay order was created.
        const basis = money(fromPaise(session.amountPaise) + money(session.deliveryCharge) + money(session.couponDiscount))
        let quote
        try {
            quote = await quoteCoupon({ code, userId: session.userId, amount: basis, deliveryCharge: session.deliveryCharge })
        } catch (error) {
            return response.status(200).json({ failure_code: error instanceof CheckoutError && /minimum/i.test(error.message) ? 'REQUIREMENT_NOT_MET' : 'INVALID_PROMOTION' })
        }
        const discountPaise = toPaise(quote.discount)
        await CheckoutSessionModel.updateOne(
            { _id: session._id },
            { couponCode: quote.code, couponDiscount: quote.discount, couponBasisAmt: basis }
        )
        popupCouponMap.set(resolvedOrderId, { code: quote.code, discountRupees: quote.discount, ts: Date.now() })
        try {
            await Razorpay.orders.edit(resolvedOrderId, {
                notes: {
                    ...(razorpayOrder?.notes || {}),
                    session_id: String(session._id),
                    user_id: String(session.userId),
                    popup_coupon_code: quote.code,
                    popup_coupon_discount: String(Math.round(quote.discount)),
                },
            })
        } catch {}
        return response.status(200).json({
            promotion: {
                reference_id: String(quote.coupon._id),
                type: 'offer',
                code: quote.code,
                value: discountPaise,
                value_type: 'fixed_amount',
                description: quote.freeShipping ? 'Free shipping' : `${quote.code} applied`,
            },
        })
    } catch {
        return response.status(200).json({ failure_code: 'INVALID_PROMOTION' })
    }
}

export async function abandonedCheckoutWebhookController(request, response) {
    response.status(200).json({ success: true })
    try {
        const body = request.body || {}
        const orderId = body.order_id || body.razorpay_order_id || body.receipt || body.order?.id || ''
        const { session } = await resolveSession(orderId)
        if (!session || session.status !== 'pending') return
        const dedupeKey = String(session._id)
        if (abandonedSentMap.has(dedupeKey) && Date.now() - abandonedSentMap.get(dedupeKey) < 24 * 60 * 60 * 1000) return

        const user = await UserModel.findById(session.userId).select('name email mobile').lean()
        const snapshot = session.deliveryAddressSnapshot || {}
        const phone = String(snapshot.mobile || user?.mobile || '').replace(/\D/g, '').slice(-10)
        const email = cleanEmail(user?.email)
        const name = cleanString(snapshot.name || user?.name, 100) || 'there'
        const itemNames = (session.items || []).filter(item => !item.isFreeGift).map(item => cleanString(item.product_details?.name, 120)).filter(Boolean).join(', ')
        const amount = money(fromPaise(session.amountPaise) + money(session.deliveryCharge) - money(session.couponDiscount))
        abandonedSentMap.set(dedupeKey, Date.now())

        if (/^[6-9]\d{9}$/.test(phone)) {
            const msgBody = `Hi ${name}, you left your cart at Akshara Collection without completing payment!${itemNames ? `\n\nItems: ${itemNames}` : ''}${amount ? `\nTotal: ₹${amount}` : ''}\n\nComplete your order here 👉 https://saree-shops-iota.vercel.app/`
            sendFreeTextWhatsApp(phone, msgBody).catch(() => {})
        }
        if (isValidEmail(email)) {
            sendEmail({
                sendTo: email,
                subject: 'You left something behind! 🛍️',
                html: `<div style="font-family:sans-serif;max-width:520px;margin:auto;padding:24px">
                    <h2 style="color:#4f6b4e">Your cart is waiting!</h2>
                    <p>Hi ${escapeHtml(name)},</p>
                    <p>You started checkout but didn't complete your payment.</p>
                    ${itemNames ? `<p><strong>Items:</strong> ${escapeHtml(itemNames)}</p>` : ''}
                    ${amount ? `<p><strong>Total:</strong> ₹${escapeHtml(amount)}</p>` : ''}
                    <a href="https://saree-shops-iota.vercel.app/" style="display:inline-block;margin-top:16px;padding:12px 24px;background:#4f6b4e;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">Complete Your Order</a>
                    <p style="margin-top:24px;color:#9ca3af;font-size:12px">Akshara Collection</p>
                </div>`,
            }).catch(() => {})
        }
    } catch {}
}
