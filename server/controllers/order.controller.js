import Razorpay from '../config/razorpay.js'
import { getPopupCoupon, getPopupAddresses } from './magicCheckout.controller.js'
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
    CheckoutError, amountsMatchPaise, buildPricedItems, claimCoupon,
    deliveryChargeForPincode, fromPaise, parseRequestedItems, quoteCoupon,
    quoteLoyalty, quoteWallet, releaseCoupon, releaseStock, reserveStock, toPaise,
} from '../utils/checkoutPricing.js'
import { cleanString, isObjectId, money, safeEqual } from '../utils/security.js'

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
        if (!lowStock.length) return
        const adminSetting = await SettingModel.findOne({ key: 'admin_whatsapp_number' }).lean()
        if (adminSetting?.value) sendAdminLowStockAlert(adminSetting.value, lowStock).catch(() => {})
    } catch {}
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
    if (session?.deliveryAddressSnapshot?.address_line) candidates.push(session.deliveryAddressSnapshot)
    const popup = popupAddresses?.find(address => address.isSelected) || popupAddresses?.[0]
    if (popup) candidates.push(snapshotFromPopup(popup))
    const customer = razorpayOrder?.customer_details || {}
    const shipping = customer.shipping_address || customer.billing_address
    if (shipping) candidates.push(snapshotFromPopup({ ...shipping, name: shipping.name || customer.name, contact: shipping.contact || customer.contact }))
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

async function buildQuote({ userId, body, addressSnapshot = null, session = null }) {
    const priced = session
        ? { items: session.items, subTotalAmt: money(session.subTotalAmt), freeGift: null }
        : await buildPricedItems(parseRequestedItems(body))
    const deliveryCharge = addressSnapshot
        ? await deliveryChargeForPincode(addressSnapshot.pincode, priced.subTotalAmt)
        : money(session?.deliveryCharge || 0)
    const loyalty = session
        ? { points: session.loyaltyPointsUsed || 0, discount: money(session.loyaltyDiscount) }
        : await quoteLoyalty(userId, body.loyaltyPointsUsed, priced.subTotalAmt + deliveryCharge)
    const afterLoyalty = Math.max(0, priced.subTotalAmt + deliveryCharge - loyalty.discount)
    const walletDeduction = session
        ? money(session.walletDeduction)
        : await quoteWallet(userId, body.walletOnly ? undefined : body.walletDeduction, afterLoyalty)
    const couponBasis = money(Math.max(0, priced.subTotalAmt - loyalty.discount - walletDeduction + deliveryCharge))
    const coupon = session?.couponCode
        ? await quoteCoupon({ code: session.couponCode, userId, amount: session.couponBasisAmt || couponBasis, deliveryCharge })
        : await quoteCoupon({ code: body.couponCode, userId, amount: couponBasis, deliveryCharge })
    const totalAmt = money(Math.max(0, priced.subTotalAmt + deliveryCharge - loyalty.discount - walletDeduction - coupon.discount))
    return {
        items: priced.items,
        subTotalAmt: priced.subTotalAmt,
        deliveryCharge,
        couponCode: coupon.code,
        couponDiscount: coupon.discount,
        couponBasisAmt: session?.couponBasisAmt || couponBasis,
        couponQuote: coupon,
        walletDeduction,
        loyaltyPointsUsed: loyalty.points,
        loyaltyDiscount: loyalty.discount,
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
        const pendingLoyaltyPoints = await getPendingPointsCount(quote.subTotalAmt).catch(() => 0)
        const order = await OrderModel.create({
            userId,
            orderId,
            items: quote.items,
            paymentId: paymentId || '',
            payment_status: paymentStatus,
            delivery_address: null,
            delivery_address_snapshot: addressSnapshot,
            subTotalAmt: quote.subTotalAmt,
            deliveryCharge: quote.deliveryCharge,
            totalAmt: quote.totalAmt,
            discountAmt: quote.couponDiscount,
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
    createNotification(userId, `Your order ${order.orderId} has been placed successfully! 🛍️`, 'success', '/dashboard/myorders').catch(() => {})
    try {
        const user = await UserModel.findById(userId).select('name email mobile').lean()
        const snapshot = order.delivery_address_snapshot || {}
        const mobile = snapshot.mobile || user?.mobile
        if (user?.email) {
            sendEmail({
                sendTo: user.email,
                subject: `Order Confirmed - ${order.orderId}`,
                html: orderConfirmationTemplate({ orderId: order.orderId, items: order.items, totalAmt: order.totalAmt, payment_status: order.payment_status }),
            }).catch(() => {})
        }
        if (mobile) {
            sendOrderConfirmationWhatsApp({
                mobile, name: snapshot.name || user?.name, orderId: order.orderId,
                totalAmt: order.totalAmt, paymentMethod: order.payment_status, items: order.items,
            }).catch(() => {})
            if (codVerification) sendCODVerificationWhatsApp({ mobile, name: snapshot.name || user?.name, orderId: order.orderId, totalAmt: order.totalAmt }).catch(() => {})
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
    let claimedSession = null
    try {
        const userId = request.userId
        const body = request.body || {}
        const walletOnly = body.walletOnly === true || body.paymentMethod === 'WALLET'
        const razorpayOrderId = cleanString(body.razorpay_order_id, 128)
        let session = null
        if (razorpayOrderId) {
            session = await CheckoutSessionModel.findOne({ razorpayOrderId }).lean()
            if (!session) throw new CheckoutError('Checkout session expired. Please open checkout again.', 409)
            const claim = await claimSession(session, userId)
            if (claim.existing) return response.json({ message: 'Order placed successfully', error: false, success: true, data: claim.existing })
            claimedSession = claim.session
            session = claimedSession
        }

        const popupAddresses = razorpayOrderId ? getPopupAddresses(razorpayOrderId) : null
        const addressSnapshot = await resolveAddress({ userId, addressId: body.addressId, session, popupAddresses })
        const quote = await buildQuote({ userId, body, addressSnapshot, session })

        let fraud = { riskScore: 0, riskLevel: 'low', reasons: [] }
        if (!walletOnly) {
            const userCheck = await UserModel.findById(userId).select('codRestricted').lean()
            if (userCheck?.codRestricted) throw new CheckoutError('Cash on Delivery is not available for your account. Please use online payment.', 403)
            fraud = await assessOrderRisk({ userId, totalAmt: quote.totalAmt, items: quote.items })
            if (fraud.shouldBlock) throw new CheckoutError('This order cannot be placed. Please contact support or choose online payment.', 403)
        }
        if (walletOnly && quote.totalAmt > 0.01) {
            throw new CheckoutError(`Wallet balance does not cover this order. Please pay the remaining ₹${quote.totalAmt.toFixed(2)} online or by COD.`)
        }
        if (walletOnly && quote.walletDeduction <= 0 && quote.totalAmt > 0) throw new CheckoutError('No wallet balance is available for this order.')

        const order = await finalizeOrder({
            userId, quote, addressSnapshot,
            paymentId: walletOnly ? 'WALLET' : '',
            paymentStatus: walletOnly ? 'WALLET' : 'CASH ON DELIVERY',
            codAmount: walletOnly ? 0 : quote.totalAmt,
            razorpayOrderId,
            checkoutSessionId: session?._id || null,
            fraud,
        })
        if (session) await CheckoutSessionModel.updateOne({ _id: session._id }, { status: 'completed', orderId: order._id, deliveryCharge: quote.deliveryCharge, deliveryAddressSnapshot: addressSnapshot })
        notifyOrder(order, userId, { codVerification: !walletOnly }).catch(() => {})
        return response.json({ message: 'Order placed successfully', error: false, success: true, data: order })
    } catch (error) {
        if (claimedSession) await releaseSessionClaim(claimedSession._id)
        return fail(response, error)
    }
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
        let addressSnapshot = null
        if (body.addressId && isObjectId(String(body.addressId))) {
            const addr = await AddressModel.findOne({ _id: body.addressId, userId }).lean()
            if (addr) {
                try { addressSnapshot = validateSnapshot(snapshotFromAddressDoc(addr)) } catch {}
            }
        }
        // Delivery is added by Magic Checkout shipping-info; the Razorpay
        // order amount therefore excludes delivery, as in the current flow.
        const quote = await buildQuote({ userId, body, addressSnapshot: null })
        const deliveryCharge = addressSnapshot ? await deliveryChargeForPincode(addressSnapshot.pincode, quote.subTotalAmt) : 0
        const amountPaise = toPaise(quote.totalAmt)
        if (amountPaise <= 0) {
            return response.json({
                message: 'Wallet covers this order', error: false, success: true,
                data: { walletOnly: true, amount: 0, currency: 'INR' },
                freeGift: quote.freeGift,
            })
        }
        if (amountPaise < 100) throw new CheckoutError('Order amount is below the minimum online payment amount')

        session = await CheckoutSessionModel.create({
            userId,
            receipt: String(new mongoose.Types.ObjectId()),
            items: quote.items,
            subTotalAmt: quote.subTotalAmt,
            deliveryCharge,
            couponCode: quote.couponCode,
            couponDiscount: quote.couponDiscount,
            couponBasisAmt: quote.couponBasisAmt,
            walletDeduction: quote.walletDeduction,
            loyaltyPointsUsed: quote.loyaltyPointsUsed,
            loyaltyDiscount: quote.loyaltyDiscount,
            amountPaise,
            addressId: addressSnapshot && isObjectId(String(body.addressId)) ? body.addressId : null,
            deliveryAddressSnapshot: addressSnapshot || {},
        })

        const lineItems = quote.items.map(item => ({
            sku: item.isFreeGift ? 'GIFT' : String(item.productId),
            variant_id: item.isFreeGift ? 'GIFT' : item.variant?.name ? `${String(item.productId)}_${item.variant.name}` : String(item.productId),
            price: toPaise(item.price),
            offer_price: toPaise(item.offerPrice),
            quantity: item.quantity,
            name: item.variant?.name ? `${item.product_details.name} (${item.variant.name})` : item.product_details.name,
            ...((item.variant?.image || item.product_details.image?.[0]) && {
                image_url: String(item.variant?.image || item.product_details.image[0]).replace(/^http:\/\//i, 'https://'),
            }),
        }))
        const lineItemsTotal = lineItems.reduce((sum, item) => sum + item.offer_price * item.quantity, 0)
        const razorpayOrder = await Razorpay.orders.create({
            amount: amountPaise,
            currency: 'INR',
            receipt: session.receipt,
            notes: { session_id: String(session._id), user_id: String(userId) },
            line_items_total: lineItemsTotal,
            line_items: lineItems,
        })
        await CheckoutSessionModel.updateOne({ _id: session._id }, { razorpayOrderId: razorpayOrder.id })
        return response.status(200).json({
            message: 'Razorpay order created', error: false, success: true,
            data: razorpayOrder, freeGift: quote.freeGift,
        })
    } catch (error) {
        if (session) await CheckoutSessionModel.updateOne({ _id: session._id }, { status: 'failed' }).catch(() => {})
        return fail(response, error, 'Unable to create payment order. Please try again.')
    }
}

function verifyRazorpaySignature(orderId, paymentId, signature) {
    const secret = process.env.RAZORPAY_KEY_SECRET
    if (!secret || !signature) return false
    const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex')
    return safeEqual(expected, signature)
}

export async function razorpayVerifyController(request, response) {
    let claimedSession = null
    try {
        const userId = request.userId
        const body = request.body || {}
        const razorpayOrderId = cleanString(body.razorpay_order_id, 128)
        const razorpayPaymentId = cleanString(body.razorpay_payment_id, 128)
        const signature = cleanString(body.razorpay_signature, 256)
        if (!/^order_[A-Za-z0-9]+$/.test(razorpayOrderId) || !/^pay_[A-Za-z0-9]+$/.test(razorpayPaymentId)) {
            throw new CheckoutError('Invalid payment details')
        }
        // Signature first whenever Razorpay supplied one, including COD.
        if (signature && !verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, signature)) {
            throw new CheckoutError('Payment verification failed. Invalid signature.')
        }

        const existingOrder = await OrderModel.findOne({ paymentId: razorpayPaymentId })
        if (existingOrder) {
            if (String(existingOrder.userId) !== String(userId)) throw new CheckoutError('Payment has already been used', 409)
            return response.json({ message: 'Payment verified and order placed successfully!', error: false, success: true, data: existingOrder })
        }

        const [payment, razorpayOrder, paymentsResult] = await Promise.all([
            Razorpay.payments.fetch(razorpayPaymentId),
            Razorpay.orders.fetch(razorpayOrderId),
            Razorpay.orders.fetchPayments(razorpayOrderId).catch(() => ({ items: [] })),
        ])
        const payments = paymentsResult?.items || paymentsResult?.data || []
        if (!payment || payment.order_id !== razorpayOrderId || payment.currency !== 'INR') throw new CheckoutError('Payment verification failed')
        const isCOD = payment.method === 'cod'
        if (!signature && !isCOD) throw new CheckoutError('Payment verification failed. Invalid signature.')
        const validStatuses = isCOD ? ['created', 'authorized', 'captured'] : ['captured', 'authorized']
        if (!validStatuses.includes(payment.status)) throw new CheckoutError('Payment has not been completed', 409)
        if (!razorpayOrder || razorpayOrder.id !== razorpayOrderId || razorpayOrder.currency !== 'INR') throw new CheckoutError('Payment verification failed')

        let session = await CheckoutSessionModel.findOne({ razorpayOrderId }).lean()
        if (session) {
            const claim = await claimSession(session, userId)
            if (claim.existing) return response.json({ message: 'Payment verified and order placed successfully!', error: false, success: true, data: claim.existing })
            claimedSession = claim.session
            session = claimedSession
        } else if (razorpayOrder.notes?.user_id && String(razorpayOrder.notes.user_id) !== String(userId)) {
            throw new CheckoutError('Checkout session does not belong to this account', 403)
        }

        const popupAddresses = getPopupAddresses(razorpayOrderId)
        const addressSnapshot = await resolveAddress({ userId, addressId: body.addressId, session, razorpayOrder, popupAddresses })

        // Coupon may have been applied inside the popup after session creation.
        const popupCoupon = getPopupCoupon(razorpayOrderId)
        const notesCouponCode = cleanString(razorpayOrder.notes?.popup_coupon_code, 64).toUpperCase()
        if (session && (popupCoupon?.code || notesCouponCode) && session.couponCode !== (popupCoupon?.code || notesCouponCode)) {
            session = {
                ...session,
                couponCode: popupCoupon?.code || notesCouponCode,
                couponBasisAmt: fromPaise(session.amountPaise) + await deliveryChargeForPincode(addressSnapshot.pincode, session.subTotalAmt),
            }
        }
        const quoteBody = session ? body : {
            ...body,
            couponCode: popupCoupon?.code || notesCouponCode || body.couponCode,
        }
        const quote = await buildQuote({ userId, body: quoteBody, addressSnapshot, session })

        const orderAmountPaise = Number(razorpayOrder.amount || 0)
        const amountPaidPaise = Number(razorpayOrder.amount_paid || 0)
        const amountDuePaise = Number(razorpayOrder.amount_due ?? Math.max(0, orderAmountPaise - amountPaidPaise))
        const existingCodPayment = payments.find(candidate => candidate.method === 'cod' && candidate.order_id === razorpayOrderId)
        const isPartialCOD = !isCOD
            && razorpayOrder.status === 'attempted'
            && payment.status === 'captured'
            && amountPaidPaise > 0
            && amountDuePaise > 0

        let prepaidAmount = 0
        let codAmount = 0
        let codFee = 0
        let codPaymentId = existingCodPayment?.id || ''
        let paymentStatus = 'PAID'

        if (isPartialCOD) {
            prepaidAmount = fromPaise(amountPaidPaise)
            const notedCodFee = fromPaise(Number(razorpayOrder.notes?.cod_fee || razorpayOrder.notes?.codFee || 0))
            codAmount = existingCodPayment?.amount ? fromPaise(existingCodPayment.amount) : money(fromPaise(amountDuePaise) + notedCodFee)
            codFee = money(Math.max(0, codAmount - fromPaise(amountDuePaise)))
            if (codFee > Math.max(500, quote.totalAmt * 0.1)) throw new CheckoutError('Payment amount does not match this order. Please contact support.', 409)
            if (!amountsMatchPaise(toPaise(prepaidAmount + codAmount - codFee), quote.totalAmt)) {
                throw new CheckoutError('Payment amount does not match this order. Please contact support.', 409)
            }
            paymentStatus = 'PARTIAL COD'
            if (!existingCodPayment) {
                const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')
                const codResponse = await fetch('https://api.razorpay.com/v1/payments/create/json', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
                    body: JSON.stringify({
                        order_id: razorpayOrderId,
                        amount: toPaise(codAmount),
                        currency: 'INR',
                        method: 'cod',
                        contact: payment.contact || addressSnapshot.mobile || '',
                        email: payment.email || '',
                    }),
                })
                const codData = await codResponse.json().catch(() => ({}))
                if (!codResponse.ok || !codData?.id) throw new CheckoutError('Partial COD could not be completed. Please contact support.', 502)
                codPaymentId = codData.id
            }
        } else if (isCOD) {
            paymentStatus = 'CASH ON DELIVERY'
            codAmount = quote.totalAmt
            if (payment.amount && !amountsMatchPaise(payment.amount, quote.totalAmt)) {
                throw new CheckoutError('Payment amount does not match this order. Please contact support.', 409)
            }
        } else {
            prepaidAmount = fromPaise(payment.amount)
            if (!amountsMatchPaise(payment.amount, quote.totalAmt)) {
                throw new CheckoutError('Payment amount does not match this order. Please contact support.', 409)
            }
        }

        const order = await finalizeOrder({
            userId, quote, addressSnapshot,
            paymentId: razorpayPaymentId,
            paymentStatus,
            prepaidAmount,
            codAmount,
            codFee,
            codPaymentId,
            razorpayOrderId,
            checkoutSessionId: session?._id || null,
        })
        if (session) {
            await CheckoutSessionModel.updateOne(
                { _id: session._id },
                { status: 'completed', orderId: order._id, paymentId: razorpayPaymentId, deliveryCharge: quote.deliveryCharge, couponCode: quote.couponCode, couponDiscount: quote.couponDiscount, deliveryAddressSnapshot: addressSnapshot, codFee }
            )
        }
        notifyOrder(order, userId).catch(() => {})
        return response.json({ message: 'Payment verified and order placed successfully!', error: false, success: true, data: order })
    } catch (error) {
        if (claimedSession) await releaseSessionClaim(claimedSession._id)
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

export async function cancelOrderController(request, response) {
    try {
        const userId = request.userId
        const id = String(request.params.id || '')
        if (!isObjectId(id)) return response.status(400).json({ message: 'Invalid order ID', error: true, success: false })

        // Atomic transition: only Pending/Confirmed can cancel, exactly once.
        const order = await OrderModel.findOneAndUpdate(
            { _id: id, userId, orderStatus: { $in: ['Pending', 'Confirmed'] } },
            { orderStatus: 'Cancelled', cancellationRefundStatus: 'processing' },
            { new: true }
        )
        if (!order) {
            const existing = await OrderModel.findOne({ _id: id, userId }).select('orderStatus').lean()
            if (!existing) return response.status(404).json({ message: 'Order not found', error: true, success: false })
            return response.status(400).json({ message: existing.orderStatus === 'Cancelled' ? 'Order is already cancelled' : 'This order can no longer be cancelled online. Please contact support.', error: true, success: false })
        }

        let walletRefunded = 0
        let razorpayRefundInitiated = false
        let refundFailed = false
        try { await releaseStock(order.items) } catch { refundFailed = true }
        if (order.couponCode) await releaseCoupon(order.couponCode)
        if (order.loyaltyPointsUsed > 0) await restorePointsInternal(userId, order.loyaltyPointsUsed, order.orderId).catch(() => { refundFailed = true })
        if (order.walletDeduction > 0) {
            try {
                await creditWalletInternal(userId, order.walletDeduction, `Wallet refund for cancelled order ${order.orderId}`, order.orderId)
                walletRefunded = order.walletDeduction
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
                        notes: { reason: `Cancelled order ${order.orderId}`, orderId: order.orderId },
                    })
                    razorpayRefundInitiated = true
                    order.refundIds = [...(order.refundIds || []), refund.id].filter(Boolean)
                    order.refundedAmount = money((order.refundedAmount || 0) + prepaidRefund + walletRefunded)
                }
            } catch { refundFailed = true }
        } else if (walletRefunded > 0) {
            order.refundedAmount = money((order.refundedAmount || 0) + walletRefunded)
        }
        order.cancellationRefundStatus = refundFailed ? 'pending_manual_review' : 'completed'
        await order.save()

        try {
            const user = await UserModel.findById(userId).select('name mobile').lean()
            const mobile = order.delivery_address_snapshot?.mobile || user?.mobile
            if (mobile) sendOrderStatusWhatsApp({ mobile, name: order.delivery_address_snapshot?.name || user?.name, orderId: order.orderId, status: 'Cancelled', totalAmt: order.totalAmt }).catch(() => {})
        } catch {}

        let message = 'Order cancelled successfully'
        if (refundFailed) message = 'Order cancelled. Any refund due will be reviewed and processed by support.'
        else if (walletRefunded > 0 && razorpayRefundInitiated) message = `Order cancelled. ₹${walletRefunded} refunded to wallet and online refund initiated.`
        else if (walletRefunded > 0) message = `Order cancelled. ₹${walletRefunded} refunded to your wallet.`
        else if (razorpayRefundInitiated) message = 'Order cancelled. Online refund initiated and will reflect in 5-7 business days.'
        return response.json({ message, walletRefunded, razorpayRefundInitiated, data: order, error: false, success: true })
    } catch { return response.status(500).json({ message: 'Unable to cancel order. Please contact support.', error: true, success: false }) }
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
