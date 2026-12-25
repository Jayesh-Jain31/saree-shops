import UserModel from '../models/user.model.js'
import { isAccountActive, isObjectId } from '../utils/security.js'

export const admin = async (request, response, next) => {
    try {
        if (!isObjectId(String(request.userId || ''))) {
            return response.status(403).json({ message: 'Permission denied', error: true, success: false })
        }
        const user = await UserModel.findById(request.userId).select('role status').lean()
        // Same status compatibility as login/refresh: missing or
        // non-canonical "active" spellings pass; Inactive/Suspended (any
        // spelling) are blocked. Role casing is likewise normalised.
        const role = typeof user?.role === 'string' ? user.role.trim().toUpperCase() : ''
        if (!user || role !== 'ADMIN' || !isAccountActive(user.status)) {
            return response.status(403).json({ message: 'Permission denied', error: true, success: false })
        }
        return next()
    } catch {
        return response.status(403).json({ message: 'Permission denied', error: true, success: false })
    }
}
