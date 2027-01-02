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

const getBrevoKey = () => process.env.BREVO_API_KEY || ''

export const isEmailConfigured = () => Boolean(getBrevoKey() || process.env.RESEND_API || process.env.RESEND_API_KEY)

// Admin alert recipient, from the environment only. Callers that expose any
// of this to a client must mask it (settings endpoints return booleans only).
export const getAdminEmail = () =>
    String(process.env.ADMIN_ALERT_EMAIL || process.env.ADMIN_EMAIL || process.env.STORE_EMAIL || process.env.EMAIL_FROM || '')
        .split(',')[0].trim()

const cleanHeader = (value, max = 200) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max)
const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())

const errorText = (error) => {
    const raw = typeof error === 'string' ? error : (error?.message || error?.name || 'Email provider error')
    return cleanHeader(raw, 300) || 'Email provider error'
}

const senderDetails = (fromName) => ({
    email: cleanHeader(process.env.EMAIL_FROM || process.env.BREVO_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || '', 254),
    name: cleanHeader(fromName || process.env.EMAIL_FROM_NAME || process.env.RESEND_FROM_NAME || process.env.STORE_NAME || 'Akshara Collection', 80),
})

// Brevo transactional email. Works with a single verified sender address,
// so no custom domain is required to start sending order emails.
const sendWithBrevo = async ({ recipient, subject, html, text, fromName, replyTo }) => {
    const sender = senderDetails(fromName)
    if (!isValidEmail(sender.email)) {
        return { ok: false, skipped: true, error: 'Email sender is not configured (EMAIL_FROM missing)' }
    }
    const payload = {
        sender,
        to: [{ email: recipient }],
        subject,
    }
    if (html) payload.htmlContent = String(html)
    if (text) payload.textContent = String(text)
    if (replyTo && isValidEmail(replyTo)) payload.replyTo = { email: cleanHeader(replyTo, 254) }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'api-key': getBrevoKey(),
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
        })
        const data = await response.json().catch(() => null)
        if (!response.ok) {
            return { ok: false, error: errorText(data?.message || `Brevo responded ${response.status}`) }
        }
        if (!data?.messageId) return { ok: false, error: 'Email provider did not confirm delivery' }
        return { ok: true, id: data.messageId }
    } finally {
        clearTimeout(timer)
    }
}

const sendWithResend = async ({ recipient, subject, html, text, fromName, replyTo }) => {
    const resend = getResend()
    const sender = senderDetails(fromName)
    const fromEmail = sender.email || 'onboarding@resend.dev'
    const payload = {
        from: `${sender.name} <${fromEmail}>`,
        to: recipient,
        subject,
    }
    if (html) payload.html = String(html)
    if (text) payload.text = String(text)
    if (replyTo && isValidEmail(replyTo)) payload.replyTo = cleanHeader(replyTo, 254)

    const { data, error } = await resend.emails.send(payload)
    if (error) return { ok: false, error: errorText(error) }
    if (!data?.id) return { ok: false, error: 'Email provider did not confirm delivery' }
    return { ok: true, id: data.id }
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

        const message = { recipient, subject: cleanSubject, html, text, fromName, replyTo }
        if (getBrevoKey()) return await sendWithBrevo(message)
        if (getResend()) return await sendWithResend(message)
        return { ok: false, skipped: true, error: 'Email is not configured (BREVO_API_KEY missing)' }
    } catch (error) {
        return { ok: false, error: errorText(error) }
    }
}

export { sendEmail }
export default sendEmail
