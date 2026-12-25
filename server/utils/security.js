import crypto from 'crypto'
import mongoose from 'mongoose'

export const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
export const cleanString = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0, max) : ''
export const cleanEmail = (value) => cleanString(value, 254).toLowerCase()
export const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
export const isObjectId = (value) => typeof value === 'string' && mongoose.Types.ObjectId.isValid(value)
export const clampInt = (value, fallback, min, max) => {
    const parsed = Number.parseInt(value, 10)
    if (!Number.isFinite(parsed)) return fallback
    return Math.min(max, Math.max(min, parsed))
}
export const money = (value) => Math.round((Number(value) || 0) * 100) / 100
export const hashToken = (value) => crypto.createHash('sha256').update(String(value || '')).digest('hex')
export const safeEqual = (a, b) => {
    const left = Buffer.from(String(a || ''))
    const right = Buffer.from(String(b || ''))
    return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right)
}
export const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
export const genericServerError = (response, message = 'Something went wrong. Please try again.') =>
    response.status(500).json({ message, error: true, success: false })

export const timingSafeEqual = safeEqual
