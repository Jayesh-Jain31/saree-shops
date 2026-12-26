import Razorpay from '../config/razorpay.js'
import { getPopupAddresses } from './magicCheckout.controller.js'
import CartProductModel from '../models/cartproduct.model.js'
import OrderModel from '../models/order.model.js'
import UserModel from '../models/user.model.js'
import ProductModel from '../models/product.model.js'
import AddressModel from '../models/address.model.js'
import CheckoutSessionModel from '../models/checkoutSession.model.js'
import mongoose from 'mongoose'
import crypto from 'crypto'
import sendEmail from '../config/sendEmail.js'
import orderConfirmationTemplate from '../utils/orderConfirmationTemplate.js'
import FraudFlagModel from '../models/fraudFlag.model.js'
import { assessOrderRisk } from '../utils/fraudDetection.js'
import { creditWalletInternal, debitWalletInternal } from './wallet.controller.js'
import { createNotification } from '../utils/notificationHelper.js'
import {
    sendOrderConfirmationWhatsApp,
    sendCODVerificationWhatsApp,
    sendOrderStatusWhatsApp,
    sendAdminNewOrderAlert,
    sendAdminLowStockAlert,
} from '../utils/whatsapp.js'
import SettingModel from '../models/settings.model.js'
import { getPendingPointsCount, redeemPointsInternal, restorePointsInternal } from './loyalty.controller.js'
import {
    CheckoutError, buildPricedItems, claimCoupon,
    deliveryChargeForPincode, fromPaise, parseRequestedItems,
    releaseCoupon, releaseStock, reserveStock, toPaise,
} from '../utils/checkoutPricing.js'
import { cleanString, escapeHtml, isObjectId, money, safeEqual } from '../utils/security.js'
import { sendAdminAlert } from '../utils/adminAlerts.js'

export const PARTIAL_COD_ADVANCE = 199
const PARTIAL_COD_ADVANCE_PAISE = PARTIAL_COD_ADVANCE * 100

const fail = (response, error, fallback = 'Unable to place order. Please try again.') => {
    if (error instanceof CheckoutError) return response.status(error.status).json({ message: error.message, error: true, success: false })
    return response.status(500).json({ message: fallback, error: true, success: false })
}

async function lowStockAlert(items) {
    try {
        const ids = items.map(item => item.productId)
        const products = await ProductModel.find({ _id: { $in: ids } }).select('name stock').lean()
        const setting = await SettingModel.findOne({ key: 'low_stock_threshold' }).lean()
        const threshold = Math.max(0, parseInt(setting?.value) || 5)
        const lowStock = products.filter(product => product.stock !== null && product.stock >= 0 && product.stock <= threshold)
        if (lowStock.length) {
            const adminSetting = await SettingModel.findOne({ key: 'admin_whatsapp_number' }).lean()
            if (adminSetting?.value) sendAdminLowStockAlert(adminSetting.value, lowStock).catch(() => {})
        }
        // Telegram/email/bell only when this order pushed stock down to 2 or
        // fewer (stock before this order = current stock + quantity ordered),
        // so repeat orders of an already-low product do not spam alerts.
        const quantityByProduct = new Map()
        for (const item of items) {
            const key = String(item.productId)
            quantityByProduct.set(key, (quantityByProduct.get(key) || 0) + (Number(item.quantity) || 0))
        }
        const crossed = products.filter(product =>
            product.stock !== null && product.stock >= 0 && product.stock <= 2
            && product.stock + (quantityByProduct.get(String(product._id)) || 0) > 2)
        if (crossed.length) {
            sendAdminAlert({
                title: 'Low stock alert',
                message: crossed.map(product => `${product.name}: ${product.stock} left`).join('\n'),
                link: '/dashboard/admin-orders', type: 'warning',
            }).catch(() => {})
        }
    } catch {}
}

// Money semantics for an order, shared by admin badges and customer messages.
// totalAmt is the grand total; prepaidAmount was collected online,
// codAmount is still to collect on delivery (full total for plain COD,
// the balance for Partial COD), walletDeduction was collected from wallet.
export function orderPaymentSummary(order) {
    const ps = String(order?.payment_status || '').toUpperCase()
    const isPartialCod = ps.includes('PARTIAL')
    const isCod = !isPartialCod && (ps === 'COD' || ps.includes('CASH'))
    const grandTotal = money(order?.totalAmt || 0)
    const prepaidAmount = money(order?.prepaidAmount || 0)
    const walletDeduction = money(order?.walletDeduction || 0)
    let codAmount = money(order?.codAmount || 0)
    if (!codAmount && isCod) codAmount = grandTotal
    if (!codAmount && isPartialCod) codAmount = money(Math.max(0, grandTotal - prepaidAmount))
    const delivered = order?.orderStatus === 'Delivered'
    const cancelled = order?.orderStatus === 'Cancelled'
    const amountDue = (delivered || cancelled) ? 0 : codAmount
    // Collected towards totalAmt (which is already net of wallet/loyalty
    // deductions, so walletDeduction is reported separately, not added here).
    const amountCollected = money(prepaidAmount
        + (delivered ? codAmount : 0)
        + (!isCod && !isPartialCod && !prepaidAmount && ps && ps !== 'WALLET' ? grandTotal : 0))
    return {
        paymentStatus: order?.payment_status || '',
        isCod, isPartialCod,
        grandTotal, prepaidAmount, codAmount, walletDeduction,
        codFee: money(order?.codFee || 0),
        amountDue, amountCollected,
        refundedAmount: money(order?.refundedAmount || 0),
    }
}

// Amount to quote in the order-status WhatsApp template: what the customer
// still has to pay on delivery for COD/Partial COD, the amount collected
// once delivered, and the grand total for fully prepaid orders.
export function orderStatusWhatsAppAmount(order) {
    const summary = orderPaymentSummary(order)
    if (order?.orderStatus === 'Delivered') return summary.amountCollected || summary.grandTotal
    if (summary.isCod || summary.isPartialCod) return summary.amountDue
    return summary.grandTotal
}

// Referral money is only credited after the referred customer's first
// delivered order, so fake/cancelled COD orders cannot farm the reward.
export async function creditReferralRewardForDeliveredOrder(order) {
    try {
        const userId = order?.userId?._id || order?.userId
        if (!userId) return
        const deliveredCount = await OrderModel.countDocuments({ userId, orderStatus: 'Delivered' })
        if (deliveredCount !== 1) return
        const claimed = await UserModel.findOneAndUpdate(
            { _id: userId, referredBy: { $ne: null }, referralRewardGiven: { $ne: true } },
            { referralRewardGiven: true },
            { new: true }
        ).select('referredBy').lean()
        if (!claimed?.referredBy) return
        try {
            await creditWalletInternal(claimed.referredBy, 100, 'Referral reward — friend received first order', `REFERRAL-${order.orderId}`)
        } catch (error) {
            await UserModel.updateOne({ _id: userId }, { referralRewardGiven: false }).catch(() => {})
            throw error
        }
    } catch {}
}

const snapshotFromAddressDoc = (addr) => addr ? {
    name: cleanString(addr.name, 100),
    mobile: String(addr.mobile || '').replace(/\D/g, '').slice(-10),
    address_line: cleanString(addr.address_line, 500),
    city: cleanString(addr.city, 100),
    state: cleanString(addr.state, 100),
    pincode: cleanString(addr.pincode, 10),
    country: cleanString(addr.country, 60) || 'India',
    landmark: cleanString(addr.landmark, 200),
} : {}

const snapshotFromPopup = (pa) => pa ? {
    name: cleanString(pa.name, 100),
    mobile: String(pa.contact || '').replace(/\D/g, '').slice(-10),
    address_line: [pa.line1, pa.line2].map(value => cleanString(value, 300)).filter(Boolean).join(', '),
    city: cleanString(pa.city, 100),
    state: cleanString(pa.state, 100),
    pincode: cleanString(pa.zipcode, 10),
    country: ['IN', 'in'].includes(pa.country) ? 'India' : cleanString(pa.country, 60) || 'India',
    landmark: cleanString(pa.line2, 200),
} : {}

function validateSnapshot(snapshot) {
    if (!snapshot?.name || !snapshot?.address_line || !snapshot?.city || !snapshot?.state || !/^[1-9]\d{5}$/.test(snapshot.pincode || '')) {
        throw new CheckoutError('Please provide a complete delivery address with a valid PIN code')
    }
    if (snapshot.mobile && !/^[6-9]\d{9}$/.test(snapshot.mobile)) throw new CheckoutError('Please provide a valid 10-digit mobile number')
    return snapshot
}

async function resolveAddress({ userId, addressId, session, razorpayOrder, popupAddresses }) {
    const candidates = []
    const popup = popupAddresses?.find(address => address.isSelected) || popupAddresses?.[0]
    if (popup) candidates.push(snapshotFromPopup(popup))
    const customer = razorpayOrder?.customer_details || {}
    const shipping = customer.shipping_address || customer.billing_address
    if (shipping) candidates.push(snapshotFromPopup({ ...shipping, name: shipping.name || customer.name, contact: shipping.contact || customer.contact }))
    if (session?.deliveryAddressSnapshot?.address_line) candidates.push(session.deliveryAddressSnapshot)
    const savedId = addressId || session?.addressId
    if (savedId && isObjectId(String(savedId))) {
        const addr = await AddressModel.findOne({ _id: savedId, userId }).lean()
        if (addr) candidates.push(snapshotFromAddressDoc(addr))
    }
    for (const candidate of candidates) {
        try { return validateSnapshot(candidate) } catch {}
    }
    throw new CheckoutError('Please provide a complete delivery address with a valid PIN code')
}

function assertPartialCodOnlyInputs(body = {}, session = null) {
    // Wallet deduction is intentionally ignored rather than rejected when
    // the pre-27-Dec frontend sends it automatically. It is never applied.
    // Explicit wallet-only, loyalty and coupon paths are closed.
    if (body.walletOnly === true || body.paymentMethod === 'WALLET') {
        throw new CheckoutError(`Wallet-only checkout is not available. Please pay the ₹${PARTIAL_COD_ADVANCE} Partial COD advance online; the balance is payable on delivery.`, 409)
    }
    if (cleanString(body.couponCode, 64) || Number(body.loyaltyPointsUsed || 0) > 0) {
        throw new CheckoutError('Coupons and loyalty points are not available with Partial COD checkout.', 409)
    }
    if (session && (session.couponCode || money(session.couponDiscount) > 0 || money(session.walletDeduction) > 0 || Number(session.loyaltyPointsUsed || 0) > 0 || money(session.loyaltyDiscount) > 0)) {
        throw new CheckoutError('This checkout session is no longer valid. Please open checkout again.', 409)
    }
}

async function buildQuote({ userId, body, addressSnapshot = null, session = null }) {
    assertPartialCodOnlyInputs(body, session)
    const priced = session
        ? {
            items: session.items,
            subTotalAmt: money(session.subTotalAmt),
            bundleDiscount: money(session.bundleDiscount),
            bundleOffers: Array.isArray(session.bundleOffers) ? session.bundleOffers : [],
            freeGift: null,
        }
        : await buildPricedItems(parseRequestedItems(body))
    const netSubTotalAmt = money(Math.max(0, priced.subTotalAmt - priced.bundleDiscount))
    const deliveryCharge = addressSnapshot
        ? await deliveryChargeForPincode(addressSnapshot.pincode, netSubTotalAmt)
        : money(session?.deliveryCharge || 0)
    const totalAmt = money(netSubTotalAmt + deliveryCharge)
    return {
        items: priced.items,
        subTotalAmt: priced.subTotalAmt,
        bundleDiscount: priced.bundleDiscount,
        bundleOffers: priced.bundleOffers,
        deliveryCharge,
        couponCode: '',
        couponDiscount: 0,
        couponBasisAmt: 0,
        couponQuote: null,
        walletDeduction: 0,
        loyaltyPointsUsed: 0,
        loyaltyDiscount: 0,
        totalAmt,
        freeGift: priced.freeGift,
    }
}

async function finalizeOrder({ userId, quote, addressSnapshot, paymentId, paymentStatus, prepaidAmount = 0, codAmount = 0, codFee = 0, codPaymentId = '', razorpayOrderId = '', checkoutSessionId = null, fraud = { riskScore: 0, riskLevel: 'low', reasons: [] } }) {
    const orderId = `ORD-${new mongoose.Types.ObjectId()}`
    let stockReserved = false
    let couponClaimed = false
    let walletDebited = false
    let loyaltyRedeemed = false
    try {
        await reserveStock(quote.items)
        stockReserved = true
        if (quote.couponCode) { await claimCoupon(quote.couponQuote); couponClaimed = true }
        if (quote.walletDeduction > 0) {
            await debitWalletInternal(userId, quote.walletDeduction, `Payment for order ${orderId}`, orderId)
            walletDebited = true
        }
        if (quote.loyaltyPointsUsed > 0) {
            const discount = await redeemPointsInternal(userId, quote.loyaltyPointsUsed, orderId)
            loyaltyRedeemed = true
            if (Math.abs(discount - quote.loyaltyDiscount) > 0.01) throw new CheckoutError('Loyalty discount changed. Please review your bag and try again.', 409)
        }
        const pendingLoyaltyPoints = await getPendingPointsCount(Math.max(0, quote.subTotalAmt - quote.bundleDiscount)).catch(() => 0)
        const order = await OrderModel.create({
            userId,
            orderId,
            items: quote.items,
            paymentId: paymentId || '',
            payment_status: paymentStatus,
            delivery_address: null,
            delivery_address_snapshot: addressSnapshot,
            subTotalAmt: quote.subTotalAmt,
            bundleDiscount: quote.bundleDiscount,
            bundleOffers: quote.bundleOffers,
            deliveryCharge: quote.deliveryCharge,
            totalAmt: quote.totalAmt,
            discountAmt: money(quote.couponDiscount + quote.bundleDiscount),
            couponCode: quote.couponCode,
            couponDiscount: quote.couponDiscount,
            walletDeduction: quote.walletDeduction,
            loyaltyPointsUsed: quote.loyaltyPointsUsed,
            loyaltyDiscount: quote.loyaltyDiscount,
            prepaidAmount: money(prepaidAmount),
            codAmount: money(codAmount),
            partialCodPercent: paymentStatus === 'PARTIAL COD' && quote.totalAmt > 0 ? Math.round((prepaidAmount / quote.totalAmt) * 100) : 0,
            razorpayOrderId,
            codPaymentId,
            codFee: money(codFee),
            checkoutSessionId,
            orderStatus: 'Confirmed',
            loyaltyPointsPending: pendingLoyaltyPoints,
            loyaltyPointsProcessed: false,
        })

        if (!paymentStatus.includes('WALLET') && fraud.riskScore >= 30) {
            FraudFlagModel.create({
                type: 'order', orderId: order._id, userId,
                riskScore: fraud.riskScore, riskLevel: fraud.riskLevel, reasons: fraud.reasons,
                snapshot: { orderId: order.orderId, totalAmt: order.totalAmt, paymentMethod: paymentStatus },
            }).catch(() => {})
        }

        // Clear only the cart lines that were ordered.
        await Promise.all(quote.items.filter(item => !item.isFreeGift).map(item => CartProductModel.deleteMany({
            userId,
            productId: item.productId,
            ...(item.variant?.name ? { 'variant.name': item.variant.name } : {}),
        }))).catch(() => {})
        const remainingCart = await CartProductModel.find({ userId }).select('_id').lean().catch(() => [])
        await UserModel.updateOne({ _id: userId }, { shopping_cart: remainingCart.map(item => item._id) }).catch(() => {})
        lowStockAlert(order.items).catch(() => {})
        return order
    } catch (error) {
        if (loyaltyRedeemed) await restorePointsInternal(userId, quote.loyaltyPointsUsed, orderId).catch(() => {})
        if (walletDebited) await creditWalletInternal(userId, quote.walletDeduction, `Refund for failed order ${orderId}`, orderId).catch(() => {})
        if (couponClaimed) await releaseCoupon(quote.couponCode)
        if (stockReserved) await releaseStock(quote.items)
        throw error
    }
}

async function notifyOrder(order, userId, { codVerification = false } = {}) {
    createNotification(userId, order.payment_status === 'PARTIAL COD' ? `Your Partial COD order ${order.orderId} is confirmed. ₹${money(order.prepaidAmount)} paid online; ₹${money(order.codAmount)} is payable on delivery.` : `Your order ${order.orderId} has been placed successfully! 🛍️`, 'success', '/dashboard/myorders').catch(() => {})
    try {
        const user = await UserModel.findById(userId).select('name email mobile').lean()
        const snapshot = order.delivery_address_snapshot || {}
        const mobile = snapshot.mobile || user?.mobile
        if (user?.email) {
            sendEmail({
                sendTo: user.email,
                subject: `Order Confirmed - ${order.orderId}`,
                html: orderConfirmationTemplate({ orderId: order.orderId, items: order.items, totalAmt: order.totalAmt, payment_status: order.payment_status, prepaidAmount: order.prepaidAmount, codAmount: order.codAmount, deliveryCharge: order.deliveryCharge }),
            }).catch(() => {})
        }
        if (mobile) {
            sendOrderConfirmationWhatsApp({
                mobile, name: snapshot.name || user?.name, orderId: order.orderId,
                totalAmt: order.totalAmt, paymentMethod: order.payment_status, prepaidAmount: order.prepaidAmount, codAmount: order.codAmount, items: order.items,
            }).catch(() => {})
            if (codVerification) sendCODVerificationWhatsApp({ mobile, name: snapshot.name || user?.name, orderId: order.orderId, totalAmt: order.payment_status === 'PARTIAL COD' ? order.codAmount : order.totalAmt }).catch(() => {})
        }
        const setting = await SettingModel.findOne({ key: 'admin_whatsapp_number' }).lean()
        if (setting?.value) {
            sendAdminNewOrderAlert(setting.value, {
                orderId: order.orderId,
                customerName: snapshot.name || user?.name,
                customerMobile: mobile,
                totalAmt: order.totalAmt,
                paymentMethod: order.payment_status,
                itemCount: order.items?.length,
                prepaidAmount: order.prepaidAmount,
                codAmount: order.codAmount,
            }).catch(() => {})
        }
        // Telegram + email + admin bell. Fire-and-forget: alert delivery
        // must never fail or delay the customer's order response.
        const summary = orderPaymentSummary(order)
        sendAdminAlert({
            title: `New order ${order.orderId}`,
            message: [
                `Customer: ${snapshot.name || user?.name || 'Unknown'}${mobile ? ` (${mobile})` : ''}`,
                `Items: ${order.items?.length || 1}`,
                `Total: ₹${summary.grandTotal}`,
                `Payment: ${order.payment_status || '—'}`,
                summary.prepaidAmount ? `Paid online: ₹${summary.prepaidAmount}` : '',
                summary.amountDue ? `To collect on delivery: ₹${summary.amountDue}` : '',
            ].filter(Boolean).join('\n'),
            link: '/dashboard/admin-orders', type: 'success',
        }).catch(() => {})
    } catch {}
}

async function claimSession(session, userId) {
    if (!session) return null
    if (String(session.userId) !== String(userId)) throw new CheckoutError('Checkout session does not belong to this account', 403)
    if (session.status === 'completed' && session.orderId) {
        const existing = await OrderModel.findOne({ _id: session.orderId, userId })
        if (existing) return { existing }
    }
    const claimed = await CheckoutSessionModel.findOneAndUpdate(
        { _id: session._id, userId, status: 'pending', expiresAt: { $gt: new Date() } },
        { status: 'processing' },
        { new: true }
    ).lean()
    if (!claimed) throw new CheckoutError('This checkout is already being processed or has expired. Please refresh your orders.', 409)
    return { session: claimed }
}

async function releaseSessionClaim(sessionId) {
    if (sessionId) await CheckoutSessionModel.updateOne({ _id: sessionId, status: 'processing' }, { status: 'pending' }).catch(() => {})
}

export async function CashOnDeliveryOrderController(request, response) {
    // Full COD and wallet-only orders are closed. Every new order must pay
    // the fixed Partial COD advance through Razorpay first.
    return response.status(409).json({
        message: `Full Cash on Delivery is not available. Please pay ₹${PARTIAL_COD_ADVANCE} advance online; the remaining balance is payable on delivery.`,
        error: true,
        success: false,
    })
}

export const pricewithDiscount = (price, dis = 0) => {
    const base = Number(price) || 0
    const pct = Math.min(99, Math.max(0, Number(dis) || 0))
    return Math.max(0, base - Math.ceil((base * pct) / 100))
}

export async function razorpayOrderController(request, response) {
    let session = null
    try {
        const userId = request.userId
        const body = request.body || {}
        assertPartialCodOnlyInputs(body)
        const userCheck = await UserModel.findById(userId).select('codRestricted isFraudBlocked').lean()
        if (userCheck?.isFraudBlocked || userCheck?.codRestricted) {
            throw new CheckoutError('Partial COD is not available for this account. Please contact support.', 403)
        }
        let addressSnapshot = null
        if (body.addressId && isObjectId(String(body.addressId))) {
            const addr = await AddressModel.findOne({ _id: body.addressId, userId }).lean()
            if (addr) {
                try { addressSnapshot = validateSnapshot(snapshotFromAddressDoc(addr)) } catch {}
            }
        }
        // Quote without delivery first. Magic Checkout's shipping callback
        // stores the real delivery charge in this session and adds it to the
        // COD balance; Razorpay itself collects only the ₹199 advance.
        const quote = await buildQuote({ userId, body, addressSnapshot: null })
        const deliveryCharge = addressSnapshot ? await deliveryChargeForPincode(addressSnapshot.pincode, Math.max(0, quote.subTotalAmt - quote.bundleDiscount)) : 0
        const grandTotalAmt = money(quote.totalAmt + deliveryCharge)
        if (grandTotalAmt <= PARTIAL_COD_ADVANCE) {
            throw new CheckoutError(`Partial COD needs an order total above ₹${PARTIAL_COD_ADVANCE}. Please add another saree or contact support.`, 409)
        }
        const codBalance = money(grandTotalAmt - PARTIAL_COD_ADVANCE)

        session = await CheckoutSessionModel.create({
            userId,
            receipt: String(new mongoose.Types.ObjectId()),
            items: quote.items,
            subTotalAmt: quote.subTotalAmt,
            bundleDiscount: quote.bundleDiscount,
            bundleOffers: quote.bundleOffers,
            deliveryCharge,
            couponCode: '',
            couponDiscount: 0,
            couponBasisAmt: 0,
            walletDeduction: 0,
            loyaltyPointsUsed: 0,
            loyaltyDiscount: 0,
            amountPaise: PARTIAL_COD_ADVANCE_PAISE,
            paymentMode: 'PARTIAL_COD',
            advanceAmount: PARTIAL_COD_ADVANCE,
            grandTotalAmt,
            codBalance,
            codFee: 0,
            addressId: addressSnapshot && isObjectId(String(body.addressId)) ? body.addressId : null,
            deliveryAddressSnapshot: addressSnapshot || {},
        })

        const lineItems = quote.items.map(item => {
            const lineOfferPaise = Math.max(0, toPaise(item.offerPrice * item.quantity) - toPaise(item.bundleDiscountAllocated || 0))
            return {
            sku: item.isFreeGift ? 'GIFT' : String(item.productId),
            variant_id: item.isFreeGift ? 'GIFT' : item.variant?.name ? `${String(item.productId)}_${item.variant.name}` : String(item.productId),
            price: toPaise(item.price),
            offer_price: Math.round(lineOfferPaise / Math.max(1, item.quantity)),
            quantity: item.quantity,
            name: item.variant?.name ? `${item.product_details.name} (${item.variant.name})` : item.product_details.name,
            ...((item.variant?.image || item.product_details.image?.[0]) && {
                image_url: String(item.variant?.image || item.product_details.image[0]).replace(/^http:\/\//i, 'https://'),
            }),
            }
        })
        const lineItemsTotal = lineItems.reduce((sum, item) => sum + item.offer_price * item.quantity, 0)
        const razorpayOrder = await Razorpay.orders.create({
            amount: PARTIAL_COD_ADVANCE_PAISE,
            currency: 'INR',
            receipt: session.receipt,
            notes: {
                session_id: String(session._id),
                user_id: String(userId),
                payment_mode: 'PARTIAL_COD',
                advance_amount: String(PARTIAL_COD_ADVANCE),
                grand_total_before_popup_delivery: String(grandTotalAmt),
                cod_balance_before_popup_delivery: String(codBalance),
            },
            line_items_total: lineItemsTotal,
            line_items: lineItems,
        })
        await CheckoutSessionModel.updateOne({ _id: session._id }, { razorpayOrderId: razorpayOrder.id })
        return response.status(200).json({
            message: 'Partial COD advance order created', error: false, success: true,
            data: razorpayOrder,
            partialCod: {
                advanceAmount: PARTIAL_COD_ADVANCE,
                grandTotalAmt,
                codBalance,
                deliveryCharge,
                disclosure: `Pay ₹${PARTIAL_COD_ADVANCE} now. Pay ₹${codBalance} on delivery. Order total ₹${grandTotalAmt}.`,
            },
            freeGift: quote.freeGift,
        })
    } catch (error) {
        if (session) await CheckoutSessionModel.updateOne({ _id: session._id }, { status: 'failed' }).catch(() => {})
        return fail(response, error, 'Unable to create Partial COD advance order. Please try again.')
    }
}

// Payment-verification failures alert admins at most once per 10 minutes,
// so a burst of failed/attacked attempts cannot flood Telegram/email.
let lastPaymentFailureAlertAt = 0
function alertPaymentFailure(error, body) {
    try {
        if (!(error instanceof CheckoutError)) return
        if (!/payment|signature/i.test(error.message)) return
        const now = Date.now()
        if (now - lastPaymentFailureAlertAt < 10 * 60 * 1000) return
        lastPaymentFailureAlertAt = now
        sendAdminAlert({
            title: 'Payment verification failed',
            message: [
                error.message,
                cleanString(body?.razorpay_order_id, 128) ? `Razorpay order: ${cleanString(body.razorpay_order_id, 128)}` : '',
                cleanString(body?.razorpay_payment_id, 128) ? `Razorpay payment: ${cleanString(body.razorpay_payment_id, 128)}` : '',
            ].filter(Boolean).join('\n'),
            link: '/dashboard/admin-orders', type: 'error',
        }).catch(() => {})
    } catch {}
}

function verifyRazorpaySignature(orderId, paymentId, signature) {
    const secret = process.env.RAZORPAY_KEY_SECRET
    if (!secret || !signature) return false
    const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex')
    return safeEqual(expected, signature)
}

async function refundCapturedAdvance({ session, payment, reason }) {
    const alreadyRefundedPaise = Number(payment?.amount_refunded || 0)
    const refundablePaise = Math.max(0, Number(payment?.amount || PARTIAL_COD_ADVANCE_PAISE) - alreadyRefundedPaise)
    if (refundablePaise <= 0) {
        if (session?._id) await CheckoutSessionModel.updateOne({ _id: session._id }, { status: 'failed', refundStatus: 'already_refunded' }).catch(() => {})
        return { refunded: true, refundId: session?.refundId || '' }
    }
    const refund = await Razorpay.payments.refund(payment.id, {
        amount: refundablePaise,
        speed: 'normal',
        notes: {
            reason: String(reason || 'Partial COD order could not be completed').slice(0, 200),
            session_id: String(session?._id || ''),
            payment_mode: 'PARTIAL_COD',
        },
    })
    if (session?._id) {
        await CheckoutSessionModel.updateOne(
            { _id: session._id },
            { status: 'failed', refundId: refund?.id || '', refundStatus: refund?.status || 'initiated' }
        ).catch(() => {})
    }
    return { refunded: true, refundId: refund?.id || '' }
}

export async function razorpayVerifyController(request, response) {
    let claimedSession = null
    let capturedPayment = null
    let orderCreated = false
    try {
        const userId = request.userId
        const body = request.body || {}
        assertPartialCodOnlyInputs(body)
        const razorpayOrderId = cleanString(body.razorpay_order_id, 128)
        const razorpayPaymentId = cleanString(body.razorpay_payment_id, 128)
        const signature = cleanString(body.razorpay_signature, 256)
        if (!/^order_[A-Za-z0-9]+$/.test(razorpayOrderId) || !/^pay_[A-Za-z0-9]+$/.test(razorpayPaymentId)) {
            throw new CheckoutError('Invalid payment details')
        }
        if (!signature || !verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, signature)) {
            throw new CheckoutError('Payment verification failed. Invalid signature.')
        }

        const existingOrder = await OrderModel.findOne({ paymentId: razorpayPaymentId })
        if (existingOrder) {
            if (String(existingOrder.userId) !== String(userId)) throw new CheckoutError('Payment has already been used', 409)
            return response.json({ message: 'Partial COD order confirmed', error: false, success: true, data: existingOrder })
        }

        const [payment, razorpayOrder, paymentsResult] = await Promise.all([
            Razorpay.payments.fetch(razorpayPaymentId),
            Razorpay.orders.fetch(razorpayOrderId),
            Razorpay.orders.fetchPayments(razorpayOrderId).catch(() => ({ items: [] })),
        ])
        const payments = paymentsResult?.items || paymentsResult?.data || []
        if (!payment || payment.order_id !== razorpayOrderId || payment.currency !== 'INR') throw new CheckoutError('Payment verification failed')
        if (payment.method === 'cod') throw new CheckoutError('Full Cash on Delivery is not available. Please pay the Partial COD advance online.', 409)
        if (payment.status !== 'captured') throw new CheckoutError('Partial COD advance has not been captured', 409)
        capturedPayment = payment
        if (Number(payment.amount) !== PARTIAL_COD_ADVANCE_PAISE) {
            throw new CheckoutError(`Partial COD advance must be exactly ₹${PARTIAL_COD_ADVANCE}. Please contact support if money was deducted.`, 409)
        }
        if (!razorpayOrder || razorpayOrder.id !== razorpayOrderId || razorpayOrder.currency !== 'INR') throw new CheckoutError('Payment verification failed')
        if (Number(razorpayOrder.amount) !== PARTIAL_COD_ADVANCE_PAISE
            || Number(razorpayOrder.amount_paid) !== PARTIAL_COD_ADVANCE_PAISE
            || Number(razorpayOrder.amount_due) !== 0
            || razorpayOrder.status !== 'paid') {
            throw new CheckoutError('Partial COD advance payment does not match this checkout. Please contact support.', 409)
        }
        if (payments.some(candidate => candidate.method === 'cod' && candidate.order_id === razorpayOrderId)) {
            throw new CheckoutError('Full Cash on Delivery is not available for this checkout.', 409)
        }

        const session = await CheckoutSessionModel.findOne({ razorpayOrderId }).lean()
        if (!session) throw new CheckoutError('Checkout session expired. Please contact support if the advance was deducted.', 409)
        if (session.paymentMode !== 'PARTIAL_COD'
            || money(session.advanceAmount) !== PARTIAL_COD_ADVANCE
            || Number(session.amountPaise) !== PARTIAL_COD_ADVANCE_PAISE) {
            throw new CheckoutError('This checkout session is not a valid Partial COD session.', 409)
        }
        if (razorpayOrder.notes?.session_id && String(razorpayOrder.notes.session_id) !== String(session._id)) {
            throw new CheckoutError('Checkout session does not belong to this payment', 403)
        }
        if (razorpayOrder.notes?.user_id && String(razorpayOrder.notes.user_id) !== String(userId)) {
            throw new CheckoutError('Checkout session does not belong to this account', 403)
        }
        const claim = await claimSession(session, userId)
        if (claim.existing) return response.json({ message: 'Partial COD order confirmed', error: false, success: true, data: claim.existing })
        claimedSession = claim.session

        const popupAddresses = getPopupAddresses(razorpayOrderId)
        const addressSnapshot = await resolveAddress({ userId, addressId: body.addressId, session: claimedSession, razorpayOrder, popupAddresses })
        const quote = await buildQuote({ userId, body, addressSnapshot, session: claimedSession })
        const grandTotalAmt = money(quote.totalAmt)
        const codBalance = money(grandTotalAmt - PARTIAL_COD_ADVANCE)
        if (codBalance <= 0) throw new CheckoutError('Partial COD balance is invalid for this order. Please contact support.', 409)

        const userCheck = await UserModel.findById(userId).select('codRestricted isFraudBlocked').lean()
        if (userCheck?.isFraudBlocked || userCheck?.codRestricted) {
            throw new CheckoutError('Partial COD is not available for this account. The advance will be refunded.', 403)
        }
        const fraud = await assessOrderRisk({ userId, totalAmt: grandTotalAmt, items: quote.items }).catch(() => ({ riskScore: 0, riskLevel: 'low', reasons: [] }))
        if (fraud.shouldBlock) {
            throw new CheckoutError('This order cannot be placed. The advance will be refunded; please contact support.', 403)
        }

        const order = await finalizeOrder({
            userId, quote, addressSnapshot,
            paymentId: razorpayPaymentId,
            paymentStatus: 'PARTIAL COD',
            prepaidAmount: PARTIAL_COD_ADVANCE,
            codAmount: codBalance,
            codFee: 0,
            codPaymentId: '',
            razorpayOrderId,
            checkoutSessionId: claimedSession._id,
            fraud,
        })
        orderCreated = true
        await CheckoutSessionModel.updateOne(
            { _id: claimedSession._id },
            {
                status: 'completed', orderId: order._id, paymentId: razorpayPaymentId,
                deliveryCharge: quote.deliveryCharge, grandTotalAmt, codBalance,
                couponCode: '', couponDiscount: 0, walletDeduction: 0,
                loyaltyPointsUsed: 0, loyaltyDiscount: 0,
                deliveryAddressSnapshot: addressSnapshot, codFee: 0,
            }
        ).catch(() => {})
        notifyOrder(order, userId, { codVerification: true }).catch(() => {})
        return response.json({
            message: `Partial COD order confirmed. ₹${PARTIAL_COD_ADVANCE} paid online; ₹${codBalance} payable on delivery.`,
            error: false, success: true, data: order,
        })
    } catch (error) {
        if (capturedPayment && !orderCreated) {
            const concurrentOrder = await OrderModel.findOne({ paymentId: capturedPayment.id }).catch(() => null)
            if (concurrentOrder && String(concurrentOrder.userId) === String(request.userId)) {
                return response.json({ message: 'Partial COD order confirmed', error: false, success: true, data: concurrentOrder })
            }
        }
        // The advance is already captured. If order finalization fails for
        // any reason after capture, refund it instead of stranding the
        // customer, unless an order was actually created.
        if (capturedPayment && !orderCreated) {
            try {
                const refund = await refundCapturedAdvance({
                    session: claimedSession,
                    payment: capturedPayment,
                    reason: error instanceof CheckoutError ? error.message : 'Partial COD order could not be completed',
                })
                sendAdminAlert({
                    title: 'Partial COD advance auto-refunded',
                    message: `A captured Partial COD advance was refunded because the order could not be completed. Refund: ${refund.refundId || 'already refunded'}`,
                    link: '/dashboard/admin-orders', type: 'warning',
                }).catch(() => {})
                if (error instanceof CheckoutError && !/refund/i.test(error.message)) {
                    error = new CheckoutError(`${error.message} Your advance refund has been initiated.`, error.status)
                }
            } catch {
                if (claimedSession) {
                    await CheckoutSessionModel.updateOne({ _id: claimedSession._id }, { status: 'failed', refundStatus: 'pending_manual_review' }).catch(() => {})
                }
                sendAdminAlert({
                    title: 'Partial COD advance refund needs manual review',
                    message: 'A captured Partial COD advance could not be auto-refunded after order failure. Please refund it manually in Razorpay.',
                    link: '/dashboard/admin-orders', type: 'error',
                }).catch(() => {})
                error = new CheckoutError('Order could not be completed and the advance refund needs manual review. Please contact support.', 502)
            }
        } else if (claimedSession && !orderCreated) {
            await releaseSessionClaim(claimedSession._id)
        }
        alertPaymentFailure(error, request.body)
        return fail(response, error, 'Payment verification failed. Please contact support if money was deducted.')
    }
}

export async function getOrderDetailsController(request, response) {
    try {
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit) || 100))
        const orderlist = await OrderModel.find({ userId: request.userId })
            .sort({ createdAt: -1 }).limit(limit).populate('delivery_address').lean()
        return response.json({ message: 'order list', data: orderlist, error: false, success: true })
    } catch { return response.status(500).json({ message: 'Unable to load orders', error: true, success: false }) }
}

export async function getOrderByIdController(request, response) {
    try {
        if (!isObjectId(String(request.params.id || ''))) return response.status(400).json({ message: 'Invalid order ID', error: true, success: false })
        const order = await OrderModel.findOne({ _id: request.params.id, userId: request.userId }).populate('delivery_address').lean()
        if (!order) return response.status(404).json({ message: 'Order not found', error: true, success: false })
        return response.json({ message: 'Order details', data: order, error: false, success: true })
    } catch { return response.status(500).json({ message: 'Unable to load order', error: true, success: false }) }
}

// Shared cancellation used by the customer endpoint (own orders only) and
// the admin endpoint (any order). The status transition is atomic and can
// succeed exactly once, so stock/coupon/loyalty/wallet/Razorpay refunds
// cannot be applied twice. Throws CheckoutError with an HTTP status for
// invalid/already-cancelled/no-longer-cancellable orders.
// `reason` is stored on the order and also carried in refund notes,
// the customer notification and the caller's audit log.
export async function cancelOrderInternal({ orderId, userId = null, admin = false, reason = '' }) {
    const id = String(orderId || '')
    if (!isObjectId(id)) throw new CheckoutError('Invalid order ID', 400)
    const ownership = admin ? {} : { userId }
    const cleanReason = cleanString(reason, 500)

    // Atomic transition: only Pending/Confirmed can cancel, exactly once.
    const order = await OrderModel.findOneAndUpdate(
        { _id: id, ...ownership, orderStatus: { $in: ['Pending', 'Confirmed'] } },
        { orderStatus: 'Cancelled', cancellationRefundStatus: 'processing', cancellationReason: cleanReason, cancelledAt: new Date(), cancelledBy: admin ? 'admin' : 'customer' },
        { new: true }
    )
    if (!order) {
        const existing = await OrderModel.findOne({ _id: id, ...ownership }).select('orderStatus').lean()
        if (!existing) throw new CheckoutError('Order not found', 404)
        throw new CheckoutError(
            existing.orderStatus === 'Cancelled'
                ? 'Order is already cancelled'
                : 'This order can no longer be cancelled online. Please contact support.',
            400
        )
    }

    // Refunds always go to the order's owner, even for admin cancellations.
    const ownerId = order.userId
    let walletRefunded = 0
    let razorpayRefunded = 0
    let razorpayRefundInitiated = false
    let refundFailed = false
    try { await releaseStock(order.items) } catch { refundFailed = true }
    if (order.couponCode) await releaseCoupon(order.couponCode)
    if (order.loyaltyPointsUsed > 0) await restorePointsInternal(ownerId, order.loyaltyPointsUsed, order.orderId).catch(() => { refundFailed = true })
    if (order.walletDeduction > 0) {
        try {
            await creditWalletInternal(ownerId, order.walletDeduction, `Wallet refund for cancelled order ${order.orderId}`, order.orderId)
            walletRefunded = money(order.walletDeduction)
        } catch { refundFailed = true }
    }

    const ps = String(order.payment_status || '').toUpperCase()
    const isWallet = ps === 'WALLET'
    const isCOD = ps.includes('CASH') || ps === 'COD'
    let prepaidRefund = money(order.prepaidAmount || 0)
    if (!prepaidRefund && !isWallet && !isCOD && order.paymentId && order.paymentId !== 'WALLET') {
        // Legacy PAID orders stored charged amount in totalAmt.
        prepaidRefund = money(Math.max(0, order.totalAmt - (order.walletDeduction || 0)))
    }
    if (prepaidRefund > 0 && order.paymentId && order.paymentId !== 'WALLET') {
        try {
            const payment = await Razorpay.payments.fetch(order.paymentId)
            const alreadyRefunded = fromPaise(payment.amount_refunded || 0)
            prepaidRefund = money(Math.min(prepaidRefund, Math.max(0, fromPaise(payment.amount) - alreadyRefunded)))
            if (prepaidRefund > 0) {
                const refund = await Razorpay.payments.refund(order.paymentId, {
                    amount: toPaise(prepaidRefund),
                    speed: 'normal',
                    notes: {
                        reason: (cleanReason || `Cancelled order ${order.orderId}`).slice(0, 200),
                        orderId: order.orderId,
                    },
                })
                razorpayRefundInitiated = true
                razorpayRefunded = prepaidRefund
                order.refundIds = [...(order.refundIds || []), refund.id].filter(Boolean)
            }
        } catch { refundFailed = true }
    }
    order.refundedAmount = money((order.refundedAmount || 0) + walletRefunded + razorpayRefunded)
    order.cancellationRefundStatus = refundFailed ? 'pending_manual_review' : 'completed'
    await order.save()

    try {
        const user = await UserModel.findById(ownerId).select('name email mobile').lean()
        const mobile = order.delivery_address_snapshot?.mobile || user?.mobile
        const name = order.delivery_address_snapshot?.name || user?.name
        // Amount quoted is what was actually collected towards the order
        // (advance for Partial COD, 0 for plain COD), not the grand total
        // the customer never paid.
        const collected = orderPaymentSummary({ ...order.toObject(), orderStatus: 'Confirmed' }).amountCollected
        if (mobile) sendOrderStatusWhatsApp({ mobile, name, orderId: order.orderId, status: 'Cancelled', totalAmt: collected }).catch(() => {})
        createNotification(
            ownerId,
            `Your order ${order.orderId} has been cancelled.${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
            'warning', '/dashboard/myorders'
        ).catch(() => {})
        if (user?.email) {
            sendEmail({
                sendTo: user.email,
                subject: `Order ${order.orderId} — Cancelled`,
                html: `<div style="font-family:sans-serif;max-width:480px;margin:auto"><h2>Order Cancelled</h2><p>Your order <strong>${order.orderId}</strong> has been cancelled.${cleanReason ? ` Reason: ${escapeHtml(cleanReason)}` : ''}</p><p>Any refund due will be processed to the original payment method / wallet.</p></div>`,
            }).catch(() => {})
        }
    } catch {}

    let message = 'Order cancelled successfully'
    if (refundFailed) message = 'Order cancelled. Any refund due will be reviewed and processed by support.'
    else if (walletRefunded > 0 && razorpayRefundInitiated) message = `Order cancelled. ₹${walletRefunded} refunded to wallet and online refund initiated.`
    else if (walletRefunded > 0) message = `Order cancelled. ₹${walletRefunded} refunded to your wallet.`
    else if (razorpayRefundInitiated) message = 'Order cancelled. Online refund initiated and will reflect in 5-7 business days.'

    return { order, message, walletRefunded, razorpayRefunded, razorpayRefundInitiated, refundFailed, reason: cleanReason }
}

export async function cancelOrderController(request, response) {
    try {
        const result = await cancelOrderInternal({
            orderId: request.params.id,
            userId: request.userId,
            reason: request.body?.reason,
        })
        return response.json({
            message: result.message,
            walletRefunded: result.walletRefunded,
            razorpayRefundInitiated: result.razorpayRefundInitiated,
            data: result.order, error: false, success: true,
        })
    } catch (error) {
        return fail(response, error, 'Unable to cancel order. Please contact support.')
    }
}

export async function updateOrderAddressController(request, response) {
    try {
        const id = String(request.params.id || '')
        if (!isObjectId(id)) return response.status(400).json({ message: 'Invalid order ID', error: true, success: false })
        const snapshot = validateSnapshot({
            name: cleanString(request.body?.name, 100),
            mobile: String(request.body?.mobile || '').replace(/\D/g, '').slice(-10),
            address_line: cleanString(request.body?.address_line, 500),
            city: cleanString(request.body?.city, 100),
            state: cleanString(request.body?.state, 100),
            pincode: cleanString(request.body?.pincode, 10),
            country: cleanString(request.body?.country, 60) || 'India',
            landmark: cleanString(request.body?.landmark, 200),
        })
        const updatedOrder = await OrderModel.findOneAndUpdate(
            { _id: id, userId: request.userId, orderStatus: { $in: ['Pending', 'Confirmed'] } },
            { delivery_address_snapshot: snapshot },
            { new: true }
        )
        if (!updatedOrder) return response.status(400).json({ message: 'Address can only be updated for Pending or Confirmed orders', error: true, success: false })
        return response.json({ message: 'Delivery address updated successfully', error: false, success: true, data: updatedOrder })
    } catch (error) { return fail(response, error, 'Unable to update delivery address') }
}
