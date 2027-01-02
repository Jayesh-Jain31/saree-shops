import { OAuth2Client } from 'google-auth-library'
import UserModel from '../models/user.model.js'
import generatedAccessToken from '../utils/generatedAccessToken.js'
import genertedRefreshToken from '../utils/generatedRefreshToken.js'
import { cleanEmail, cleanString, escapeRegExp, isAccountActive, isValidEmail } from '../utils/security.js'

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID)
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'None', path: '/' }

export async function googleLoginController(request, response) {
    try {
        const credential = cleanString(request.body?.credential, 8192)
        if (!process.env.GOOGLE_CLIENT_ID) {
            console.error('[google-login] GOOGLE_CLIENT_ID not set on server (Northflank env)')
            return response.status(503).json({ message: 'Google login is not set up yet. Please login with email and password.', error: true, success: false })
        }
        if (!credential) {
            return response.status(400).json({ message: 'Google login failed. Please try again or login with email.', error: true, success: false })
        }
        const ticket = await client.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID })
        const payload = ticket.getPayload() || {}
        const googleId = cleanString(payload.sub, 128)
        const email = cleanEmail(payload.email)
        const name = cleanString(payload.name, 100) || 'Customer'
        const picture = cleanString(payload.picture, 1000)
        if (!googleId || !isValidEmail(email) || !(payload.email_verified === true || payload.email_verified === 'true')) {
            return response.status(401).json({ message: 'Google email is not verified', error: true, success: false })
        }

        // Resolve the Google identity and the email separately so a legacy
        // mixed-case stored email still matches, and so an identity/email
        // pair pointing at two different accounts is rejected instead of
        // whichever document MongoDB happened to return first.
        const emailRegex = new RegExp(`^${escapeRegExp(email)}$`, 'i')
        const byGoogleId = await UserModel.findOne({ googleId })
        const byEmail = await UserModel.findOne({ email }) || await UserModel.findOne({ email: emailRegex })
        if (byGoogleId && byEmail && String(byGoogleId._id) !== String(byEmail._id)) {
            return response.status(409).json({ message: 'This Google account is linked to a different store account', error: true, success: false })
        }
        let user = byGoogleId || byEmail
        if (user) {
            if (!isAccountActive(user.status)) return response.status(403).json({ message: 'Your account is not active. Please contact support.', error: true, success: false })
            if (user.googleId && user.googleId !== googleId) return response.status(409).json({ message: 'This email is linked to another Google account', error: true, success: false })
            if (cleanEmail(user.email) !== email) return response.status(409).json({ message: 'Google account email does not match the linked account', error: true, success: false })
            const update = { last_login_date: new Date(), verify_email: true }
            if (!user.googleId) update.googleId = googleId
            if (!user.avatar && picture.startsWith('https://')) update.avatar = picture
            await UserModel.updateOne({ _id: user._id }, update)
        } else {
            user = await new UserModel({
                name, email, googleId,
                avatar: picture.startsWith('https://') ? picture : '',
                verify_email: true,
                password: null,
                last_login_date: new Date(),
            }).save()
        }

        const accesstoken = await generatedAccessToken(user._id)
        const refreshToken = await genertedRefreshToken(user._id)
        response.cookie('accessToken', accesstoken, cookieOptions)
        response.cookie('refreshToken', refreshToken, cookieOptions)
        return response.json({ message: 'Login successfully', error: false, success: true, data: { accesstoken, refreshToken } })
    } catch (error) {
        // Audience mismatch = client ID in Vercel differs from Northflank.
        console.error(`[google-login] verify failed: ${error?.message || error}`)
        return response.status(401).json({ message: 'Google login could not be verified. Please try again or login with email and password.', error: true, success: false })
    }
}
