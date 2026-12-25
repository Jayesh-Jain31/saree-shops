import UserModel from '../models/user.model.js'
import jwt from 'jsonwebtoken'
import crypto from 'crypto'
import { hashToken } from './security.js'

const genertedRefreshToken = async (userId) => {
    const secret = process.env.REFRESH_TOKEN_SECRET_KEY
        || process.env.SECRET_KEY_REFRESH_TOKEN
        || process.env.ACCESS_TOKEN_SECRET_KEY
        || process.env.SECRET_KEY_ACCESS_TOKEN
    const token = jwt.sign(
        { id: String(userId), purpose: 'refresh', jti: crypto.randomUUID() },
        secret,
        { expiresIn: '7d' }
    )
    await UserModel.updateOne({ _id: userId }, { refresh_token: hashToken(token) })
    return token
}

export default genertedRefreshToken
