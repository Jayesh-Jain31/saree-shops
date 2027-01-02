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
    CheckoutError, COD_FEE_RUPEES,
    buildPricedItems, claimCoupon,
    deliveryChargeForPincode, fromPaise, parseRequestedItems, quoteCoupon, quoteWallet,
    releaseCoupon, releaseStock, reserveStock, toPaise,
} from '../utils/checkoutPricing.js'
import { cleanString, escapeHtml, isObjectId, money, safeEqual } from '../utils/security.js'
import { sendAdminAlert, notifyAdminOrderEvent } from '../utils/adminAlerts.js'
import { premiumEmail } from '../utils/premiumEmail.js'

export const COD_FEE = COD_FEE_RUPEES
const COD_FEE_PAISE = COD_FEE * 100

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
// totalAmt is the payable remainder AFTER wallet deduction (excluding the
// COD fee); grandTotal = totalAmt + walletDeduction is the full order
// value. prepaidAmount was collected online, codAmount is still to
// collect on delivery (remainder + COD fee for COD, balance for Partial COD).
export function orderPaymentSummary(order) {
    const ps = String(order?.payment_status || '').toUpperCase()
    const isPartialCod = ps.includes('PARTIAL')
    const isCod = !isPartialCod && (ps === 'COD' || ps.includes('CASH'))
    const totalAmt = money(order?.totalAmt || 0)
    const prepaidAmount = money(order?.prepaidAmount || 0)
    const walletDeduction = money(order?.walletDeduction || 0)
    const grandTotal = money(totalAmt + walletDeduction)
    let codAmount = money(order?.codAmount || 0)
    if (!codAmount && isCod) codAmount = money(totalAmt + money(order?.codFee || COD_FEE))
    if (!codAmount && isPartialCod) codAmount = money(Math.max(0, totalAmt - prepaidAmount))
    const delivered = order?.orderStatus === 'Delivered'
    const cancelled = order?.orderStatus === 'Cancelled'
    const amountDue = (delivered || cancelled) ? 0 : codAmount
    // Everything actually collected: wallet + online prepaid + COD cash
    // once delivered (codAmount includes the COD fee).
    const amountCollected = money(walletDeduction + prepaidAmount
        + (delivered ? codAmount : 0)
        + (!isCod && !isPartialCod && !prepaidAmount && ps && ps !== 'WALLET' ? totalAmt : 0))
    return {
        paymentStatus: order?.payment_status || '',
        isCod, isPartialCod,
        grandTotal, totalAmt, prepaidAmount, codAmount, walletDeduction,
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

const snapshotFromAddressDoc = (addr, fallbackName = '') => addr ? {
    // Saved addresses historically had no name field; fall back to the
    // account name so a complete saved address actually validates.
    name: cleanString(addr.name, 100) || cleanString(fallbackName, 100),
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
        const [addr, account] = await Promise.all([
            AddressModel.findOne({ _id: savedId, userId, status: { $ne: false } }).lean(),
            UserModel.findById(userId).select('name').lean().catch(() => null),
        ])
        if (addr) candidates.push(snapshotFromAddressDoc(addr, account?.name))
    }
    for (const candidate of candidates) {
        try { return validateSnapshot(candidate) } catch {}
    }
    throw new CheckoutError('Please provide a complete delivery address with a valid PIN code')
}

function assertMagicCheckoutInputs(body = {}, session = null) {
    // Wallet may be applied from the bag (useWallet + optional amount cap;
    // the amount is only a cap, the server re-quotes from the DB balance).
    // Loyalty paths stay closed. Coupons are shown/applied inside the
    // Razorpay popup (Akshara 2 Jan 2027: show ALL coupons there, also
    // when wallet is partially used — coupon and partial wallet DO
    // combine). A coupon selected in the bag is only a preselection:
    // it is quoted server-side for the full-wallet check, but the
    // actual apply happens in the popup via the promotions callback.
    // Order of money: coupon discount on merchandise first, then
    // wallet pays part of the remainder, Razorpay online = remainder,
    // COD collect = remainder + COD fee. If wallet covers everything
    // after the coupon, the order is placed without Razorpay via the
    // wallet-place endpoint, coupon honoured.
    if (Number(body.loyaltyPointsUsed || 0) > 0) {
        throw new CheckoutError('Loyalty points are not available with this checkout.', 409)
    }
    if (session && (Number(session.loyaltyPointsUsed || 0) > 0 || money(session.loyaltyDiscount) > 0)) {
        throw new CheckoutError('This checkout session is no longer valid. Please open checkout again.', 409)
    }
}

// Wallet amount the customer asked to apply, as a cap only. Returns null
// when wallet was not requested. Never trusted as the actual deduction:
// quoteWallet re-reads the DB balance and caps again.
function requestedWalletCap(body = {}) {
    if (body.useWallet !== true && body.walletOnly !== true && body.paymentMethod !== 'WALLET') return null
    if (body.walletAmount === undefined || body.walletAmount === null) return undefined
    const cap = Number(body.walletAmount)
    return Number.isFinite(cap) && cap >= 0 ? money(cap) : undefined
}

async function buildQuote({ userId, body, addressSnapshot = null, session = null }) {
    assertMagicCheckoutInputs(body, session)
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
    // Coupon basis is merchandise after bundle discount only: delivery
    // and the COD fee are never discounted, and bundle savings cannot
    // be discounted twice. Re-quote from the persisted session code so
    // eligibility/cap are rechecked server-side at verify time. If the
    // coupon became ineligible, fall back to the pre-coupon total; the
    // exact-amount check then only accepts a full-price payment.
    let couponQuote = null
    const requestedCouponCode = cleanString(session?.couponCode || body.couponCode, 64).toUpperCase()
    if (requestedCouponCode) {
        if (session) {
            // Verify-time re-quote: if the coupon became ineligible,
            // fall back to the pre-coupon total; the exact-amount
            // check then only accepts a full-price payment.
            couponQuote = await quoteCoupon({ code: requestedCouponCode, userId, amount: netSubTotalAmt, deliveryCharge }).catch(() => null)
            if (couponQuote && !(couponQuote.discount > 0) && !couponQuote.freeShipping) couponQuote = null
            // A popup-applied coupon may have been capped at apply time
            // so at least ₹1 stayed payable after partial wallet
            // (wallet + coupon would otherwise cover everything and
            // Razorpay cannot collect ₹0). The capped amount stored
            // on the session is what Razorpay actually subtracted, so
            // never quote more than that at verify time.
            if (couponQuote && money(session.couponDiscount) > 0 && couponQuote.discount > money(session.couponDiscount)) {
                couponQuote = { ...couponQuote, discount: money(session.couponDiscount) }
            }
        } else {
            // Bag-selected coupon at order creation: a clear error
            // beats silently charging full price.
            couponQuote = await quoteCoupon({ code: requestedCouponCode, userId, amount: netSubTotalAmt, deliveryCharge })
            if (!(couponQuote.discount > 0) && !couponQuote.freeShipping) {
                throw new CheckoutError('This coupon is not applicable to this order', 409)
            }
        }
    }
    const couponDiscount = couponQuote ? money(couponQuote.discount) : 0
    const preCouponTotalAmt = money(netSubTotalAmt + deliveryCharge)
    // Full order value before wallet. Wallet (persisted on the session at
    // creation, re-quoted from the live DB balance here so a balance spent
    // elsewhere can never be double-spent) reduces the payable remainder;
    // totalAmt stored on the order is that remainder, excluding COD fee.
    const grandTotalAmt = money(Math.max(0, netSubTotalAmt - couponDiscount) + deliveryCharge)
    const walletCap = session ? money(session.walletDeduction) : requestedWalletCap(body)
    const walletDeduction = walletCap === null ? 0 : await quoteWallet(userId, walletCap, grandTotalAmt)
    const totalAmt = money(Math.max(0, grandTotalAmt - walletDeduction))
    return {
        items: priced.items,
        subTotalAmt: priced.subTotalAmt,
        bundleDiscount: priced.bundleDiscount,
        bundleOffers: priced.bundleOffers,
        deliveryCharge,
        couponCode: couponQuote ? couponQuote.code : '',
        couponDiscount,
        couponBasisAmt: couponQuote ? netSubTotalAmt : 0,
        couponQuote,
        preCouponTotalAmt,
        grandTotalAmt,
        walletDeduction,
        loyaltyPointsUsed: 0,
        loyaltyDiscount: 0,
        totalAmt,
        freeGift: priced.freeGift,
    }
}

// Full saree line items for native Magic Checkout. Bundle savings and the
// wallet amount allocated to merchandise are folded into offer_price so
// sum(offer_price * quantity) is exactly merchandise - bundle - walletAlloc.
// Delivery is not a line item: the shipping callback returns it once as
// shipping_fee (reduced by any wallet amount beyond merchandise).
export function walletLineAllocation(walletDeduction, merchandiseAmt) {
    const wallet = money(Math.max(0, Number(walletDeduction) || 0))
    const merch = money(Math.max(0, Number(merchandiseAmt) || 0))
    if (wallet <= 0 || merch <= 0) return 0
    // Keep at least ₹1 of line-item total so Razorpay never sees a
    // zero-value order for a partial-wallet checkout; the remaining
    // wallet amount reduces the shipping fee in the callback instead.
    return money(Math.min(wallet, Math.max(0, merch - 1)))
}

function buildRazorpayLineItems(items = [], walletAllocAmt = 0) {
    const lineItems = []
    const effectiveTotals = items.map(item => Math.max(0,
        (Number(item.offerPrice) || 0) * Math.max(1, Number(item.quantity) || 1)
        - (Number(item.bundleDiscountAllocated) || 0)))
    const merchandiseTotal = effectiveTotals.reduce((sum, value) => sum + value, 0)
    let walletAllocated = 0
    items.forEach((item, index) => {
        const quantity = Math.max(1, Number(item.quantity) || 1)
        const productId = String(item.productId?._id || item.productId || '')
        const variantName = cleanString(item.variant?.name, 120)
        const walletShare = walletAllocAmt > 0 && merchandiseTotal > 0
            ? (index === items.length - 1
                ? money(walletAllocAmt - walletAllocated)
                : money(walletAllocAmt * effectiveTotals[index] / merchandiseTotal))
            : 0
        walletAllocated = money(walletAllocated + walletShare)
        const effectiveTotalPaise = Math.max(0, toPaise(effectiveTotals[index] - walletShare))
        const unitOfferPaise = Math.floor(effectiveTotalPaise / quantity)
        const remainderPaise = effectiveTotalPaise - unitOfferPaise * quantity
        const imageUrl = cleanString(item.variant?.image || item.product_details?.image?.[0], 1000).replace(/^http:\/\//i, 'https://')
        const base = {
            sku: productId,
            variant_id: item.isFreeGift ? 'GIFT' : variantName ? `${productId}:${variantName}` : productId,
            price: toPaise(item.price),
            name: cleanString(item.product_details?.name, 200) || 'Saree',
            ...(imageUrl && { image_url: imageUrl }),
        }
        if (remainderPaise > 0 && quantity > 1) {
            lineItems.push({ ...base, offer_price: unitOfferPaise, quantity: quantity - remainderPaise })
            lineItems.push({ ...base, offer_price: unitOfferPaise + 1, quantity: remainderPaise })
        } else {
            lineItems.push({ ...base, offer_price: unitOfferPaise + remainderPaise, quantity })
        }
    })
    return lineItems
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
            partialCodPercent: 0,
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
    createNotification(userId, order.payment_status === 'CASH ON DELIVERY' ? `Your order ${order.orderId} is confirmed. ₹${money(order.codAmount)} is payable on delivery.` : order.payment_status === 'WALLET' ? `Your order ${order.orderId} is confirmed. ₹${money(order.walletDeduction)} paid from your wallet.` : `Your order ${order.orderId} has been placed successfully! 🛍️`, 'success', '/dashboard/myorders').catch(() => {})
    try {
        const user = await UserModel.findById(userId).select('name email mobile').lean()
        const snapshot = order.delivery_address_snapshot || {}
        const mobile = snapshot.mobile || user?.mobile
        if (user?.email) {
            sendEmail({
                sendTo: user.email,
                subject: `Order Confirmed - ${order.orderId}`,
                html: orderConfirmationTemplate({ orderId: order.orderId, items: order.items, totalAmt: order.totalAmt, subTotalAmt: order.subTotalAmt, discountAmt: order.discountAmt, bundleDiscount: order.bundleDiscount, couponCode: order.couponCode, couponDiscount: order.couponDiscount, walletDeduction: order.walletDeduction, payment_status: order.payment_status, prepaidAmount: order.prepaidAmount, codAmount: order.codAmount, codFee: order.codFee, deliveryCharge: order.deliveryCharge, customerName: snapshot.name || user.name, address: snapshot, orderDate: order.createdAt }),
            }).catch(() => {})
        }
        if (mobile) {
            sendOrderConfirmationWhatsApp({
                mobile, name: snapshot.name || user?.name, orderId: order.orderId,
                totalAmt: order.totalAmt, paymentMethod: order.payment_status, prepaidAmount: order.prepaidAmount, codAmount: order.codAmount, items: order.items,
            }).catch(() => {})
            if (codVerification) sendCODVerificationWhatsApp({ mobile, name: snapshot.name || user?.name, orderId: order.orderId, totalAmt: order.payment_status === 'CASH ON DELIVERY' ? order.codAmount : order.totalAmt }).catch(() => {})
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
        // Premium admin email (full details, like the customer email) +
        // short Telegram/bell text. Fire-and-forget: alert delivery must
        // never fail or delay the customer's order response.
        notifyAdminOrderEvent({
            event: 'New Order',
            order,
            customer: { name: snapshot.name || user?.name, phone: mobile, email: user?.email },
        })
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
    // COD orders are created only through Razorpay Magic Checkout, where
    // the customer chooses full online payment or full Cash on Delivery.
    // This legacy direct endpoint stays closed so no order bypasses
    // Razorpay session/signature verification.
    return response.status(409).json({
        message: 'Please place your order through checkout: pay online in full or choose Cash on Delivery.',
        error: true,
        success: false,
    })
}

export const pricewithDiscount = (price, dis = 0) => {
    const base = Number(price) || 0
    const pct = Math.min(99, Math.max(0, Number(dis) || 0))
    return Math.max(0, base - Math.ceil((base * pct) / 100))
}

// Wallet covers the full order total: place the order without Razorpay.
// Same server pricing/stock/atomic wallet debit as Magic verify, through
// finalizeOrder. Idempotent per checkoutAttemptId (session receipt): a
// duplicate submit returns the already-placed order instead of debiting
// twice. If the wallet no longer covers the full total, nothing is
// debited and the client falls back to Razorpay for the remainder.
export async function walletPlaceOrderController(request, response) {
    let claimedSession = null
    try {
        const userId = request.userId
        const body = request.body || {}
        assertMagicCheckoutInputs(body)
        const userCheck = await UserModel.findById(userId).select('isFraudBlocked name').lean()
        if (userCheck?.isFraudBlocked) throw new CheckoutError('Checkout is not available for this account. Please contact support.', 403)
        let addressSnapshot = null
        if (body.addressId && isObjectId(String(body.addressId))) {
            const addr = await AddressModel.findOne({ _id: body.addressId, userId, status: { $ne: false } }).lean()
            if (addr) {
                try { addressSnapshot = validateSnapshot(snapshotFromAddressDoc(addr, userCheck?.name)) } catch {}
            }
        }
        if (!addressSnapshot) throw new CheckoutError('Please add or select a delivery address to place this order.', 409)

        const attemptId = cleanString(body.checkoutAttemptId, 80).replace(/[^A-Za-z0-9-]/g, '')
        const receipt = attemptId ? `wallet-${userId}-${attemptId}` : String(new mongoose.Types.ObjectId())
        let session = await CheckoutSessionModel.findOne({ receipt, userId }).lean()
        if (session?.status === 'completed' && session.orderId) {
            const existing = await OrderModel.findOne({ _id: session.orderId, userId })
            if (existing) return response.json({ message: 'Order confirmed', error: false, success: true, data: existing })
        }
        if (!session) {
            const quote = await buildQuote({ userId, body: { ...body, useWallet: true }, addressSnapshot })
            const merchandiseAmt = money(Math.max(0, quote.subTotalAmt - quote.bundleDiscount))
            try {
                session = await CheckoutSessionModel.create({
                    userId,
                    receipt,
                    items: quote.items,
                    subTotalAmt: quote.subTotalAmt,
                    bundleDiscount: quote.bundleDiscount,
                    bundleOffers: quote.bundleOffers,
                    deliveryCharge: quote.deliveryCharge,
                    merchandiseAmt,
                    initialDeliveryCharge: quote.deliveryCharge,
                    deliveryKnown: true,
                    razorpayOrderAmountPaise: 0,
                    // Selected coupon honoured on the full-wallet path:
                    // quote.grandTotalAmt is already after the coupon,
                    // so wallet is debited only the discounted total.
                    couponCode: quote.couponCode,
                    couponDiscount: quote.couponDiscount,
                    couponBasisAmt: quote.couponBasisAmt,
                    preselectedCouponCode: quote.couponCode,
                    walletDeduction: quote.walletDeduction,
                    loyaltyPointsUsed: 0,
                    loyaltyDiscount: 0,
                    amountPaise: 0,
                    paymentMode: 'WALLET',
                    advanceAmount: 0,
                    grandTotalAmt: quote.grandTotalAmt,
                    codBalance: 0,
                    codFee: 0,
                    codPaymentId: '',
                    addressId: isObjectId(String(body.addressId)) ? body.addressId : null,
                    deliveryAddressSnapshot: addressSnapshot,
                })
            } catch (error) {
                if (error?.code !== 11000) throw error
                session = await CheckoutSessionModel.findOne({ receipt, userId }).lean()
                if (!session) throw error
            }
            session = session.toObject ? session.toObject() : session
        }
        if (session.paymentMode !== 'WALLET') throw new CheckoutError('This checkout is no longer valid. Please open checkout again.', 409)
        const claim = await claimSession(session, userId)
        if (claim.existing) return response.json({ message: 'Order confirmed', error: false, success: true, data: claim.existing })
        claimedSession = claim.session

        // Re-quote at finalise time: items from the session, delivery from
        // the address, wallet from the live DB balance (atomic debit in
        // finalizeOrder is the final guard against double-spend).
        const quote = await buildQuote({ userId, body: {}, addressSnapshot, session: claimedSession })
        if (quote.walletDeduction <= 0 || quote.totalAmt > 0) {
            await releaseSessionClaim(claimedSession._id)
            claimedSession = null
            return response.status(409).json({
                message: 'Wallet balance does not cover the full order total. Please pay the remaining amount online or choose Cash on Delivery.',
                error: true, success: false, code: 'WALLET_INSUFFICIENT_FULL',
                checkout: { grandTotalAmt: quote.grandTotalAmt, walletDeduction: quote.walletDeduction, remainderAmt: quote.totalAmt },
            })
        }
        const fraud = await assessOrderRisk({ userId, totalAmt: quote.grandTotalAmt, items: quote.items }).catch(() => ({ riskScore: 0, riskLevel: 'low', reasons: [] }))
        if (fraud.shouldBlock) throw new CheckoutError('This order cannot be placed. Please contact support.', 403)

        const order = await finalizeOrder({
            userId, quote, addressSnapshot,
            paymentId: 'WALLET',
            paymentStatus: 'WALLET',
            prepaidAmount: 0,
            codAmount: 0,
            codFee: 0,
            codPaymentId: '',
            razorpayOrderId: '',
            checkoutSessionId: claimedSession._id,
            fraud,
        })
        await CheckoutSessionModel.updateOne(
            { _id: claimedSession._id },
            {
                status: 'completed', orderId: order._id, paymentId: 'WALLET',
                amountPaise: 0, grandTotalAmt: quote.grandTotalAmt,
                couponCode: quote.couponCode, couponDiscount: quote.couponDiscount, couponBasisAmt: quote.couponBasisAmt,
                walletDeduction: quote.walletDeduction,
                deliveryCharge: quote.deliveryCharge, deliveryKnown: true,
                deliveryAddressSnapshot: addressSnapshot, codFee: 0, codBalance: 0,
            }
        ).catch(() => {})
        notifyOrder(order, userId).catch(() => {})
        return response.json({
            message: `Order confirmed. ₹${quote.walletDeduction} paid from your wallet.`,
            error: false, success: true, data: order,
        })
    } catch (error) {
        if (claimedSession) {
            const existing = await OrderModel.findOne({ checkoutSessionId: claimedSession._id, userId: request.userId }).catch(() => null)
            if (existing) return response.json({ message: 'Order confirmed', error: false, success: true, data: existing })
            await releaseSessionClaim(claimedSession._id)
        }
        return fail(response, error, 'Unable to place order. Please try again.')
    }
}

export async function razorpayOrderController(request, response) {
    let session = null
    try {
        const userId = request.userId
        const body = request.body || {}
        assertMagicCheckoutInputs(body)
        const userCheck = await UserModel.findById(userId).select('codRestricted isFraudBlocked name').lean()
        if (userCheck?.isFraudBlocked) {
            throw new CheckoutError('Checkout is not available for this account. Please contact support.', 403)
        }
        // codRestricted accounts may still pay online in full; the COD
        // choice itself is rejected at verification time.
        let addressSnapshot = null
        if (body.addressId && isObjectId(String(body.addressId))) {
            const addr = await AddressModel.findOne({ _id: body.addressId, userId, status: { $ne: false } }).lean()
            if (addr) {
                try { addressSnapshot = validateSnapshot(snapshotFromAddressDoc(addr, userCheck?.name)) } catch {}
            }
        }
        // Pincode-only wallet quote: customer typed a PIN in the bag but
        // has no saved address yet. Delivery is quoted server-side for
        // that PIN so the wallet remainder is exact; the full address is
        // collected in the Razorpay popup and the shipping callback
        // re-quotes if the PIN changes there. This pseudo-snapshot has
        // no address_line, so it can never become the delivery address.
        const bagPincode = cleanString(body.pincode, 10)
        const pincodeOnly = !addressSnapshot && /^[1-9]\d{5}$/.test(bagPincode)
        if (pincodeOnly) addressSnapshot = { pincode: bagPincode }
        // Magic Checkout (full online / full COD): Razorpay's order amount is the full
        // order value (merchandise after bundle discount + known delivery)
        // excluding the COD fee. If the customer changes address in the
        // popup, the shipping callback returns the new delivery charge as
        // shipping_fee; line_items_total remains merchandise-only, so
        // delivery is counted once.
        const quote = await buildQuote({ userId, body, addressSnapshot })
        const merchandiseAmt = money(Math.max(0, quote.subTotalAmt - quote.bundleDiscount))
        // Quote delivery from the selected/default address when known, so
        // bag, Razorpay order amount and popup total agree. When no
        // address is known yet the order amount is merchandise-only and
        // the Magic shipping callback adds the zone charge once as
        // shipping_fee; verification accepts either amount shape.
        const deliveryKnown = Boolean(addressSnapshot)
        const deliveryCharge = deliveryKnown ? quote.deliveryCharge : 0
        // Coupon selected in the bag is a preselection only: it is
        // quoted here for the full-wallet check, but NOT folded into
        // the Razorpay order amount. Coupons are applied inside the
        // Razorpay popup, where ALL coupons are listed — including
        // with partial wallet (coupon + partial wallet combine).
        // Money order: merchandise - coupon + delivery = grand;
        // wallet pays part of grand; Razorpay online = grand - wallet,
        // COD collect = grand - wallet + COD fee.
        const grandAfterCouponAmt = money(quote.grandTotalAmt)
        const grandTotalAmt = money(quote.preCouponTotalAmt ?? grandAfterCouponAmt)
        if (grandTotalAmt <= 0) throw new CheckoutError('Your bag total is invalid. Please review your bag.', 409)
        // Wallet applied from the bag: server-quoted from the DB balance in
        // buildQuote (client amount is only a cap, capped at grand after
        // the preselected coupon). Delivery must be quoted (saved
        // address or bag pincode) so the exact remainder Razorpay must
        // collect is known before the popup.
        let walletDeduction = money(quote.walletDeduction)
        if (requestedWalletCap(body) !== null && walletDeduction > 0 && !deliveryKnown) {
            throw new CheckoutError('Please enter your delivery pincode to use your wallet balance.', 409)
        }
        // Partial wallet leaves at least ₹1 to collect after the
        // preselected coupon so Razorpay line items + shipping fee
        // always add up exactly to the remainder.
        if (walletDeduction > 0 && grandAfterCouponAmt - walletDeduction > 0 && grandAfterCouponAmt - walletDeduction < 1) {
            walletDeduction = money(Math.max(0, grandAfterCouponAmt - 1))
        }
        const remainderAfterCouponAmt = money(Math.max(0, grandAfterCouponAmt - walletDeduction))
        if (walletDeduction > 0 && remainderAfterCouponAmt <= 0) {
            // Wallet covers everything after the selected coupon: no
            // Razorpay popup. The client places the order through the
            // wallet-place endpoint, which re-quotes coupon + wallet
            // and debits atomically (coupon honoured, usage claimed).
            return response.status(200).json({
                message: 'Wallet covers the full order total', error: false, success: true,
                data: null,
                checkout: { walletOnly: true, needsAddress: pincodeOnly, grandTotalAmt: grandAfterCouponAmt, couponCode: quote.couponCode, couponDiscount: quote.couponDiscount, walletDeduction, remainderAmt: 0, codFee: COD_FEE, deliveryCharge, merchandiseAmt, deliveryKnown },
                freeGift: quote.freeGift,
            })
        }
        // Razorpay order amount is the pre-coupon remainder: the popup
        // subtracts any coupon the customer applies there as a
        // promotion, so folding the preselected coupon in here too
        // would double-discount.
        const remainderAmt = money(Math.max(0, grandTotalAmt - walletDeduction))
        // Collectible only if the customer chooses COD in the popup:
        // remainder after wallet + COD fee.
        const codBalance = money(remainderAmt + COD_FEE)

        session = await CheckoutSessionModel.create({
            userId,
            receipt: String(new mongoose.Types.ObjectId()),
            items: quote.items,
            subTotalAmt: quote.subTotalAmt,
            bundleDiscount: quote.bundleDiscount,
            bundleOffers: quote.bundleOffers,
            deliveryCharge,
            merchandiseAmt,
            initialDeliveryCharge: deliveryCharge,
            deliveryKnown,
            razorpayOrderAmountPaise: toPaise(remainderAmt),
            // Coupon is applied in the popup, not folded in here.
            couponCode: '',
            couponDiscount: 0,
            couponBasisAmt: 0,
            preselectedCouponCode: quote.couponCode,
            discountLineAllocAmt: walletLineAllocation(walletDeduction, merchandiseAmt),
            walletDeduction,
            loyaltyPointsUsed: 0,
            loyaltyDiscount: 0,
            amountPaise: toPaise(remainderAmt),
            paymentMode: 'MAGIC',
            advanceAmount: 0,
            grandTotalAmt,
            codBalance,
            codFee: COD_FEE,
            codPaymentId: '',
            addressId: addressSnapshot && isObjectId(String(body.addressId)) ? body.addressId : null,
            deliveryAddressSnapshot: addressSnapshot || {},
        })

        // Partial wallet is folded into line items; a coupon applied
        // in the popup is subtracted by Razorpay as a promotion, so
        // the two combine without double-counting. Any wallet beyond
        // merchandise - ₹1 reduces the shipping fee in the Magic
        // shipping callback.
        const lineItems = buildRazorpayLineItems(quote.items, walletLineAllocation(walletDeduction, merchandiseAmt))
        const lineItemsTotal = lineItems.reduce((sum, item) => sum + item.offer_price * item.quantity, 0)
        const razorpayOrder = await Razorpay.orders.create({
            amount: toPaise(remainderAmt),
            currency: 'INR',
            receipt: session.receipt,
            notes: {
                session_id: String(session._id),
                user_id: String(userId),
                payment_mode: 'MAGIC',
                merchandise_total: String(merchandiseAmt),
                delivery_known: deliveryKnown ? 'yes' : 'no',
                initial_delivery_charge: String(deliveryCharge),
                grand_total_before_popup_delivery: String(grandTotalAmt),
                wallet_deduction: String(walletDeduction),
                preselected_coupon_code: quote.couponCode || '',
                cod_fee: String(COD_FEE),
                cod_balance_before_popup_delivery: String(codBalance),
            },
            line_items_total: lineItemsTotal,
            line_items: lineItems,
        })
        await CheckoutSessionModel.updateOne({ _id: session._id }, { razorpayOrderId: razorpayOrder.id })
        return response.status(200).json({
            message: 'Magic Checkout order created', error: false, success: true,
            data: razorpayOrder,
            checkout: {
                grandTotalAmt,
                preselectedCouponCode: quote.couponCode,
                preselectedCouponDiscount: quote.couponDiscount,
                walletDeduction,
                remainderAmt,
                codBalance,
                codFee: COD_FEE,
                deliveryCharge,
                merchandiseAmt,
                deliveryKnown,
                disclosure: walletDeduction > 0
                    ? `₹${walletDeduction} paid from wallet. Pay remaining ₹${remainderAmt} online, or ₹${codBalance} Cash on Delivery (including ₹${COD_FEE} COD fee). Coupons can be applied in checkout${quote.couponCode ? ` — ${quote.couponCode} selected, ₹${quote.couponDiscount} off there` : ''}.`
                    : deliveryKnown
                        ? `Pay ₹${grandTotalAmt} online in full, or ₹${codBalance} Cash on Delivery (including ₹${COD_FEE} COD fee${deliveryCharge ? ` and ₹${deliveryCharge} delivery` : ''}). Coupons can be applied in checkout${quote.couponCode ? ` — ${quote.couponCode} selected, ₹${quote.couponDiscount} off there` : ''}.`
                        : `Pay online in full, or Cash on Delivery (order total plus delivery for your PIN and ₹${COD_FEE} COD fee). Items total ₹${merchandiseAmt} excluding delivery and COD fee. Coupons can be applied in checkout.`,
            },
            freeGift: quote.freeGift,
        })
    } catch (error) {
        if (session) await CheckoutSessionModel.updateOne({ _id: session._id }, { status: 'failed' }).catch(() => {})
        return fail(response, error, 'Unable to create checkout order. Please try again.')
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

async function refundCapturedPayment({ session, payment, reason }) {
    const alreadyRefundedPaise = Number(payment?.amount_refunded || 0)
    const refundablePaise = Math.max(0, Number(payment?.amount || 0) - alreadyRefundedPaise)
    if (refundablePaise <= 0) {
        if (session?._id) await CheckoutSessionModel.updateOne({ _id: session._id }, { status: 'failed', refundStatus: 'already_refunded' }).catch(() => {})
        return { refunded: true, refundId: session?.refundId || '' }
    }
    const refund = await Razorpay.payments.refund(payment.id, {
        amount: refundablePaise,
        speed: 'normal',
        notes: {
            reason: String(reason || 'Checkout order could not be completed').slice(0, 200),
            session_id: String(session?._id || ''),
            payment_mode: 'MAGIC',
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

// Magic Checkout verification, full online OR full COD only (27 Dec 2026).
// Online: a captured non-COD payment for exactly the final grand total
// (merchandise after bundle discount + final delivery, excluding COD fee).
// COD: a Razorpay COD payment for exactly grand total + ₹20 COD fee; no
// money is captured. Anything else — including a ₹199 partial advance —
// is rejected, and a captured online payment is auto-refunded.
export async function razorpayVerifyController(request, response) {
    let claimedSession = null
    let sessionForRefund = null
    let capturedPayment = null
    let orderCreated = false
    try {
        const userId = request.userId
        const body = request.body || {}
        assertMagicCheckoutInputs(body)
        const razorpayOrderId = cleanString(body.razorpay_order_id, 128)
        const razorpayPaymentId = cleanString(body.razorpay_payment_id, 128)
        const signature = cleanString(body.razorpay_signature, 256)
        if (!/^order_[A-Za-z0-9]+$/.test(razorpayOrderId) || !/^pay_[A-Za-z0-9]+$/.test(razorpayPaymentId)) {
            throw new CheckoutError('Invalid payment details')
        }
        if (!signature || !verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, signature)) {
            throw new CheckoutError('Payment verification failed. Invalid signature.')
        }

        const existingOrder = await OrderModel.findOne({ $or: [{ paymentId: razorpayPaymentId }, { codPaymentId: razorpayPaymentId }] })
        if (existingOrder) {
            if (String(existingOrder.userId) !== String(userId)) throw new CheckoutError('Payment has already been used', 409)
            return response.json({ message: 'Order confirmed', error: false, success: true, data: existingOrder })
        }

        const [payment, razorpayOrder, paymentsResult] = await Promise.all([
            Razorpay.payments.fetch(razorpayPaymentId),
            Razorpay.orders.fetch(razorpayOrderId),
            Razorpay.orders.fetchPayments(razorpayOrderId).catch(() => ({ items: [] })),
        ])
        const payments = paymentsResult?.items || paymentsResult?.data || []
        if (!payment || payment.order_id !== razorpayOrderId || payment.currency !== 'INR') throw new CheckoutError('Payment verification failed')
        if (!razorpayOrder || razorpayOrder.id !== razorpayOrderId || razorpayOrder.currency !== 'INR') throw new CheckoutError('Payment verification failed')

        const isCod = payment.method === 'cod'
        if (isCod) {
            // Razorpay Magic COD payment status is 'pending' once the
            // COD order is placed (docs: payment.pending, order placed).
            if (!['pending', 'created', 'authorized'].includes(String(payment.status || '').toLowerCase())) {
                throw new CheckoutError('Cash on Delivery payment could not be verified', 409)
            }
        } else {
            if (payment.status !== 'captured') throw new CheckoutError('Online payment has not been captured', 409)
            // From here, any rejection refunds the captured amount instead
            // of stranding the customer.
            capturedPayment = payment
        }

        const session = await CheckoutSessionModel.findOne({ razorpayOrderId }).lean()
        sessionForRefund = session
        if (!session) throw new CheckoutError('Checkout session expired. Please contact support if money was deducted.', 409)
        if (session.paymentMode !== 'MAGIC'
            || money(session.codFee) !== COD_FEE
            || Number(session.grandTotalAmt) <= 0) {
            throw new CheckoutError('This checkout session is no longer valid. Please open checkout again.', 409)
        }
        if (String(razorpayOrder.notes?.session_id || '') !== String(session._id)) {
            throw new CheckoutError('Checkout session does not belong to this payment', 403)
        }
        if (String(razorpayOrder.notes?.user_id || '') !== String(userId)) {
            throw new CheckoutError('Checkout session does not belong to this account', 403)
        }
        const claim = await claimSession(session, userId)
        if (claim.existing) return response.json({ message: 'Order confirmed', error: false, success: true, data: claim.existing })
        claimedSession = claim.session
        sessionForRefund = claimedSession

        const popupAddresses = getPopupAddresses(razorpayOrderId)
        const addressSnapshot = await resolveAddress({ userId, addressId: body.addressId, session: claimedSession, razorpayOrder, popupAddresses })
        const quote = await buildQuote({ userId, body, addressSnapshot, session: claimedSession })
        // quote.grandTotalAmt is the full order value after the coupon
        // applied in the popup; quote.totalAmt is the payable
        // remainder after wallet (partial wallet + coupon combine).
        // preCouponTotalAmt is the same order without the coupon. All are
        // server-computed exact amounts: a customer who applied then
        // removed the coupon in the popup pays the pre-coupon total and
        // simply gets no coupon recorded (see below). Wallet is re-quoted
        // from the live balance in buildQuote, so if the balance was spent
        // elsewhere the remainder grows and the exact-amount check below
        // rejects (and refunds) instead of double-spending.
        let grandTotalAmt = money(quote.grandTotalAmt)
        let remainderAmt = money(quote.totalAmt)
        let remainderPaise = toPaise(remainderAmt)
        const preCouponPaise = toPaise(Math.max(0, (quote.preCouponTotalAmt ?? grandTotalAmt) - quote.walletDeduction))
        const merchandisePaise = toPaise(Math.max(0, quote.subTotalAmt - quote.bundleDiscount))
        const discountAllocPaise = claimedSession.discountLineAllocAmt !== undefined && claimedSession.discountLineAllocAmt !== null
            ? toPaise(claimedSession.discountLineAllocAmt)
            : toPaise(walletLineAllocation(money(quote.walletDeduction + quote.couponDiscount), fromPaise(merchandisePaise)))
        const lineItemsPaise = Math.max(0, merchandisePaise - discountAllocPaise)
        if (grandTotalAmt <= 0 || (!isCod && remainderPaise <= 0)) throw new CheckoutError('Order total is invalid. Please contact support.', 409)

        // The Razorpay order was created pre-coupon for the remainder
        // after wallet, excluding COD fee. Magic may fold popup shipping
        // and/or the promotion into order.amount, so the remainder,
        // pre-coupon remainder and line-items shapes are accepted. The
        // payment amount check below is the exact gate either way.
        const razorpayAmountPaise = Number(razorpayOrder.amount)
        const validOrderAmounts = [remainderPaise, preCouponPaise, lineItemsPaise]
        if (quote.walletDeduction <= 0) validOrderAmounts.push(merchandisePaise)
        if (isCod) validOrderAmounts.push(remainderPaise + COD_FEE_PAISE, preCouponPaise + COD_FEE_PAISE, lineItemsPaise + COD_FEE_PAISE, ...(quote.walletDeduction <= 0 ? [merchandisePaise + COD_FEE_PAISE] : []))
        if (!validOrderAmounts.includes(razorpayAmountPaise)) {
            throw new CheckoutError('Payment does not match this checkout. Please contact support.', 409)
        }
        // No second live payment may ride along (e.g. an old partial
        // advance plus COD): only this payment may be non-failed.
        const otherLivePayments = payments.filter(candidate =>
            candidate.id !== razorpayPaymentId
            && candidate.order_id === razorpayOrderId
            && !['failed', 'refunded'].includes(String(candidate.status || '').toLowerCase()))
        if (otherLivePayments.length) {
            throw new CheckoutError('Payment does not match this checkout. Please contact support.', 409)
        }

        let paymentStatus
        let prepaidAmount = 0
        let codAmount = 0
        let codFee = 0
        // Exact amount decides whether the coupon was actually used:
        // discounted total = coupon applied; pre-coupon total = coupon
        // removed/not applied, so clear it before finalizing (no claim,
        // no recorded discount). Any other amount is rejected/refunded.
        const paidPaise = Number(payment.amount)
        const couponUsed = quote.couponDiscount > 0 && paidPaise === (isCod ? remainderPaise + COD_FEE_PAISE : remainderPaise)
        if (quote.couponDiscount > 0 && !couponUsed) {
            quote.couponCode = ''
            quote.couponDiscount = 0
            quote.couponBasisAmt = 0
            quote.couponQuote = null
            quote.totalAmt = fromPaise(preCouponPaise)
            quote.grandTotalAmt = money(quote.totalAmt + quote.walletDeduction)
            grandTotalAmt = quote.grandTotalAmt
            remainderAmt = quote.totalAmt
            remainderPaise = preCouponPaise
        }
        if (isCod) {
            if (paidPaise !== remainderPaise + COD_FEE_PAISE
                || Number(razorpayOrder.amount_paid || 0) !== 0
                || !['created', 'attempted', 'placed'].includes(String(razorpayOrder.status || ''))) {
                throw new CheckoutError('Cash on Delivery amount does not match this checkout. Please contact support.', 409)
            }
            paymentStatus = 'CASH ON DELIVERY'
            codAmount = fromPaise(remainderPaise + COD_FEE_PAISE)
            codFee = COD_FEE
        } else {
            if (paidPaise !== remainderPaise
                || Number(razorpayOrder.amount_paid) !== remainderPaise
                || !['paid', 'attempted'].includes(String(razorpayOrder.status || ''))) {
                throw new CheckoutError('Online payment must be the full remaining order total. Please contact support.', 409)
            }
            paymentStatus = 'PAID'
            prepaidAmount = remainderAmt
        }

        const userCheck = await UserModel.findById(userId).select('name email mobile codRestricted isFraudBlocked').lean()
        if (userCheck?.isFraudBlocked || (isCod && userCheck?.codRestricted)) {
            throw new CheckoutError(isCod
                ? 'Cash on Delivery is not available for this account. Please pay online in full.'
                : 'This order cannot be placed. Please contact support.', 403)
        }
        const fraud = await assessOrderRisk({ userId, totalAmt: grandTotalAmt, items: quote.items }).catch(() => ({ riskScore: 0, riskLevel: 'low', reasons: [] }))
        if (fraud.shouldBlock) {
            throw new CheckoutError('This order cannot be placed. Please contact support.', 403)
        }

        const order = await finalizeOrder({
            userId, quote, addressSnapshot,
            paymentId: razorpayPaymentId,
            paymentStatus,
            prepaidAmount,
            codAmount,
            codFee,
            codPaymentId: isCod ? razorpayPaymentId : '',
            razorpayOrderId,
            checkoutSessionId: claimedSession._id,
            fraud,
        })
        orderCreated = true
        await CheckoutSessionModel.updateOne(
            { _id: claimedSession._id },
            {
                status: 'completed', orderId: order._id, paymentId: razorpayPaymentId,
                amountPaise: remainderPaise,
                merchandiseAmt: fromPaise(merchandisePaise),
                deliveryCharge: quote.deliveryCharge, deliveryKnown: true, grandTotalAmt,
                codBalance: fromPaise(remainderPaise + COD_FEE_PAISE),
                couponCode: quote.couponCode, couponDiscount: quote.couponDiscount, couponBasisAmt: quote.couponBasisAmt, walletDeduction: quote.walletDeduction,
                loyaltyPointsUsed: 0, loyaltyDiscount: 0,
                deliveryAddressSnapshot: addressSnapshot, codFee,
                codPaymentId: isCod ? razorpayPaymentId : '',
            }
        ).catch(() => {})
        notifyOrder(order, userId, { codVerification: isCod }).catch(() => {})
        return response.json({
            message: isCod
                ? `Order confirmed. ₹${codAmount} payable on delivery (including ₹${COD_FEE} COD fee).`
                : `Order confirmed. ₹${remainderAmt} paid online${quote.walletDeduction > 0 ? ` and ₹${quote.walletDeduction} from wallet` : ''}.`,
            error: false, success: true, data: order,
        })
    } catch (error) {
        if (capturedPayment && !orderCreated) {
            const concurrentOrder = await OrderModel.findOne({ paymentId: capturedPayment.id }).catch(() => null)
            if (concurrentOrder && String(concurrentOrder.userId) === String(request.userId)) {
                return response.json({ message: 'Order confirmed', error: false, success: true, data: concurrentOrder })
            }
            // Another verify request owns the session claim. Do not refund
            // from this duplicate request while it is still finalizing;
            // the owning request either creates the order or refunds.
            if (!claimedSession && sessionForRefund?._id) {
                const freshSession = await CheckoutSessionModel.findById(sessionForRefund._id).select('status orderId').lean().catch(() => null)
                if (freshSession?.status === 'processing') {
                    alertPaymentFailure(error, request.body)
                    return fail(response, new CheckoutError('This checkout is already being processed. Please refresh your orders.', 409), 'Payment verification failed. Please contact support if money was deducted.')
                }
            }
        }
        if (capturedPayment && !orderCreated) {
            try {
                const refund = await refundCapturedPayment({
                    session: claimedSession || sessionForRefund,
                    payment: capturedPayment,
                    reason: error instanceof CheckoutError ? error.message : 'Checkout order could not be completed',
                })
                sendAdminAlert({
                    title: 'Captured payment auto-refunded',
                    message: `A captured online payment was refunded because the order could not be completed. Refund: ${refund.refundId || 'already refunded'}`,
                    link: '/dashboard/admin-orders', type: 'warning',
                }).catch(() => {})
                if (error instanceof CheckoutError && !/refund/i.test(error.message)) {
                    error = new CheckoutError(`${error.message} Your refund has been initiated.`, error.status)
                }
            } catch {
                const refundSession = claimedSession || sessionForRefund
                if (refundSession) {
                    await CheckoutSessionModel.updateOne(
                        { _id: refundSession._id },
                        { status: 'failed', refundStatus: 'pending_manual_review' }
                    ).catch(() => {})
                }
                sendAdminAlert({
                    title: 'Payment refund needs manual review',
                    message: 'A captured online payment could not be auto-refunded after checkout failure. Please refund it manually in Razorpay.',
                    link: '/dashboard/admin-orders', type: 'error',
                }).catch(() => {})
                error = new CheckoutError('Order could not be completed and the refund needs manual review. Please contact support.', 502)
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
        prepaidRefund = money(Math.max(0, order.totalAmt || 0))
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
    // Razorpay refund is only INITIATED here; bank completion arrives via
    // refund.processed webhook. Wallet-only refunds complete instantly.
    order.cancellationRefundStatus = refundFailed ? 'pending_manual_review'
        : razorpayRefundInitiated ? 'initiated' : 'completed'
    order.refundStatus = order.cancellationRefundStatus
    if (walletRefunded > 0 || razorpayRefundInitiated) order.refundInitiatedAt = new Date()
    if (!razorpayRefundInitiated && !refundFailed && walletRefunded > 0) order.refundCompletedAt = new Date()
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
                html: premiumEmail({
                    title: 'Order Cancelled',
                    greeting: `Namaste ${name || ''},`,
                    intro: `Your order ${order.orderId} has been cancelled.${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
                    items: order.items || [],
                    rows: [
                        ['Order ID', order.orderId, true],
                        ['Status', 'Cancelled', true],
                        ...(walletRefunded > 0 ? [['Refunded to wallet', `₹${walletRefunded}`, true]] : []),
                        ...(razorpayRefunded > 0 ? [['Online refund initiated', `₹${razorpayRefunded}`, true]] : []),
                        ...(refundFailed ? [['Refund', 'Under review — support will process it']] : []),
                    ],
                    note: razorpayRefunded > 0
                        ? 'Online refund will reflect in your bank/UPI in 5–7 business days. Wallet refund is available immediately.'
                        : 'Any refund due will be processed to the original payment method / wallet.',
                    orderId: order.orderId,
                }),
            }).then(result => {
                if (!result?.ok) console.error(`[order-cancel] customer email failed for ${order.orderId}: ${result?.error || 'unknown'}`)
            }).catch(error => console.error(`[order-cancel] customer email failed for ${order.orderId}: ${error?.message || error}`))
        }
        // Admin premium email + Telegram/bell for EVERY cancellation —
        // customer or admin. This was missing: cancelOrderInternal never
        // alerted admin, so customer cancellations were silent.
        notifyAdminOrderEvent({
            event: 'Order Cancelled',
            order,
            customer: { name, phone: mobile, email: user?.email },
            reason: cleanReason,
            cancelledBy: admin ? 'admin' : 'customer',
            refund: {
                amount: money(walletRefunded + razorpayRefunded),
                walletAmount: walletRefunded,
                onlineAmount: razorpayRefunded,
                method: razorpayRefunded > 0 && walletRefunded > 0 ? 'Wallet + Razorpay (original payment method)'
                    : razorpayRefunded > 0 ? 'Razorpay (original payment method)'
                    : walletRefunded > 0 ? 'Wallet' : '',
                status: refundFailed ? 'Needs manual review' : razorpayRefundInitiated ? 'Initiated — bank 5-7 working days' : 'Completed (wallet)',
                failed: refundFailed,
            },
        })
    } catch (error) {
        console.error(`[order-cancel] notification failed for ${order.orderId}: ${error?.message || error}`)
    }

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
