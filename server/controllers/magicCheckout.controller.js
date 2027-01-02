import UserModel from '../models/user.model.js'
import CheckoutSessionModel from '../models/checkoutSession.model.js'
import sendEmail from '../config/sendEmail.js'
import { premiumEmail } from '../utils/premiumEmail.js'
import { sendFreeTextWhatsApp } from '../utils/whatsapp.js'
import Razorpay from '../config/razorpay.js'
import { deliveryChargeForPincode, describeCoupon, ensureWelcomeCoupon, quoteCoupon, COD_FEE_RUPEES, toPaise } from '../utils/checkoutPricing.js'
import CouponModel from '../models/coupon.model.js'
import { cleanEmail, cleanString, escapeHtml, isValidEmail, money } from '../utils/security.js'

// Short-lived compatibility cache. The persisted CheckoutSession is the
// authority; this is only populated after a session has been validated.
const popupAddressMap = new Map()
const abandonedSentMap = new Map()
const TTL = 30 * 60 * 1000
const COD_FEE = COD_FEE_RUPEES

export function getPopupAddresses(razorpayOrderId) {
    const entry = popupAddressMap.get(razorpayOrderId)
    if (!entry) return null
    if (Date.now() - entry.ts > TTL) { popupAddressMap.delete(razorpayOrderId); return null }
    return entry.addresses
}

export function debugController(request, response) {
    return response.status(404).json({ message: 'Not found', error: true, success: false })
}

// Razorpay Magic Checkout sends order_id as our receipt value and
// razorpay_order_id without the order_ prefix. Accept both, plus the
// full order_ id, and bind them to the persisted session / fetched
// Razorpay order before trusting anything in the callback.
const asRazorpayOrderId = (value) => {
    const id = cleanString(typeof value === 'number' ? String(value) : value, 128)
    if (!id) return ''
    return id.startsWith('order_') ? id : `order_${id}`
}

async function resolveSession(body = {}) {
    const rawReceipt = body.order_id || body.receipt || body.order?.receipt
    const receipt = cleanString(typeof rawReceipt === 'number' ? String(rawReceipt) : rawReceipt, 128)
    const suppliedOrderId = asRazorpayOrderId(body.razorpay_order_id || body.razorpayOrderId || body.order?.id || (receipt.startsWith('order_') ? receipt : ''))
    let session = null
    if (receipt || suppliedOrderId) {
        const clauses = []
        if (receipt) clauses.push({ receipt })
        if (suppliedOrderId) clauses.push({ razorpayOrderId: suppliedOrderId })
        session = await CheckoutSessionModel.findOne({ $or: clauses }).lean().catch(() => null)
    }
    let razorpayOrder = null
    const fetchId = suppliedOrderId || session?.razorpayOrderId || ''
    if (fetchId) {
        try { razorpayOrder = await Razorpay.orders.fetch(fetchId) } catch {}
    } else if (receipt) {
        try {
            const result = await Razorpay.orders.all({ receipt })
            razorpayOrder = result?.items?.[0] || null
        } catch {}
    }
    const resolvedOrderId = razorpayOrder?.id || suppliedOrderId || session?.razorpayOrderId || ''
    if (!session && resolvedOrderId) session = await CheckoutSessionModel.findOne({ razorpayOrderId: resolvedOrderId }).lean().catch(() => null)
    if (!session && razorpayOrder?.receipt) session = await CheckoutSessionModel.findOne({ receipt: razorpayOrder.receipt }).lean().catch(() => null)
    if (session) {
        // Reject any binding mismatch; never let a callback for one
        // checkout mutate or price another checkout's session.
        if (receipt && session.receipt && receipt !== session.receipt && receipt !== session.razorpayOrderId) return { session: null, razorpayOrder, resolvedOrderId, bindingMismatch: true }
        if (suppliedOrderId && session.razorpayOrderId && suppliedOrderId !== session.razorpayOrderId) return { session: null, razorpayOrder, resolvedOrderId, bindingMismatch: true }
        if (razorpayOrder?.receipt && session.receipt && razorpayOrder.receipt !== session.receipt) return { session: null, razorpayOrder, resolvedOrderId, bindingMismatch: true }
        const noteSessionId = cleanString(razorpayOrder?.notes?.session_id, 128)
        if (noteSessionId && noteSessionId !== String(session._id)) return { session: null, razorpayOrder, resolvedOrderId, bindingMismatch: true }
        if (!session.razorpayOrderId && resolvedOrderId) {
            // Order creation updates razorpayOrderId after Razorpay
            // responds; the callback can race that update. Bind it now
            // only because receipt/notes above already matched.
            await CheckoutSessionModel.updateOne({ _id: session._id, $or: [{ razorpayOrderId: null }, { razorpayOrderId: '' }] }, { razorpayOrderId: resolvedOrderId }).catch(() => {})
            session = { ...session, razorpayOrderId: resolvedOrderId }
        }
    }
    return { session, razorpayOrder, resolvedOrderId }
}

// A fetched Razorpay order is server-verified evidence even if this
// backend instance cannot see the CheckoutSession (callback URL pointing
// at the second backend / different DB). Only trust it when its notes
// prove it is one of our Magic Checkout orders (full online / full COD).
const isVerifiedNativeRazorpayOrder = (order) => Boolean(order)
    && order.currency === 'INR'
    && ['created', 'attempted'].includes(String(order.status || ''))
    && Number(order.amount) > 0
    && cleanString(order.notes?.payment_mode, 32) === 'MAGIC'
    && Number(order.notes?.cod_fee) === COD_FEE
    && Boolean(cleanString(order.notes?.session_id, 128))
    && Boolean(cleanString(order.notes?.user_id, 128))

const firstString = (...values) => {
    for (const value of values) {
        const cleaned = cleanString(typeof value === 'number' ? String(value) : value, 300)
        if (cleaned) return cleaned
    }
    return ''
}

const cleanPopupAddress = (addr = {}, index = 0) => {
    const rawPin = firstString(addr.zipcode, addr.pincode, addr.pin_code, addr.postal_code, addr.pin)
    const pinDigits = rawPin.replace(/\D/g, '')
    return {
        id: firstString(addr.id, addr.address_id, addr.addressId) || String(index),
        name: cleanString(addr.name, 100),
        contact: String(addr.contact || addr.mobile || addr.phone || '').replace(/\D/g, '').slice(-10),
        line1: firstString(addr.line1, addr.address_line, addr.addressLine, addr.address),
        line2: firstString(addr.line2, addr.landmark, addr.area),
        city: cleanString(addr.city, 100),
        state: firstString(addr.state, addr.state_name),
        state_code: cleanString(addr.state_code || addr.stateCode, 10).toUpperCase(),
        zipcode: pinDigits.length === 6 ? pinDigits : rawPin,
        country: firstString(addr.country, addr.country_code, addr.countryCode) || 'IN',
        isSelected: addr.isSelected === true || addr.selected === true || addr.is_default === true || addr.default === true,
    }
}

const rawPopupAddresses = (body = {}) => {
    if (Array.isArray(body.addresses)) return body.addresses.slice(0, 10)
    if (body.address && typeof body.address === 'object') return [body.address]
    const shipping = body.customer_details?.shipping_address || body.customer_details?.billing_address
    if (shipping && typeof shipping === 'object') return [{ ...shipping, name: shipping.name || body.customer_details?.name, contact: shipping.contact || body.customer_details?.contact || body.contact }]
    if (body.zipcode || body.pincode) return [body]
    return []
}

// Razorpay expects serviceability inside shipping_methods[] per address;
// a flat { serviceable, cod, shipping_fee } address object is ignored,
// which made every PIN look unserviceable in the popup.
const shippingResponseAddress = (addr, { serviceable, shippingRupees = 0 }) => ({
    id: addr.id,
    zipcode: addr.zipcode,
    state_code: addr.state_code || '',
    country: 'IN',
    shipping_methods: [{
        id: '1',
        description: serviceable ? 'Standard delivery' : 'Delivery not available',
        name: serviceable ? 'Standard delivery (3-5 business days)' : 'Not serviceable',
        serviceable,
        shipping_fee: serviceable ? toPaise(shippingRupees) : 0,
        cod: serviceable,
        cod_fee: serviceable ? toPaise(COD_FEE) : 0,
    }],
})

export async function shippingInfoController(request, response) {
    const addresses = rawPopupAddresses(request.body || {}).map(cleanPopupAddress)
    const unserviceable = () => response.status(200).json({
        addresses: addresses.map(addr => shippingResponseAddress(addr, { serviceable: false })),
    })
    try {
        const { session, razorpayOrder, resolvedOrderId, bindingMismatch } = await resolveSession(request.body || {})
        const isNativeMagicSession = session?.paymentMode === 'MAGIC'
            && money(session.codFee) === COD_FEE
            && Number(session.grandTotalAmt) > 0
            && !['completed', 'failed', 'expired'].includes(session.status)
            && !(session.expiresAt && new Date(session.expiresAt) <= new Date())
        // Fail closed unless either the persisted session or the fetched
        // Razorpay order proves this is our Magic Checkout session.
        if (!isNativeMagicSession && (session || bindingMismatch || !isVerifiedNativeRazorpayOrder(razorpayOrder))) return unserviceable()

        const merchandiseAmt = session
            ? Math.max(0, money(session.merchandiseAmt) || money(session.subTotalAmt) - money(session.bundleDiscount))
            : Math.max(0, money(Number(razorpayOrder.notes?.merchandise_total) || (Number(razorpayOrder.amount) || 0) / 100))
        // Partial wallet was folded into line items at order creation
        // up to merchandise - ₹1; any wallet beyond the allocated
        // part covers delivery, so the shipping fee returned here is
        // reduced by the excess. A coupon applied in the popup is
        // subtracted by Razorpay as a promotion (partial wallet +
        // coupon combine), so it must NOT also reduce shipping.
        // Popup total then stays exactly grand - coupon - wallet
        // (+ COD fee).
        const sessionWallet = money(session?.walletDeduction)
        const sessionCouponDiscount = money(session?.couponDiscount)
        const initialDiscount = money(sessionWallet + sessionCouponDiscount)
        const discountLineAlloc = session?.discountLineAllocAmt !== undefined && session?.discountLineAllocAmt !== null
            ? money(session.discountLineAllocAmt)
            : (initialDiscount > 0 && merchandiseAmt > 0
                ? Math.min(initialDiscount, Math.max(0, merchandiseAmt - 1)) : 0)
        const result = []
        for (const addr of addresses) {
            const validPin = /^[1-9]\d{5}$/.test(addr.zipcode)
            const validCountry = ['IN', 'IND', 'INDIA'].includes(String(addr.country || 'IN').trim().toUpperCase())
            // Pan-India delivery: a valid Indian PIN is serviceable.
            // Delivery zones only set the fee; no matching zone means
            // the default (free) delivery, not rejection.
            const serviceable = validPin && validCountry
            let shippingRupees = 0
            if (serviceable) {
                try {
                    shippingRupees = await deliveryChargeForPincode(addr.zipcode, merchandiseAmt)
                } catch {
                    // A zone-lookup failure must not reject the PIN; keep
                    // the session's known charge for the same PIN, else 0.
                    shippingRupees = session?.deliveryAddressSnapshot?.pincode === addr.zipcode
                        ? money(session.deliveryCharge)
                        : 0
                }
            }
            addr._computedDeliveryRupees = money(shippingRupees)
            // Legacy sessions (pre-2-Jan-evening) folded a bag-applied
            // coupon into line items at creation: discountLineAllocAmt
            // then exceeds the wallet-only allocation. Only that folded
            // coupon may also reduce the shipping fee. A coupon applied
            // inside the popup is subtracted by Razorpay itself as a
            // promotion; reducing shipping too would double-discount.
            const walletOnlyAlloc = sessionWallet > 0 && merchandiseAmt > 0
                ? Math.min(sessionWallet, Math.max(0, merchandiseAmt - 1)) : 0
            const foldedCoupon = Boolean(session?.couponCode) && discountLineAlloc > walletOnlyAlloc
            let couponDiscount = sessionCouponDiscount
            if (foldedCoupon && serviceable) {
                // Re-quote per address: free-shipping / capped discounts
                // depend on the final delivery charge.
                const requote = await quoteCoupon({
                    code: session.couponCode, userId: session.userId,
                    amount: merchandiseAmt, deliveryCharge: shippingRupees,
                }).catch(() => null)
                if (requote && (requote.discount > 0 || requote.freeShipping)) couponDiscount = money(requote.discount)
            }
            // Cap so at least ₹1 stays payable after partial wallet,
            // matching the cap applied in the popup promotion.
            if (session?.couponCode) {
                const maxCoupon = Math.max(0, money(merchandiseAmt + shippingRupees - sessionWallet - 1))
                couponDiscount = money(Math.min(couponDiscount, maxCoupon))
            }
            addr._couponDiscount = couponDiscount
            const coverDiscount = money(sessionWallet + (foldedCoupon ? couponDiscount : 0))
            const discountDeliveryCover = money(Math.max(0, coverDiscount - discountLineAlloc))
            addr._computedShippingRupees = money(Math.max(0, shippingRupees - discountDeliveryCover))
            addr._serviceable = serviceable
            result.push(shippingResponseAddress(addr, { serviceable, shippingRupees: addr._computedShippingRupees }))
        }

        const selected = addresses.find(addr => addr.isSelected && addr._serviceable)
            || addresses.find(addr => addr._serviceable)
            || addresses[0]
        if (session && selected?._serviceable) {
            // Real delivery charge for the order record; the fee shown in
            // the popup is this minus wallet delivery cover (above).
            const selectedDeliveryCharge = money(selected._computedDeliveryRupees ?? selected._computedShippingRupees ?? 0)
            // merchandiseAmt stays pre-coupon; an applied coupon
            // discount survives address/shipping changes exactly once,
            // and partial wallet + coupon combine: remainder below is
            // grand (after coupon) - wallet.
            const couponDiscount = session.couponCode
                ? money(selected._couponDiscount ?? sessionCouponDiscount)
                : 0
            const grandTotalAmt = money(Math.max(0, merchandiseAmt - couponDiscount) + selectedDeliveryCharge)
            const remainderAmt = money(Math.max(0, grandTotalAmt - sessionWallet))
            const existing = session.deliveryAddressSnapshot || {}
            await CheckoutSessionModel.updateOne(
                { _id: session._id, status: { $nin: ['completed', 'failed', 'expired'] } },
                {
                    popupAddresses: addresses,
                    // Final popup-address delivery. initialDeliveryCharge
                    // and razorpayOrderAmountPaise are intentionally not
                    // overwritten: they record what the order was created
                    // with, while amountPaise/grandTotalAmt/codBalance
                    // track the final collectible arithmetic.
                    merchandiseAmt,
                    ...(session.couponCode ? { couponDiscount } : {}),
                    deliveryCharge: selectedDeliveryCharge,
                    deliveryKnown: true,
                    grandTotalAmt,
                    amountPaise: toPaise(remainderAmt),
                    codFee: COD_FEE,
                    codBalance: money(remainderAmt + COD_FEE),
                    // Razorpay's shipping callback often carries only
                    // id/zipcode/state_code/country. Merge, never blank
                    // out the saved full address snapshot.
                    deliveryAddressSnapshot: {
                        name: selected.name || existing.name || '',
                        mobile: selected.contact || existing.mobile || '',
                        address_line: [selected.line1, selected.line2].filter(Boolean).join(', ') || existing.address_line || '',
                        city: selected.city || existing.city || '',
                        state: selected.state || selected.state_code || existing.state || '',
                        pincode: selected.zipcode || existing.pincode || '',
                        country: 'India',
                        landmark: selected.line2 || existing.landmark || '',
                    },
                }
            ).catch(() => {})
        } else if (session) {
            await CheckoutSessionModel.updateOne({ _id: session._id }, { popupAddresses: addresses }).catch(() => {})
        }
        if (resolvedOrderId) popupAddressMap.set(resolvedOrderId, { addresses, ts: Date.now() })
        return response.status(200).json({ addresses: result })
    } catch {
        return unserviceable()
    }
}

const isLiveMagicSession = (session) => session?.paymentMode === 'MAGIC'
    && money(session.codFee) === COD_FEE
    && Number(session.grandTotalAmt) > 0
    && !['completed', 'failed', 'expired'].includes(session.status)
    && !(session.expiresAt && new Date(session.expiresAt) <= new Date())

const sessionMerchandiseAmt = (session) => Math.max(0,
    money(session?.merchandiseAmt) || money(session?.subTotalAmt) - money(session?.bundleDiscount))

// Razorpay contract (Magic Checkout promotions APIs): request carries
// order_id (= our receipt), optional contact/email; get-promotions
// returns { promotions: [{ code, summary, description }] } and
// apply-promotion returns { promotion: { reference_id, type, code,
// value (paise), value_type, description } } or HTTP 200
// { failure_code: INVALID_PROMOTION|LOGIN_REQUIRED|REQUIREMENT_NOT_MET,
//   failure_reason }. Anything else (non-200, wrong shape, callback URL
// unreachable / wrong mode) surfaces in the popup only as a generic
// "Something went wrong", so every outcome is logged server-side.
const logPromotion = (event, details) => console.log(`[magic-promotions] ${event}`, details)

export async function getPromotionsController(request, response) {
    try {
        // Seed first so the advertised coupon exists in admin even if
        // this customer turns out ineligible (never re-activates a
        // record admin switched off).
        await ensureWelcomeCoupon().catch(error => logPromotion('seed-failed', { message: error?.message }))
        const { session, bindingMismatch } = await resolveSession(request.body || {})
        if (!isLiveMagicSession(session) || bindingMismatch) {
            logPromotion('get-none', { sessionFound: Boolean(session), bindingMismatch: Boolean(bindingMismatch), status: session?.status || '' })
            return response.status(200).json({ promotions: [] })
        }
        // Offer ALL active coupons this customer can actually use
        // (admin-created ones included, not only WELCOME10) inside
        // the Razorpay popup — also when wallet is partially used
        // (coupon + partial wallet combine, Akshara 2 Jan 2027).
        // The bag list shows every coupon incl. ineligible ones with
        // reasons; the popup lists the eligible ones. One coupon per
        // order is enforced in apply-promotion, so listing all here
        // cannot double-discount.
        const merchandiseAmt = sessionMerchandiseAmt(session)
        const walletDeduction = money(session.walletDeduction)
        const coupons = await CouponModel.find({ isActive: true })
            .select('code discountType discountValue minOrderAmount maxDiscount expiresAt')
            .sort({ createdAt: -1 }).limit(50).lean()
        const promotions = []
        for (const coupon of coupons) {
            try {
                const quote = await quoteCoupon({
                    code: coupon.code, userId: session.userId,
                    amount: merchandiseAmt, deliveryCharge: money(session.deliveryCharge),
                })
                // Capped so at least ₹1 stays payable after wallet.
                const cappedDiscount = money(Math.min(quote.discount,
                    Math.max(0, merchandiseAmt + money(session.deliveryCharge) - walletDeduction - 1)))
                if (!(cappedDiscount > 0) && !quote.freeShipping) continue
                const { summary, description } = describeCoupon(coupon)
                promotions.push({ code: coupon.code, summary, description })
            } catch { /* ineligible for this customer/order: not offered */ }
        }
        // Bag-preselected coupon first so the customer sees their pick.
        if (session.preselectedCouponCode) {
            promotions.sort((a, b) => Number(b.code === session.preselectedCouponCode) - Number(a.code === session.preselectedCouponCode))
        }
        logPromotion('get-offered', { sessionId: String(session._id), codes: promotions.map(promotion => promotion.code) })
        return response.status(200).json({ promotions })
    } catch (error) {
        logPromotion('get-error', { message: error?.message || '' })
        return response.status(200).json({ promotions: [] })
    }
}

export async function applyPromotionController(request, response) {
    const fail = (failure_code, failure_reason) => {
        logPromotion('apply-failed', { failure_code, failure_reason })
        return response.status(200).json({ failure_code, failure_reason })
    }
    try {
        await ensureWelcomeCoupon().catch(error => logPromotion('seed-failed', { message: error?.message }))
        const body = request.body || {}
        const code = cleanString(body.code || body.promotion_code || body.coupon_code || body.promotion?.code, 64).toUpperCase()
        if (!code) return fail('INVALID_PROMOTION', 'Invalid coupon code')
        const { session, bindingMismatch } = await resolveSession(body)
        if (!isLiveMagicSession(session) || bindingMismatch) {
            logPromotion('apply-no-session', { sessionFound: Boolean(session), bindingMismatch: Boolean(bindingMismatch), status: session?.status || '' })
            return fail('REQUIREMENT_NOT_MET', 'This checkout has expired. Please reopen checkout and try again.')
        }
        // Partial wallet + coupon combine: wallet was folded into
        // line items at order creation, this promotion is subtracted
        // by Razorpay on top. One coupon per order: applying again
        // (same or another code) would double-discount.
        if (session.couponCode) {
            return fail('REQUIREMENT_NOT_MET', session.couponCode === code
                ? `${code} is already applied to this order.`
                : `Only one coupon can be used per order. ${session.couponCode} is already applied.`)
        }
        const merchandiseAmt = sessionMerchandiseAmt(session)
        let quote
        try {
            quote = await quoteCoupon({
                code, userId: session.userId, amount: merchandiseAmt,
                deliveryCharge: money(session.deliveryCharge),
            })
        } catch (error) {
            // Clear customer reason (e.g. first-order only, minimum
            // order), in the documented failure shape.
            return fail('REQUIREMENT_NOT_MET', error?.message || 'This coupon is not applicable to this order')
        }
        if (!(quote.discount > 0) && !quote.freeShipping) return fail('REQUIREMENT_NOT_MET', 'This coupon is not applicable to this order')
        const deliveryCharge = money(session.deliveryCharge)
        const walletDeduction = money(session.walletDeduction)
        // Cap the discount so at least ₹1 stays payable after partial
        // wallet: grand = merchandise - coupon + delivery, Razorpay
        // online = grand - wallet, COD collect = grand - wallet + fee.
        // (Wallet covering everything after the coupon places the
        // order directly from the bag instead of opening Razorpay.)
        const discount = money(Math.min(quote.discount,
            Math.max(0, merchandiseAmt + deliveryCharge - walletDeduction - 1)))
        if (!(discount > 0)) return fail('REQUIREMENT_NOT_MET', 'This coupon is not applicable to this order')
        const grandTotalAmt = money(Math.max(0, merchandiseAmt - discount) + deliveryCharge)
        const remainderAmt = money(Math.max(0, grandTotalAmt - walletDeduction))
        // Idempotent per code via the already-applied guard above;
        // pending sessions only, so a coupon cannot mutate a checkout
        // already being verified. Usage is claimed at finalize.
        const updated = await CheckoutSessionModel.findOneAndUpdate(
            { _id: session._id, status: 'pending', $or: [{ couponCode: '' }, { couponCode: null }, { couponCode: { $exists: false } }] },
            {
                couponCode: quote.code,
                couponDiscount: discount,
                couponBasisAmt: merchandiseAmt,
                grandTotalAmt,
                amountPaise: toPaise(remainderAmt),
                codBalance: money(remainderAmt + COD_FEE),
            },
            { new: true }
        ).lean()
        if (!updated) return fail('REQUIREMENT_NOT_MET', 'This checkout has expired. Please reopen checkout and try again.')
        logPromotion('apply-success', { sessionId: String(session._id), code: quote.code, discount, walletDeduction })
        return response.status(200).json({
            promotion: {
                reference_id: String(quote.coupon?._id || quote.code),
                type: 'coupon',
                code: quote.code,
                // Docs: value is applied as-is in paise regardless of
                // value_type, so send the exact capped discount.
                value: toPaise(discount),
                value_type: 'fixed_amount',
                description: `${quote.code} — ₹${discount} off`,
            },
        })
    } catch (error) {
        logPromotion('apply-error', { message: error?.message || '' })
        return fail('REQUIREMENT_NOT_MET', 'Coupon could not be applied. Please try again.')
    }
}

export async function abandonedCheckoutWebhookController(request, response) {
    response.status(200).json({ success: true })
    try {
        const body = request.body || {}
        const { session } = await resolveSession(body)
        if (!session || session.status !== 'pending') return
        const dedupeKey = String(session._id)
        if (abandonedSentMap.has(dedupeKey) && Date.now() - abandonedSentMap.get(dedupeKey) < 24 * 60 * 60 * 1000) return

        const user = await UserModel.findById(session.userId).select('name email mobile').lean()
        const snapshot = session.deliveryAddressSnapshot || {}
        const phone = String(snapshot.mobile || user?.mobile || '').replace(/\D/g, '').slice(-10)
        const email = cleanEmail(user?.email)
        const name = cleanString(snapshot.name || user?.name, 100) || 'there'
        const itemNames = (session.items || []).filter(item => !item.isFreeGift).map(item => cleanString(item.product_details?.name, 120)).filter(Boolean).join(', ')
        const amount = money(Math.max(0, (session.grandTotalAmt || (Math.max(0, money(session.subTotalAmt) - money(session.bundleDiscount)) + money(session.deliveryCharge))) - money(session.walletDeduction)))
        const codBalance = money(session.codBalance || amount + COD_FEE)
        abandonedSentMap.set(dedupeKey, Date.now())

        if (/^[6-9]\d{9}$/.test(phone)) {
            const msgBody = `Hi ${name}, you left your cart at Akshara Collection without completing your order!${itemNames ? `\n\nItems: ${itemNames}` : ''}${amount ? `\nOrder total: ₹${amount}\nPay online in full, or ₹${codBalance} Cash on Delivery (including ₹${COD_FEE} COD fee)` : ''}\n\nComplete your order here 👉 https://saree-shops-iota.vercel.app/`
            sendFreeTextWhatsApp(phone, msgBody).catch(() => {})
        }
        if (isValidEmail(email)) {
            sendEmail({
                sendTo: email,
                subject: 'Your saree is waiting in your bag — Akshara Collection',
                html: premiumEmail({
                    title: 'Your Bag Is Waiting',
                    greeting: `Namaste ${name},`,
                    intro: "You started checkout but did not complete your order. Your saree is still waiting for you.",
                    items: (session.items || []).filter(item => !item.isFreeGift),
                    rows: [
                        ...(amount ? [['Order total', `₹${amount}`, true], ['Cash on Delivery', `₹${codBalance} (including ₹${COD_FEE} COD fee)`]] : []),
                        ['Payment', 'Pay online in full or Cash on Delivery'],
                        ['Return', 'Easy 7-day return'],
                    ],
                    note: 'Complete your order before your favourite saree sells out.',
                    ctaText: 'Complete Your Order',
                    ctaUrl: 'https://saree-shops-iota.vercel.app/',
                }),
            }).catch(() => {})
        }
    } catch {}
}
