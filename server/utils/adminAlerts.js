import sendEmail from '../config/sendEmail.js'
import SettingModel from '../models/settings.model.js'
import { createAdminNotifications } from './notificationHelper.js'
import { cleanString, escapeHtml, isValidEmail } from './security.js'

// Admin alert fan-out: Telegram + email + in-app bell for active admins.
// Configuration (never returned to callers or logged):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID   - Telegram bot alerts
//   ADMIN_ALERT_EMAIL                      - alert email (comma-separated ok)
//   Settings keys admin_alert_email / admin_email are used as a fallback.
// Every channel reports a structured { ok, skipped, error } result and this
// helper never throws, so an alert failure cannot fail an order or admin action.

const channel = (ok, skipped = false, error = '') => ({ ok, skipped, ...(error ? { error } : {}) })

async function sendTelegramAlert(text) {
    const token = process.env.TELEGRAM_BOT_TOKEN
    const chatId = process.env.TELEGRAM_CHAT_ID || process.env.ADMIN_TELEGRAM_CHAT_ID
    if (!token || !chatId) return channel(false, true)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 3500), disable_web_page_preview: true }),
            signal: controller.signal,
        })
        if (!response.ok) return channel(false, false, `Telegram responded ${response.status}`)
        return channel(true)
    } catch {
        return channel(false, false, 'Telegram request failed')
    } finally {
        clearTimeout(timer)
    }
}

async function resolveAlertEmails() {
    const fromEnv = String(process.env.ADMIN_ALERT_EMAIL || process.env.ADMIN_EMAIL || process.env.STORE_EMAIL || process.env.EMAIL_FROM || '')
        .split(',').map(value => cleanString(value, 254).toLowerCase()).filter(isValidEmail)
    if (fromEnv.length) return [...new Set(fromEnv)].slice(0, 5)
    try {
        const settings = await SettingModel.find({ key: { $in: ['admin_alert_email', 'admin_email'] } }).select('key value').lean()
        const emails = settings
            .flatMap(setting => String(setting.value || '').split(','))
            .map(value => cleanString(value, 254).toLowerCase())
            .filter(isValidEmail)
        return [...new Set(emails)].slice(0, 5)
    } catch {
        return []
    }
}

async function sendEmailAlert(title, message) {
    const recipients = await resolveAlertEmails()
    if (!recipients.length) return channel(false, true)
    const html = `<div style="font-family:sans-serif;max-width:560px;margin:auto">`
        + `<h2>${escapeHtml(title)}</h2>`
        + message.split('\n').filter(Boolean).map(line => `<p style="margin:4px 0">${escapeHtml(line)}</p>`).join('')
        + `</div>`
    // sendEmail returns the Resend result on success and null when the mail
    // provider is unconfigured or rejects the send.
    const results = await Promise.all(recipients.map(sendTo =>
        sendEmail({ sendTo, subject: title.slice(0, 200), html }).catch(() => null)
    ))
    if (results.some(r => r?.ok)) return channel(true)
    return channel(false, false, 'Email provider did not accept the alert')
}

/**
 * sendAdminAlert({ title, message, link, type, channels })
 * channels defaults to all of ['telegram', 'email', 'bell'].
 * Returns { ok, telegram, email, bell } where ok means at least one
 * requested channel delivered (or every requested channel was skipped
 * because it is not configured).
 */
export async function sendAdminAlert({ title, message = '', link = '', type = 'info', channels } = {}) {
    const safeTitle = cleanString(title, 200) || 'Admin alert'
    const safeMessage = String(message || '').slice(0, 6000)
    const wanted = Array.isArray(channels) && channels.length ? channels : ['telegram', 'email', 'bell']
    const text = safeMessage ? `${safeTitle}\n\n${safeMessage}` : safeTitle

    const [telegram, email, bell] = await Promise.all([
        wanted.includes('telegram') ? sendTelegramAlert(text) : Promise.resolve(channel(false, true)),
        wanted.includes('email') ? sendEmailAlert(safeTitle, safeMessage) : Promise.resolve(channel(false, true)),
        wanted.includes('bell')
            ? createAdminNotifications(safeMessage ? `${safeTitle} — ${safeMessage.split('\n')[0]}` : safeTitle, type, link)
                .then(count => count > 0 ? channel(true) : channel(false, true))
                .catch(() => channel(false, false, 'Bell notification failed'))
            : Promise.resolve(channel(false, true)),
    ])

    const results = [telegram, email, bell]
    const ok = results.some(result => result.ok) || results.every(result => result.skipped)
    return { ok, telegram, email, bell }
}

export const notifyAdmins = sendAdminAlert
export default sendAdminAlert
