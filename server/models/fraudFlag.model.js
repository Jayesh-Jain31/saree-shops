import mongoose from 'mongoose'

const fraudFlagSchema = new mongoose.Schema({
    type: {
        type: String,
        enum: ['order', 'user'],
        required: true
    },
    orderId: {
        type: mongoose.Schema.ObjectId,
        ref: 'order',
        default: null
    },
    userId: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true
    },
    riskScore: {
        type: Number,
        default: 0,
        min: 0,
        max: 100
    },
    riskLevel: {
        type: String,
        enum: ['low', 'medium', 'high', 'critical'],
        default: 'low'
    },
    reasons: [{ type: String }],
    status: {
        type: String,
        enum: ['flagged', 'cleared', 'blocked'],
        default: 'flagged'
    },
    snapshot: {
        type: Object,
        default: {}
    },
    reviewedBy: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null
    },
    reviewNote: {
        type: String,
        default: '',
        maxlength: 500
    },
    reviewedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true })

fraudFlagSchema.index({ status: 1, riskScore: -1, createdAt: -1 })
fraudFlagSchema.index({ userId: 1, type: 1, status: 1 })
fraudFlagSchema.index({ orderId: 1 })

const FraudFlagModel = mongoose.model('FraudFlag', fraudFlagSchema)
export default FraudFlagModel
