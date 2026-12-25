import UserModel from '../models/user.model.js'
import { isObjectId } from '../utils/security.js'

export const admin = async (request, response, next) => {
    try {
        if (!isObjectId(String(request.userId || ''))) {
            return response.status(403).json({ message: 'Permission denied', error: true, success: false })
        }
        const user = await UserModel.findById(request.userId).select('role status').lean()
        if (!user || user.role !== 'ADMIN' || user.status !== 'Active') {
            return response.status(403).json({ message: 'Permission denied', error: true, success: false })
        }
        return next()
    } catch {
        return response.status(403).json({ message: 'Permission denied', error: true, success: false })
    }
}
