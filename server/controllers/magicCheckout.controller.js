import UserModel from '../models/user.model.js'
import CheckoutSessionModel from '../models/checkoutSession.model.js'
import sendEmail from '../config/sendEmail.js'
import { sendFreeTextWhatsApp } from '../utils/whatsapp.js'
import Razorpay from '../config/razorpay.js'
import { deliveryChargeForPincode, PARTIAL_COD_ADVANCE_RUPEES, PARTIAL_COD_FEE_RUPEES, toPaise } from '../utils/checkoutPricing.js'
import { cleanEmail, cleanString, escapeHtml, isValidEmail, money } from '../utils/security.js'

// Short-lived compatibility cache. The persisted CheckoutSession is the
// authority; this is only populated after a session has been validated.
const popupAddressMap = new Map()
const abandonedSentMap = new Map()
const TTL = 30 * 60 * 1000
const PARTIAL_COD_ADVANCE = PARTIAL_COD_ADVANCE_RUPEES
const PARTIAL_COD_FEE = PARTIAL_COD_FEE_RUPEES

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
// prove it is one of our native Partial COD orders.
const isVerifiedNativeRazorpayOrder = (order) => Boolean(order)
    && order.currency === 'INR'
    && ['created', 'attempted'].includes(String(order.status || ''))
    && Number(order.amount) > toPaise(PARTIAL_COD_ADVANCE)
    && cleanString(order.notes?.payment_mode, 32) === 'PARTIAL_COD'
    && Number(order.notes?.advance_amount) === PARTIAL_COD_ADVANCE
    && Number(order.notes?.cod_fee) === PARTIAL_COD_FEE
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
        cod_fee: serviceable ? toPaise(PARTIAL_COD_FEE) : 0,
    }],
})

export async function shippingInfoController(request, response) {
    const addresses = rawPopupAddresses(request.body || {}).map(cleanPopupAddress)
    const unserviceable = () => response.status(200).json({
        addresses: addresses.map(addr => shippingResponseAddress(addr, { serviceable: false })),
    })
    try {
        const { session, razorpayOrder, resolvedOrderId, bindingMismatch } = await resolveSession(request.body || {})
        const isNativePartialCodSession = session?.paymentMode === 'PARTIAL_COD'
            && money(session.advanceAmount) === PARTIAL_COD_ADVANCE
            && money(session.codFee) === PARTIAL_COD_FEE
            && Number(session.amountPaise) > toPaise(PARTIAL_COD_ADVANCE)
            && !['completed', 'failed', 'expired'].includes(session.status)
            && !(session.expiresAt && new Date(session.expiresAt) <= new Date())
        // Fail closed unless either the persisted session or the fetched
        // Razorpay order proves this is our native Partial COD checkout.
        if (!isNativePartialCodSession && (session || bindingMismatch || !isVerifiedNativeRazorpayOrder(razorpayOrder))) return unserviceable()

        const merchandiseAmt = session
            ? Math.max(0, money(session.merchandiseAmt) || money(session.subTotalAmt) - money(session.bundleDiscount))
            : Math.max(0, money(Number(razorpayOrder.notes?.merchandise_total) || (Number(razorpayOrder.amount) || 0) / 100))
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
            addr._computedShippingRupees = money(shippingRupees)
            addr._serviceable = serviceable
            result.push(shippingResponseAddress(addr, { serviceable, shippingRupees: addr._computedShippingRupees }))
        }

        const selected = addresses.find(addr => addr.isSelected && addr._serviceable)
            || addresses.find(addr => addr._serviceable)
            || addresses[0]
        if (session && selected?._serviceable) {
            const selectedDeliveryCharge = money(selected._computedShippingRupees || 0)
            const grandTotalAmt = money(merchandiseAmt + selectedDeliveryCharge)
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
                    deliveryCharge: selectedDeliveryCharge,
                    deliveryKnown: true,
                    grandTotalAmt,
                    amountPaise: toPaise(grandTotalAmt),
                    codFee: PARTIAL_COD_FEE,
                    codBalance: money(Math.max(0, grandTotalAmt - PARTIAL_COD_ADVANCE) + PARTIAL_COD_FEE),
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

export async function getPromotionsController(request, response) {
    // Coupons are not accepted in Partial COD-only Magic checkout.
    return response.status(200).json({ promotions: [] })
}

export async function applyPromotionController(request, response) {
    return response.status(200).json({ failure_code: 'INVALID_PROMOTION' })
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
        const amount = money(session.grandTotalAmt || (Math.max(0, money(session.subTotalAmt) - money(session.bundleDiscount)) + money(session.deliveryCharge)))
        const codBalance = money(session.codBalance || Math.max(0, amount - PARTIAL_COD_ADVANCE) + PARTIAL_COD_FEE)
        abandonedSentMap.set(dedupeKey, Date.now())

        if (/^[6-9]\d{9}$/.test(phone)) {
            const msgBody = `Hi ${name}, you left your cart at Akshara Collection without completing your Partial COD advance!${itemNames ? `\n\nItems: ${itemNames}` : ''}${amount ? `\nOrder total: ₹${amount}\nPay now: ₹${PARTIAL_COD_ADVANCE} advance\nPay on delivery: ₹${codBalance}` : ''}\n\nComplete your order here 👉 https://saree-shops-iota.vercel.app/`
            sendFreeTextWhatsApp(phone, msgBody).catch(() => {})
        }
        if (isValidEmail(email)) {
            sendEmail({
                sendTo: email,
                subject: 'You left something behind! 🛍️',
                html: `<div style="font-family:sans-serif;max-width:520px;margin:auto;padding:24px">
                    <h2 style="color:#4f6b4e">Your cart is waiting!</h2>
                    <p>Hi ${escapeHtml(name)},</p>
                    <p>You started Partial COD checkout but didn't complete the ₹${PARTIAL_COD_ADVANCE} advance payment.</p>
                    ${itemNames ? `<p><strong>Items:</strong> ${escapeHtml(itemNames)}</p>` : ''}
                    ${amount ? `<p><strong>Order total:</strong> ₹${escapeHtml(amount)}<br><strong>Pay now:</strong> ₹${PARTIAL_COD_ADVANCE} advance<br><strong>Pay on delivery:</strong> ₹${escapeHtml(codBalance)}</p>` : ''}
                    <a href="https://saree-shops-iota.vercel.app/" style="display:inline-block;margin-top:16px;padding:12px 24px;background:#4f6b4e;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">Complete Your Order</a>
                    <p style="margin-top:24px;color:#9ca3af;font-size:12px">Akshara Collection</p>
                </div>`,
            }).catch(() => {})
        }
    } catch {}
}
