import SettingsModel from '../models/settings.model.js'
import sendEmail, { getAdminEmail, isEmailConfigured } from '../config/sendEmail.js'
import { cleanEmail, cleanString, escapeHtml, isValidEmail } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }

const PUBLIC_SETTING_KEYS = new Set([
    'store_name', 'store_logo', 'store_email', 'store_phone', 'store_address',
    'theme_color', 'announcement_enabled', 'announcement_text',
    'contact_email', 'contact_phone', 'contact_address',
    'social_facebook', 'social_instagram', 'social_linkedin', 'social_youtube',
    'whatsapp_enabled', 'whatsapp_number', 'cod_enabled',
    'outside_delivery_time', 'return_period_days',
    'flash_sale_enabled', 'flash_sale_title', 'flash_sale_discount', 'flash_sale_end_time',
    'maintenance_mode', 'maintenance_message', 'custom_policy_pages',
    'loyalty_earn_per_100', 'loyalty_point_value', 'loyalty_min_redeem',
    'loyalty_max_redeem_pct', 'loyalty_return_period_days',
])
// Any secret-like key is write-only: masked in admin reads, blank preserves.
const SECRET_KEY_PATTERN = /(token|secret|password|passwd|api[_-]?key|private|credential|auth)/i
const CONFIGURED_SETTING_KEYS = new Set(['whatsapp_phone_number_id'])
export const isSecretSettingKey = (key) => SECRET_KEY_PATTERN.test(String(key || ''))
const isWriteOnlyKey = (key) => isSecretSettingKey(key) || CONFIGURED_SETTING_KEYS.has(key)
const isPublicSetting = (key) =>
    !isSecretSettingKey(key) && (PUBLIC_SETTING_KEYS.has(key) || key.startsWith('page_'))
const validSettingKey = (key) => /^[a-z0-9_]{1,80}$/.test(key)

export async function getSettingsController(request, response) {
    try {
        const settings = await SettingsModel.find({}).lean()
        const result = {}
        settings.forEach(s => { if (isPublicSetting(s.key)) result[s.key] = s.value })
        return response.json({ data: result, error: false, success: true })
    } catch {
        return response.status(500).json({ message: 'Unable to load store settings', error: true, success: false })
    }
}

export async function getAdminSettingsController(request, response) {
    try {
        const settings = await SettingsModel.find({}).lean()
        const result = {}
        settings.forEach(s => {
            if (isWriteOnlyKey(s.key)) {
                result[s.key] = ''
                result[`${s.key}_configured`] = !!s.value
            } else {
                result[s.key] = s.value
            }
        })
        // Configured booleans only — never the secret values themselves.
        result.email_configured = isEmailConfigured()
        result.admin_email_configured = Boolean(getAdminEmail())
        result.telegram_configured = Boolean(process.env.TELEGRAM_BOT_TOKEN && (process.env.TELEGRAM_CHAT_ID || process.env.ADMIN_TELEGRAM_CHAT_ID))
        return response.json({ data: result, error: false, success: true })
    } catch {
        return response.status(500).json({ message: 'Unable to load store settings', error: true, success: false })
    }
}

export async function updateSettingController(request, response) {
    try {
        const key = cleanString(request.body?.key, 80)
        const rawValue = request.body?.value
        if (!validSettingKey(key) || (typeof rawValue !== 'string' && typeof rawValue !== 'number' && typeof rawValue !== 'boolean')) {
            return response.status(400).json({ message: 'A valid setting key and value are required', error: true, success: false })
        }
        const value = String(rawValue).slice(0, 100000)
        // Blank secret/write-only fields preserve the existing stored value.
        if (isWriteOnlyKey(key) && !value.trim()) {
            const existing = await SettingsModel.findOne({ key }).select('value').lean()
            return response.json({
                message: existing?.value ? 'Existing credential kept' : 'No credential saved',
                data: { key, value: '', configured: !!existing?.value },
                error: false, success: true,
            })
        }
        const setting = await SettingsModel.findOneAndUpdate({ key }, { value }, { upsert: true, new: true }).lean()
        const safeSetting = isWriteOnlyKey(key)
            ? { key, value: '', configured: true }
            : setting
        audit(request, 'settings.update', 'settings', key,
            isWriteOnlyKey(key) ? `Updated credential setting ${key}` : `Updated setting ${key}`,
            isWriteOnlyKey(key) ? { key, secret: true } : { key })
        return response.json({ message: 'Setting saved', data: safeSetting, error: false, success: true })
    } catch {
        return response.status(500).json({ message: 'Unable to save setting', error: true, success: false })
    }
}

// POST /api/settings/test-email { email? } (admin)
// -> { success, message, data: { ok, error, configured } }
export async function testEmailController(request, response) {
    try {
        let recipient = cleanEmail(request.body?.email || '')
        if (!recipient) recipient = cleanEmail(getAdminEmail())
        if (!recipient) recipient = cleanEmail(process.env.EMAIL_FROM || process.env.BREVO_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || '')
        if (!recipient) {
            const stored = await SettingsModel.findOne({ key: { $in: ['store_email', 'contact_email'] } }).lean()
            recipient = cleanEmail(stored?.value || '')
        }
        if (!isValidEmail(recipient)) {
            return response.status(400).json({
                message: 'Enter a valid email address to send the test to',
                data: { ok: false, error: 'No valid recipient email', configured: isEmailConfigured() },
                error: true, success: false,
            })
        }
        const storeName = cleanString(process.env.STORE_NAME, 80) || 'Akshara Collection'
        const result = await sendEmail({
            sendTo: recipient,
            subject: `Test email from ${storeName}`,
            html: `<div style="font-family:sans-serif;max-width:480px;margin:auto"><h2>${escapeHtml(storeName)}</h2><p>This is a test email from your store admin settings. If you can read this, order and customer emails are working.</p></div>`,
        })
        audit(request, 'settings.test_email', 'settings', 'email',
            result.ok ? 'Admin test email sent' : 'Admin test email failed',
            { ok: result.ok, configured: isEmailConfigured() })
        return response.json({
            message: result.ok ? 'Test email sent. Please check the inbox (and spam folder).' : `Test email failed: ${result.error}`,
            data: { ok: result.ok, error: result.ok ? null : result.error, configured: isEmailConfigured(), ...(result.skipped ? { skipped: true } : {}) },
            error: !result.ok, success: result.ok,
        })
    } catch {
        return response.status(500).json({
            message: 'Test email failed',
            data: { ok: false, error: 'Test email failed', configured: isEmailConfigured() },
            error: true, success: false,
        })
    }
}

// POST /api/settings/test-telegram (admin)
// -> { success, message, data: { ok, error, configured } }
export async function testTelegramController(request, response) {
    const token = process.env.TELEGRAM_BOT_TOKEN || ''
    const chatId = process.env.TELEGRAM_CHAT_ID || process.env.ADMIN_TELEGRAM_CHAT_ID || ''
    const configured = Boolean(token && chatId)
    try {
        if (!configured) {
            return response.json({
                message: 'Telegram is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in the backend environment.',
                data: { ok: false, error: 'Telegram is not configured', configured: false, skipped: true },
                error: true, success: false,
            })
        }
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 15000)
        let data = null
        let httpOk = false
        try {
            const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: chatId,
                    text: '✅ Test alert from Akshara Collection admin settings. Telegram notifications are working.',
                }),
                signal: controller.signal,
            })
            httpOk = res.ok
            data = await res.json().catch(() => null)
        } finally {
            clearTimeout(timer)
        }
        const ok = Boolean(httpOk && data?.ok)
        const error = ok ? null : String(data?.description || 'Telegram rejected the test message').slice(0, 300)
        audit(request, 'settings.test_telegram', 'settings', 'telegram',
            ok ? 'Admin test Telegram alert sent' : 'Admin test Telegram alert failed',
            { ok, configured })
        return response.json({
            message: ok ? 'Test Telegram alert sent.' : `Test Telegram alert failed: ${error}`,
            data: { ok, error, configured },
            error: !ok, success: ok,
        })
    } catch (err) {
        const error = err?.name === 'AbortError' ? 'Telegram request timed out' : 'Telegram network error'
        audit(request, 'settings.test_telegram', 'settings', 'telegram', 'Admin test Telegram alert failed', { ok: false, configured })
        return response.json({
            message: `Test Telegram alert failed: ${error}`,
            data: { ok: false, error, configured },
            error: true, success: false,
        })
    }
}
