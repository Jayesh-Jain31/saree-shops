import sendEmail from '../config/sendEmail.js'
import UserModel from '../models/user.model.js'
import bcryptjs from 'bcryptjs'
import verifyEmailTemplate from '../utils/verifyEmailTemplate.js'
import generatedAccessToken from '../utils/generatedAccessToken.js'
import genertedRefreshToken from '../utils/generatedRefreshToken.js'
import uploadImageClodinary from '../utils/uploadImageClodinary.js'
import generatedOtp from '../utils/generatedOtp.js'
import forgotPasswordTemplate from '../utils/forgotPasswordTemplate.js'
import jwt from 'jsonwebtoken'
import crypto from 'crypto'
import { cleanEmail, cleanString, escapeRegExp, genericServerError, hashToken, isAccountActive, isObjectId, isValidEmail, safeEqual } from '../utils/security.js'

const cookieOptions = { httpOnly: true, secure: true, sameSite: 'None', path: '/' }
const accessSecret = () => process.env.ACCESS_TOKEN_SECRET_KEY || process.env.SECRET_KEY_ACCESS_TOKEN
const refreshSecret = () => process.env.REFRESH_TOKEN_SECRET_KEY || process.env.SECRET_KEY_REFRESH_TOKEN || accessSecret()

// Legacy accounts may store a mixed-case email while cleanEmail()
// lower-cases every incoming address. Prefer an exact match, then fall
// back to an anchored, escaped case-insensitive match so the owner can
// still sign in without weakening the lookup into a pattern search.
const emailRegex = (email) => new RegExp(`^${escapeRegExp(email)}$`, 'i')
async function findUserByEmail(email) {
    return await UserModel.findOne({ email }) || await UserModel.findOne({ email: emailRegex(email) })
}
async function emailExists(email, excludeUserId) {
    const filter = excludeUserId ? { _id: { $ne: excludeUserId } } : {}
    return !!(await UserModel.exists({ ...filter, email }) || await UserModel.exists({ ...filter, email: emailRegex(email) }))
}

function generateReferralCode(name) {
    const base = cleanString(name, 40).replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 4) || 'USER'
    return `${base}${crypto.randomBytes(3).toString('hex').toUpperCase()}`
}

export async function registerUserController(request, response) {
    try {
        const name = cleanString(request.body?.name, 100)
        const email = cleanEmail(request.body?.email)
        const password = typeof request.body?.password === 'string' ? request.body.password : ''
        const friendRef = cleanString(request.body?.referralCode, 32).toUpperCase()
        if (!name || !isValidEmail(email) || password.length < 6 || password.length > 128) {
            return response.status(400).json({ message: 'Provide a valid name, email and password of at least 6 characters', error: true, success: false })
        }
        if (await emailExists(email)) {
            return response.status(409).json({ message: 'An account with this email already exists', error: true, success: false })
        }
        const hashPassword = await bcryptjs.hash(password, 12)
        const referrerUser = friendRef ? await UserModel.findOne({ referralCode: friendRef }).select('_id').lean() : null
        let referralCode = generateReferralCode(name)
        for (let attempts = 0; attempts < 5 && await UserModel.exists({ referralCode }); attempts++) referralCode = generateReferralCode(name)
        const verifyToken = crypto.randomBytes(32).toString('base64url')
        const save = await new UserModel({
            name, email, password: hashPassword, referralCode,
            referredBy: referrerUser?._id || null,
            email_verify_token_hash: hashToken(verifyToken),
            email_verify_expiry: new Date(Date.now() + 24 * 60 * 60 * 1000),
        }).save()
        const frontendUrl = (process.env.FRONTEND_URL || 'https://saree-shops-iota.vercel.app').replace(/\/$/, '')
        sendEmail({ sendTo: email, subject: 'Welcome to Akshara Collection — verify your email', html: verifyEmailTemplate({ name, url: `${frontendUrl}/verify-email?code=${encodeURIComponent(verifyToken)}` }) }).catch(() => {})
        return response.json({ message: 'User registered successfully', error: false, success: true, data: { _id: save._id, name: save.name, email: save.email } })
    } catch { return genericServerError(response, 'Unable to register. Please try again.') }
}

export async function verifyEmailController(request, response) {
    try {
        const code = cleanString(request.body?.code, 256)
        if (!code) return response.status(400).json({ message: 'Invalid or expired verification code', error: true, success: false })
        const user = await UserModel.findOneAndUpdate(
            { email_verify_token_hash: hashToken(code), email_verify_expiry: { $gt: new Date() } },
            { verify_email: true, email_verify_token_hash: '', email_verify_expiry: null },
            { new: true }
        ).select('_id').lean()
        if (!user) return response.status(400).json({ message: 'Invalid or expired verification code', error: true, success: false })
        return response.json({ message: 'Email verified successfully', success: true, error: false })
    } catch { return genericServerError(response, 'Unable to verify email. Please try again.') }
}

export async function loginController(request, response) {
    try {
        const email = cleanEmail(request.body?.email)
        const password = typeof request.body?.password === 'string' ? request.body.password : ''
        if (!isValidEmail(email) || !password || password.length > 128) return response.status(400).json({ message: 'Invalid email or password', error: true, success: false })
        const user = await findUserByEmail(email)
        const passwordOk = user?.password ? await bcryptjs.compare(password, user.password) : false
        if (!user || !isAccountActive(user.status) || !passwordOk) return response.status(401).json({ message: 'Invalid email or password', error: true, success: false })
        const accesstoken = await generatedAccessToken(user._id)
        const refreshToken = await genertedRefreshToken(user._id)
        await UserModel.updateOne({ _id: user._id }, { last_login_date: new Date() })
        response.cookie('accessToken', accesstoken, cookieOptions)
        response.cookie('refreshToken', refreshToken, cookieOptions)
        return response.json({ message: 'Login successfully', error: false, success: true, data: { accesstoken, refreshToken } })
    } catch { return genericServerError(response, 'Unable to login. Please try again.') }
}

export async function logoutController(request, response) {
    try {
        response.clearCookie('accessToken', cookieOptions)
        response.clearCookie('refreshToken', cookieOptions)
        if (isObjectId(String(request.userId || ''))) await UserModel.updateOne({ _id: request.userId }, { refresh_token: '' })
        return response.json({ message: 'Logout successfully', error: false, success: true })
    } catch { return genericServerError(response, 'Unable to logout. Please try again.') }
}

export async function uploadAvatar(request, response) {
    try {
        if (!request.file) return response.status(400).json({ message: 'Please choose an image', error: true, success: false })
        const upload = await uploadImageClodinary(request.file)
        const avatar = String(upload?.secure_url || upload?.url || '').replace(/^http:\/\//i, 'https://')
        if (!avatar) return genericServerError(response, 'Unable to upload profile image')
        await UserModel.updateOne({ _id: request.userId }, { avatar })
        return response.json({ message: 'Profile image updated', success: true, error: false, data: { _id: request.userId, avatar } })
    } catch { return genericServerError(response, 'Unable to upload profile image') }
}

export async function updateUserDetails(request, response) {
    try {
        const userId = request.userId
        const name = request.body?.name === undefined ? undefined : cleanString(request.body.name, 100)
        const email = request.body?.email === undefined ? undefined : cleanEmail(request.body.email)
        const mobileRaw = request.body?.mobile
        const mobile = mobileRaw === undefined || mobileRaw === '' || mobileRaw === null ? undefined : String(mobileRaw).replace(/\D/g, '').slice(-10)
        const password = typeof request.body?.password === 'string' && request.body.password ? request.body.password : ''
        const currentPassword = typeof request.body?.currentPassword === 'string' ? request.body.currentPassword : ''
        if (name !== undefined && !name) return response.status(400).json({ message: 'Name is required', error: true, success: false })
        if (email !== undefined && !isValidEmail(email)) return response.status(400).json({ message: 'Enter a valid email', error: true, success: false })
        if (mobile !== undefined && !/^[6-9]\d{9}$/.test(mobile)) return response.status(400).json({ message: 'Enter a valid 10-digit mobile number', error: true, success: false })
        if (password && (password.length < 6 || password.length > 128)) return response.status(400).json({ message: 'Password must be at least 6 characters', error: true, success: false })
        const user = await UserModel.findById(userId)
        if (!user) return response.status(404).json({ message: 'User not found', error: true, success: false })
        const sensitiveChange = password || (email && email !== cleanEmail(user.email))
        if (sensitiveChange && (!user.password || !currentPassword || !(await bcryptjs.compare(currentPassword, user.password)))) {
            return response.status(400).json({ message: 'Enter your current password to make this change', error: true, success: false })
        }
        if (email && email !== cleanEmail(user.email) && await emailExists(email, userId)) return response.status(409).json({ message: 'An account with this email already exists', error: true, success: false })
        const update = {
            ...(name !== undefined && { name }),
            ...(email !== undefined && { email, verify_email: email === cleanEmail(user.email) ? user.verify_email : false }),
            ...(mobile !== undefined && { mobile: Number(mobile) }),
            ...(password && { password: await bcryptjs.hash(password, 12), refresh_token: '' }),
        }
        await UserModel.updateOne({ _id: userId }, update)
        if (password) { response.clearCookie('accessToken', cookieOptions); response.clearCookie('refreshToken', cookieOptions) }
        return response.json({ message: password ? 'Password updated. Please login again.' : 'Updated successfully', error: false, success: true })
    } catch { return genericServerError(response, 'Unable to update profile. Please try again.') }
}

export async function forgotPasswordController(request, response) {
    const generic = { message: 'If an account exists for this email, an OTP has been sent.', error: false, success: true }
    try {
        const email = cleanEmail(request.body?.email)
        if (!isValidEmail(email)) return response.json(generic)
        const user = await findUserByEmail(email)
        if (!user || !isAccountActive(user.status)) return response.json(generic)
        if (user.forgot_password_last_sent_at && Date.now() - new Date(user.forgot_password_last_sent_at).getTime() < 60 * 1000) return response.json(generic)
        const otp = generatedOtp()
        await UserModel.updateOne({ _id: user._id }, {
            forgot_password_otp: hashToken(otp),
            forgot_password_expiry: new Date(Date.now() + 15 * 60 * 1000),
            forgot_password_attempts: 0,
            forgot_password_last_sent_at: new Date(),
        })
        sendEmail({ sendTo: email, subject: 'Reset your Akshara Collection password', html: forgotPasswordTemplate({ name: user.name, otp }) }).catch(() => {})
        return response.json(generic)
    } catch { return response.json(generic) }
}

export async function verifyForgotPasswordOtp(request, response) {
    try {
        const email = cleanEmail(request.body?.email)
        const otp = cleanString(request.body?.otp, 12)
        if (!isValidEmail(email) || !/^\d{6}$/.test(otp)) return response.status(400).json({ message: 'Invalid or expired OTP', error: true, success: false })
        const user = await findUserByEmail(email)
        if (!user || !user.forgot_password_otp || !user.forgot_password_expiry || new Date(user.forgot_password_expiry) <= new Date()) return response.status(400).json({ message: 'Invalid or expired OTP', error: true, success: false })
        if ((user.forgot_password_attempts || 0) >= 5) {
            await UserModel.updateOne({ _id: user._id }, { forgot_password_otp: '', forgot_password_expiry: null })
            return response.status(429).json({ message: 'Too many OTP attempts. Please request a new OTP.', error: true, success: false })
        }
        const stored = String(user.forgot_password_otp)
        if (!(safeEqual(stored, hashToken(otp)) || safeEqual(stored, otp))) {
            await UserModel.updateOne({ _id: user._id }, { $inc: { forgot_password_attempts: 1 } })
            return response.status(400).json({ message: 'Invalid or expired OTP', error: true, success: false })
        }
        await UserModel.updateOne({ _id: user._id }, { forgot_password_otp: '', forgot_password_expiry: null, forgot_password_attempts: 0 })
        if (!accessSecret()) return genericServerError(response, 'Password reset is temporarily unavailable')
        const resetToken = jwt.sign({ id: String(user._id), email, purpose: 'password-reset', jti: crypto.randomUUID() }, accessSecret(), { expiresIn: '10m' })
        return response.json({ message: 'OTP verified successfully', error: false, success: true, data: { resetToken } })
    } catch { return genericServerError(response, 'Unable to verify OTP. Please try again.') }
}

export async function resetpassword(request, response) {
    try {
        const email = cleanEmail(request.body?.email)
        const newPassword = typeof request.body?.newPassword === 'string' ? request.body.newPassword : ''
        const confirmPassword = typeof request.body?.confirmPassword === 'string' ? request.body.confirmPassword : ''
        const resetToken = cleanString(request.body?.resetToken, 4096)
        if (!isValidEmail(email) || !resetToken || newPassword.length < 6 || newPassword.length > 128 || newPassword !== confirmPassword) return response.status(400).json({ message: 'Password reset verification is required. Please request a new OTP.', error: true, success: false })
        const user = await findUserByEmail(email)
        if (!user || !accessSecret()) return response.status(400).json({ message: 'Invalid or expired password reset verification', error: true, success: false })
        let decoded
        try { decoded = jwt.verify(resetToken, accessSecret()) } catch { return response.status(400).json({ message: 'Invalid or expired password reset verification', error: true, success: false }) }
        if (decoded.purpose !== 'password-reset' || String(decoded.id) !== String(user._id) || decoded.email !== email) return response.status(400).json({ message: 'Invalid or expired password reset verification', error: true, success: false })
        await UserModel.updateOne({ _id: user._id }, {
            password: await bcryptjs.hash(newPassword, 12), refresh_token: '',
            forgot_password_otp: '', forgot_password_expiry: null, forgot_password_attempts: 0,
        })
        response.clearCookie('accessToken', cookieOptions)
        response.clearCookie('refreshToken', cookieOptions)
        return response.json({ message: 'Password updated successfully. Please login again.', error: false, success: true })
    } catch { return genericServerError(response, 'Unable to reset password. Please try again.') }
}

export async function refreshToken(request, response) {
    try {
        const bearer = request?.headers?.authorization
        // Bearer before cookie, matching the auth middleware: the client
        // sends its newest stored refresh token explicitly, while the
        // cookie may still hold the previous (already rotated) one.
        const bearerToken = typeof bearer === 'string' && /^Bearer\s+/i.test(bearer)
            ? bearer.replace(/^Bearer\s+/i, '').trim()
            : ''
        const token = bearerToken || request.cookies?.refreshToken || ''
        if (!token || typeof token !== 'string' || token.length > 4096 || !refreshSecret()) return response.status(401).json({ message: 'Please login again', error: true, success: false })
        let decoded
        try { decoded = jwt.verify(token, refreshSecret()) } catch { return response.status(401).json({ message: 'Please login again', error: true, success: false }) }
        if ((decoded.purpose && decoded.purpose !== 'refresh') || !isObjectId(String(decoded.id || ''))) return response.status(401).json({ message: 'Please login again', error: true, success: false })
        const user = await UserModel.findById(decoded.id).select('refresh_token status').lean()
        const stored = String(user?.refresh_token || '')
        if (!user || !isAccountActive(user.status) || !stored || !(safeEqual(stored, hashToken(token)) || safeEqual(stored, token))) return response.status(401).json({ message: 'Please login again', error: true, success: false })
        const newAccessToken = await generatedAccessToken(user._id)
        const newRefreshToken = await genertedRefreshToken(user._id)
        response.cookie('accessToken', newAccessToken, cookieOptions)
        response.cookie('refreshToken', newRefreshToken, cookieOptions)
        return response.json({ message: 'New access token generated', error: false, success: true, data: { accessToken: newAccessToken, refreshToken: newRefreshToken } })
    } catch { return response.status(401).json({ message: 'Please login again', error: true, success: false }) }
}

export async function userDetails(request, response) {
    try {
        const user = await UserModel.findById(request.userId).select('-password -refresh_token -forgot_password_otp -email_verify_token_hash').lean()
        if (!user) return response.status(404).json({ message: 'User not found', error: true, success: false })
        if (!isAccountActive(user.status)) return response.status(403).json({ message: 'Your account is not active. Please contact support.', error: true, success: false })
        return response.json({ message: 'user details', data: user, error: false, success: true })
    } catch { return genericServerError(response, 'Unable to load user details') }
}
