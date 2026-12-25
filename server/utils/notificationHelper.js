import NotificationModel from '../models/notification.model.js'
import UserModel from '../models/user.model.js'

const TYPES = ['success', 'info', 'warning', 'error']

export const createNotification = async (userId, message, type = 'info', link = '') => {
    try {
        const recipientId = userId?._id || userId
        if (!recipientId || !message) return false
        await NotificationModel.create({
            userId: recipientId,
            message: String(message).slice(0, 500),
            type: TYPES.includes(type) ? type : 'info',
            link: String(link || '').slice(0, 300),
        })
        return true
    } catch (err) {
        console.error('[Notification] Failed to create:', err.message)
        return false
    }
}

// Bell notification for every active admin. Returns how many were created;
// never throws, so alerting can never fail the action that triggered it.
export const createAdminNotifications = async (message, type = 'info', link = '') => {
    try {
        const admins = await UserModel.find({ role: 'ADMIN', status: 'Active' }).select('_id').limit(20).lean()
        const results = await Promise.all(admins.map(admin => createNotification(admin._id, message, type, link)))
        return results.filter(Boolean).length
    } catch {
        return 0
    }
}
