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
        const isNativePartialCodSession = session?.paymentMode === 'PARTIAL_COD'
            && money(session.advanceAmount) === PARTIAL_COD_ADVANCE
            && money(session.codFee) === PARTIAL_COD_FEE
            && Number(session.amountPaise) > toPaise(PARTIAL_COD_ADVANCE)
        if (!session || !isNativePartialCodSession || session.status === 'completed' || session.status === 'failed' || new Date(session.expiresAt) <= new Date()) {
            return response.status(200).json({
                addresses: rawAddresses.map(addr => ({ id: cleanString(addr?.id, 128), serviceable: false, cod: false, cod_fee: 0, shipping_fee: 0, pickup_available: false })),
            })
        }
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
                // Native Magic Partial COD: COD must be serviceable so
                // Razorpay can offer Partial COD. line_items_total is the
                // merchandise total; shipping_fee adds delivery once to
                // reach the full order value. cod_fee is excluded from
                // Razorpay's order amount and added to amount_due for the
                // collectible on delivery.
                cod: serviceable,
                cod_fee: serviceable ? toPaise(PARTIAL_COD_FEE) : 0,
                shipping_fee: serviceable ? toPaise(shippingRupees) : 0,
                pickup_available: false,
            })
        }
        const selected = addresses.find(addr => addr.isSelected) || addresses[0]
        const selectedDeliveryCharge = money(selected?._computedShippingRupees || 0)
        const grandTotalAmt = money(Math.max(0, money(session.subTotalAmt) - money(session.bundleDiscount)) + selectedDeliveryCharge)
        await CheckoutSessionModel.updateOne(
            { _id: session._id },
            {
                popupAddresses: addresses,
                ...(selected && {
                    deliveryCharge: selectedDeliveryCharge,
                    grandTotalAmt,
                    amountPaise: toPaise(grandTotalAmt),
                    codFee: PARTIAL_COD_FEE,
                    codBalance: money(Math.max(0, grandTotalAmt - PARTIAL_COD_ADVANCE) + PARTIAL_COD_FEE),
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
