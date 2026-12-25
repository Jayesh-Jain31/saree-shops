import { Resend } from 'resend';
import dotenv from 'dotenv'
dotenv.config()

let resendClient = null
let resendClientKey = null
const getResend = () => {
    const key = process.env.RESEND_API || process.env.RESEND_API_KEY || ''
    if (!key) return null
    if (!resendClient || resendClientKey !== key) {
        resendClient = new Resend(key)
        resendClientKey = key
    }
    return resendClient
}

export const isEmailConfigured = () => Boolean(process.env.RESEND_API || process.env.RESEND_API_KEY)

// Admin alert recipient, from the environment only. Callers that expose any
// of this to a client must mask it (settings endpoints return booleans only).
export const getAdminEmail = () =>
    String(process.env.ADMIN_ALERT_EMAIL || process.env.ADMIN_EMAIL || process.env.STORE_EMAIL || '')
        .split(',')[0].trim()

const cleanHeader = (value, max = 200) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max)
const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())

const errorText = (error) => {
    const raw = typeof error === 'string' ? error : (error?.message || error?.name || 'Email provider error')
    return cleanHeader(raw, 300) || 'Email provider error'
}

// Structured result, never throws:
//   { ok: true, id } | { ok: false, error, skipped? }
// `skipped: true` means the provider is not configured at all, so callers
// must not count the message as sent.
const sendEmail = async ({ sendTo, to, subject, html, text, fromName, replyTo } = {}) => {
    try {
        const recipient = cleanHeader(sendTo || to || '', 254)
        const cleanSubject = cleanHeader(subject, 300)
        if (!isValidEmail(recipient)) return { ok: false, error: 'Invalid recipient email address' }
        if (!cleanSubject) return { ok: false, error: 'Email subject is required' }
        if (!html && !text) return { ok: false, error: 'Email body is required' }

        const resend = getResend()
        if (!resend) {
            return { ok: false, skipped: true, error: 'Email is not configured (RESEND_API missing)' }
        }

        const fromEmail = cleanHeader(process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev', 254)
        const senderName = cleanHeader(fromName || process.env.RESEND_FROM_NAME || process.env.STORE_NAME || 'Akshara Collection', 80)
        const payload = {
            from: `${senderName} <${fromEmail}>`,
            to: recipient,
            subject: cleanSubject,
        }
        if (html) payload.html = String(html)
        if (text) payload.text = String(text)
        if (replyTo && isValidEmail(replyTo)) payload.replyTo = cleanHeader(replyTo, 254)

        const { data, error } = await resend.emails.send(payload)
        if (error) return { ok: false, error: errorText(error) }
        if (!data?.id) return { ok: false, error: 'Email provider did not confirm delivery' }
        return { ok: true, id: data.id }
    } catch (error) {
        return { ok: false, error: errorText(error) }
    }
}

export { sendEmail }
export default sendEmail
