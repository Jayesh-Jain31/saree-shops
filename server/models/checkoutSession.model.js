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
    // Delivery arithmetic is tracked in three stages so Magic shipping
    // cannot double-count it: merchandiseAmt (line items after bundle
    // discount), initialDeliveryCharge quoted from the selected/default
    // address at order creation (deliveryKnown=false when no address was
    // known yet), and deliveryCharge/grandTotalAmt updated to the final
    // popup address by the shipping callback.
    merchandiseAmt: { type: Number, default: 0, min: 0 },
    initialDeliveryCharge: { type: Number, default: 0, min: 0 },
    deliveryKnown: { type: Boolean, default: false },
    // Amount the Razorpay order was created with. amountPaise tracks the
    // final grand total; this preserves the created amount because Magic
    // may or may not fold the popup shipping_fee into order.amount.
    razorpayOrderAmountPaise: { type: Number, default: 0, min: 0 },
    couponCode: { type: String, default: '' },
    couponDiscount: { type: Number, default: 0, min: 0 },
    couponBasisAmt: { type: Number, default: 0, min: 0 },
    walletDeduction: { type: Number, default: 0, min: 0 },
    loyaltyPointsUsed: { type: Number, default: 0, min: 0 },
    loyaltyDiscount: { type: Number, default: 0, min: 0 },
    amountPaise: { type: Number, default: 0, min: 0 },
    // Razorpay Magic Checkout, full online or full COD only.
    // amountPaise/grandTotalAmt are the full order value excluding the
    // COD fee; codBalance is grandTotalAmt + codFee, collected on
    // delivery only when the customer chooses COD. PARTIAL_COD remains
    // in the enum so pre-27-Dec sessions stay readable; new sessions
    // are always MAGIC and partial sessions are rejected at verify.
    paymentMode: { type: String, enum: ['MAGIC', 'PARTIAL_COD'], default: 'MAGIC', index: true },
    advanceAmount: { type: Number, default: 0, min: 0 },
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
