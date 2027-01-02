import mongoose from "mongoose";

const orderSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.ObjectId,
        ref: 'User'
    },
    orderId: {
        type: String,
        required: [true, "Provide orderId"],
        unique: true
    },
    items: [
        {
            productId: {
                type: mongoose.Schema.ObjectId,
                ref: "product"
            },
            product_details: {
                name: String,
                image: Array,
                discount: Number,
            },
            variant: {
                name: { type: String, default: '' },
                image: { type: String, default: '' },
            },
            quantity: {
                type: Number,
                default: 1
            },
            price: {
                type: Number,
                default: 0,
                min: 0
            },
            offerPrice: { type: Number, default: 0, min: 0 },
            bundleId: { type: mongoose.Schema.ObjectId, ref: 'Bundle', default: null },
            bundleName: { type: String, default: '' },
            bundleDiscountAllocated: { type: Number, default: 0, min: 0 },
            stockReserved: { type: Boolean, default: false },
            isFreeGift: {
                type: Boolean,
                default: false
            }
        }
    ],
    paymentId: {
        type: String,
        default: ""
    },
    payment_status: {
        type: String,
        default: ""
    },
    delivery_address: {
        type: mongoose.Schema.ObjectId,
        ref: 'address'
    },
    delivery_address_snapshot: {
        name:         { type: String, default: '' },
        mobile:       { type: String, default: '' },
        address_line: { type: String, default: '' },
        city:         { type: String, default: '' },
        state:        { type: String, default: '' },
        pincode:      { type: String, default: '' },
        country:      { type: String, default: '' },
        landmark:     { type: String, default: '' },
    },
    subTotalAmt: {
        type: Number,
        default: 0
    },
    deliveryCharge: {
        type: Number,
        default: 0
    },
    totalAmt: {
        type: Number,
        default: 0
    },
    discountAmt: {
        type: Number,
        default: 0
    },
    bundleDiscount: {
        type: Number,
        default: 0,
        min: 0
    },
    bundleOffers: {
        type: Array,
        default: []
    },
    couponCode: {
        type: String,
        default: ""
    },
    couponDiscount: {
        type: Number,
        default: 0
    },
    walletDeduction: {
        type: Number,
        default: 0
    },
    loyaltyPointsUsed: {
        type: Number,
        default: 0
    },
    loyaltyDiscount: {
        type: Number,
        default: 0
    },
    orderStatus: {
        type: String,
        enum: ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'],
        default: 'Pending'
    },
    invoice_receipt: {
        type: String,
        default: ""
    },
    shiprocketOrderId: {
        type: String,
        default: ""
    },
    shipmentId: {
        type: String,
        default: ""
    },
    awbCode: {
        type: String,
        default: ""
    },
    // Courier choice: shiprocket | delhivery | bluedart ('' = not shipped yet)
    courierProvider: {
        type: String,
        default: ""
    },
    courierName: {
        type: String,
        default: ""
    },
    courierOrderId: {
        type: String,
        default: ""
    },
    deliveredAt: {
        type: Date,
        default: null
    },
    loyaltyPointsPending: {
        type: Number,
        default: 0
    },
    loyaltyPointsProcessed: {
        type: Boolean,
        default: false
    },
    reviewRequested: {
        type: Boolean,
        default: false
    },
    // Partial COD fields
    prepaidAmount: {
        type: Number,
        default: 0
    },
    codAmount: {
        type: Number,
        default: 0
    },
    partialCodPercent: {
        type: Number,
        default: 0
    },
    razorpayOrderId: {
        type: String,
        default: ""
    },
    codPaymentId: {
        type: String,
        default: ""
    },
    codFee: {
        type: Number,
        default: 0,
        min: 0
    },
    checkoutSessionId: {
        type: mongoose.Schema.ObjectId,
        ref: 'checkoutSession',
        default: null
    },
    refundedAmount: { type: Number, default: 0, min: 0 },
    refundIds: { type: [String], default: [] },
    cancellationRefundStatus: { type: String, default: '' },
    refundStatus: { type: String, default: '' },
    refundInitiatedAt: { type: Date, default: null },
    refundCompletedAt: { type: Date, default: null },
    cancellationReason: { type: String, default: '', maxlength: 500 },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: String, default: '' }
}, {
    timestamps: true
})

orderSchema.index({ userId: 1, createdAt: -1 })
orderSchema.index({ orderStatus: 1 })
orderSchema.index({ orderId: 1 })
orderSchema.index({ paymentId: 1 }, { unique: true, partialFilterExpression: { paymentId: { $type: 'string', $gt: '', $nin: ['WALLET'] } } })
orderSchema.index({ razorpayOrderId: 1 }, { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string', $gt: '' } } })
orderSchema.index({ checkoutSessionId: 1 }, { unique: true, partialFilterExpression: { checkoutSessionId: { $type: 'objectId' } } })

const OrderModel = mongoose.model('order', orderSchema)

export default OrderModel
