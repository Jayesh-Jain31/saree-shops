import jwt from 'jsonwebtoken'
import { isObjectId } from '../utils/security.js'

const auth = async (request, response, next) => {
    try {
        const bearer = request?.headers?.authorization
        const token = request.cookies?.accessToken || (typeof bearer === 'string' && bearer.startsWith('Bearer ') ? bearer.slice(7) : '')
        if (!token || typeof token !== 'string' || token.length > 4096) {
            return response.status(401).json({ message: 'Please login to continue', error: true, success: false })
        }
        const secret = process.env.ACCESS_TOKEN_SECRET_KEY || process.env.SECRET_KEY_ACCESS_TOKEN
        if (!secret) return response.status(500).json({ message: 'Authentication is temporarily unavailable', error: true, success: false })
        const decode = jwt.verify(token, secret)
        // Old access tokens had no purpose; every non-access purpose is rejected.
        if (!decode || (decode.purpose && decode.purpose !== 'access') || !isObjectId(String(decode.id || ''))) {
            return response.status(401).json({ message: 'Please login to continue', error: true, success: false })
        }
        request.userId = String(decode.id)
        return next()
    } catch {
        return response.status(401).json({ message: 'Please login to continue', error: true, success: false })
    }
}

export default auth
