import mongoose from 'mongoose'

const auditLogSchema = new mongoose.Schema({
    adminId: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
        index: true,
    },
    adminEmail: { type: String, default: '', maxlength: 254 },
    action: { type: String, required: true, maxlength: 80, index: true },
    entityType: { type: String, default: '', maxlength: 60, index: true },
    entityId: { type: String, default: '', maxlength: 120, index: true },
    summary: { type: String, default: '', maxlength: 500 },
    metadata: { type: Object, default: {} },
    ip: { type: String, default: '', maxlength: 64 },
    userAgent: { type: String, default: '', maxlength: 300 },
}, { timestamps: { createdAt: true, updatedAt: false } })

auditLogSchema.index({ createdAt: -1 })
auditLogSchema.index({ action: 1, createdAt: -1 })
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 })

const AuditLogModel = mongoose.model('AuditLog', auditLogSchema)
export default AuditLogModel
