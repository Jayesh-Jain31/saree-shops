import AuditLogModel from '../models/auditLog.model.js'
import UserModel from '../models/user.model.js'
import { cleanString, isObjectId } from './security.js'

const SECRET_KEY = /(pass(word)?|token|secret|otp|authorization|cookie|api[_-]?key|refresh|credential|signature|private)/i

// Deep-copy metadata while dropping secret-like keys and bounding size, so an
// audit entry can never become a place where credentials are stored.
export function sanitizeAuditMetadata(value, depth = 0) {
    if (value === null || value === undefined) return value ?? null
    if (typeof value === 'number' || typeof value === 'boolean') return value
    if (typeof value === 'string') return value.slice(0, 500)
    if (value instanceof Date) return value.toISOString()
    if (depth >= 3) return '[truncated]'
    if (Array.isArray(value)) return value.slice(0, 20).map(item => sanitizeAuditMetadata(item, depth + 1))
    if (typeof value === 'object') {
        const out = {}
        for (const [key, entry] of Object.entries(value).slice(0, 30)) {
            if (SECRET_KEY.test(key)) continue
            out[String(key).slice(0, 80)] = sanitizeAuditMetadata(entry, depth + 1)
        }
        return out
    }
    return String(value).slice(0, 200)
}

/**
 * Record an admin action. Never throws: auditing must not break the action
 * it describes. Accepts either an options object or positional fields:
 *   logAdminAction(req, 'order.status', { entityType, entityId, summary, metadata })
 *   logAdminAction(req, 'order.status', 'order', orderId, 'summary', { ... })
 */
export async function logAdminAction(req, action, entityTypeOrOptions = {}, entityId = '', summary = '', metadata = {}) {
    try {
        const options = (entityTypeOrOptions && typeof entityTypeOrOptions === 'object' && !Array.isArray(entityTypeOrOptions))
            ? entityTypeOrOptions
            : { entityType: entityTypeOrOptions, entityId, summary, metadata }
        const adminId = isObjectId(String(req?.userId || '')) ? req.userId : null
        let adminEmail = cleanString(req?.adminEmail || req?.user?.email, 254).toLowerCase()
        if (!adminEmail && adminId) {
            const admin = await UserModel.findById(adminId).select('email').lean().catch(() => null)
            adminEmail = cleanString(admin?.email, 254).toLowerCase()
        }
        const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim()
        await AuditLogModel.create({
            adminId,
            adminEmail,
            action: cleanString(action, 80) || 'admin.action',
            entityType: cleanString(options.entityType, 60),
            entityId: cleanString(String(options.entityId ?? ''), 120),
            summary: cleanString(options.summary, 500),
            metadata: sanitizeAuditMetadata(options.metadata || {}),
            ip: cleanString(forwarded || req?.ip || req?.socket?.remoteAddress, 64),
            userAgent: cleanString(req?.headers?.['user-agent'], 300),
        })
        return { ok: true }
    } catch {
        return { ok: false }
    }
}

export default logAdminAction
