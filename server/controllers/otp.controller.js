import crypto from 'crypto'
import { sendOtpFast2SMS } from '../utils/fast2sms.js'
import { hashToken, safeEqual } from '../utils/security.js'

const otpStore = new Map()
const cleanMobile = (mobile) => typeof mobile === 'string' || typeof mobile === 'number'
    ? String(mobile).replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').slice(-10)
    : ''
const validMobile = (mobile) => /^[6-9]\d{9}$/.test(mobile)

async function sendOtp(req, res, resent = false) {
    try {
        const mobile = cleanMobile(req.body?.mobile)
        if (!validMobile(mobile)) return res.status(400).json({ success: false, message: 'Enter a valid 10-digit mobile number' })
        const key = `${req.userId}:${mobile}`
        const existing = otpStore.get(key)
        if (existing && Date.now() - existing.sentAt < 60 * 1000) {
            return res.status(429).json({ success: false, message: 'Please wait before requesting another OTP' })
        }
        const otp = String(crypto.randomInt(100000, 1000000))
        otpStore.set(key, { otpHash: hashToken(otp), expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0, sentAt: Date.now() })
        const result = await sendOtpFast2SMS(mobile, otp)
        if (result?.return === true) return res.json({ success: true, message: resent ? 'OTP resent successfully' : 'OTP sent to your mobile number' })
        otpStore.delete(key)
        return res.status(400).json({ success: false, message: 'Failed to send OTP. Please try again.' })
    } catch {
        return res.status(500).json({ success: false, message: 'Error sending OTP' })
    }
}

export const sendCodOtp = (req, res) => sendOtp(req, res, false)
export const resendCodOtp = (req, res) => sendOtp(req, res, true)

export const verifyCodOtp = async (req, res) => {
    try {
        const mobile = cleanMobile(req.body?.mobile)
        const otp = typeof req.body?.otp === 'string' || typeof req.body?.otp === 'number' ? String(req.body.otp).trim() : ''
        if (!validMobile(mobile) || !/^\d{6}$/.test(otp)) return res.status(400).json({ success: false, message: 'Invalid or expired OTP' })
        const key = `${req.userId}:${mobile}`
        const record = otpStore.get(key)
        if (!record || Date.now() > record.expiresAt) {
            otpStore.delete(key)
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP. Please request a new one.' })
        }
        if (record.attempts >= 5) {
            otpStore.delete(key)
            return res.status(429).json({ success: false, message: 'Too many OTP attempts. Please request a new OTP.' })
        }
        if (!safeEqual(record.otpHash, hashToken(otp))) {
            record.attempts += 1
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP' })
        }
        otpStore.delete(key)
        return res.json({ success: true, message: 'OTP verified successfully' })
    } catch {
        return res.status(500).json({ success: false, message: 'Error verifying OTP' })
    }
}
