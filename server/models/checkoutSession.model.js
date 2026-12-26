import mongoose from 'mongoose'

const checkoutSessionSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.ObjectId, ref: 'User', required: true, index: true },
    receipt: { type: String, required: true, unique: true },
    razorpayOrderId: { type: String, default: null },
    status: {
        type: String,
        enum: ['pending', 'processing', 'completed', 'failed', 'expired'],
        default: 'pending',
        index: true,
    },
    items: { type: Array, default: [] },
    subTotalAmt: { type: Number, default: 0, min: 0 },
    bundleDiscount: { type: Number, default: 0, min: 0 },
    bundleOffers: { type: Array, default: [] },
    deliveryCharge: { type: Number, default: 0, min: 0 },
    couponCode: { type: String, default: '' },
    couponDiscount: { type: Number, default: 0, min: 0 },
    couponBasisAmt: { type: Number, default: 0, min: 0 },
    walletDeduction: { type: Number, default: 0, min: 0 },
    loyaltyPointsUsed: { type: Number, default: 0, min: 0 },
    loyaltyDiscount: { type: Number, default: 0, min: 0 },
    amountPaise: { type: Number, default: 0, min: 0 },
    // Native Razorpay Magic Partial COD: amountPaise/grandTotalAmt are the
    // full order value excluding the COD fee. Razorpay captures only the
    // advance; codBalance is amount_due + codFee, collected on delivery.
    paymentMode: { type: String, enum: ['PARTIAL_COD'], default: 'PARTIAL_COD', index: true },
    advanceAmount: { type: Number, default: 199, min: 0 },
    grandTotalAmt: { type: Number, default: 0, min: 0 },
    codBalance: { type: Number, default: 0, min: 0 },
    codPaymentId: { type: String, default: '' },
    refundId: { type: String, default: '' },
    refundStatus: { type: String, default: '' },
    addressId: { type: mongoose.Schema.ObjectId, ref: 'address', default: null },
    deliveryAddressSnapshot: { type: Object, default: {} },
    popupAddresses: { type: Array, default: [] },
    codFee: { type: Number, default: 0, min: 0 },
    orderId: { type: mongoose.Schema.ObjectId, ref: 'order', default: null },
    paymentId: { type: String, default: '' },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 2 * 60 * 60 * 1000) },
}, { timestamps: true })

checkoutSessionSchema.index(
    { razorpayOrderId: 1 },
    { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string', $gt: '' } } }
)

const CheckoutSessionModel = mongoose.model('checkoutSession', checkoutSessionSchema)
export default CheckoutSessionModel
