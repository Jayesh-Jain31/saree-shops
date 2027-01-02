import sendEmail from '../config/sendEmail.js'
import SettingModel from '../models/settings.model.js'
import { createAdminNotifications } from './notificationHelper.js'
import { cleanString, escapeHtml, isValidEmail } from './security.js'
import { adminOrderEmailTemplate, adminOrderSummary, ADMIN_ORDERS_URL } from './adminOrderEmailTemplate.js'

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

async function sendEmailAlert(title, message, premiumHtml = '') {
    const recipients = await resolveAlertEmails()
    if (!recipients.length) {
        console.error(`[admin-alert] email skipped, no admin recipient configured: ${title}`)
        return channel(false, true)
    }
    const html = premiumHtml || (`<div style="font-family:sans-serif;max-width:560px;margin:auto">`
        + `<h2>${escapeHtml(title)}</h2>`
        + message.split('\n').filter(Boolean).map(line => `<p style="margin:4px 0">${escapeHtml(line)}</p>`).join('')
        + `</div>`)
    // sendEmail never throws; it returns { ok } / { ok:false, error }.
    const results = await Promise.all(recipients.map(sendTo =>
        sendEmail({ sendTo, subject: title.slice(0, 200), html, text: message })
            .catch(error => ({ ok: false, error: error?.message || 'send failed' }))
    ))
    if (results.some(r => r?.ok)) return channel(true)
    const error = results.find(r => r?.error)?.error || 'Email provider did not accept the alert'
    console.error(`[admin-alert] email failed (${title}): ${error}`)
    return channel(false, false, error)
}

/**
 * sendAdminAlert({ title, message, link, type, channels })
 * channels defaults to all of ['telegram', 'email', 'bell'].
 * Returns { ok, telegram, email, bell } where ok means at least one
 * requested channel delivered (or every requested channel was skipped
 * because it is not configured).
 */
export async function sendAdminAlert({ title, message = '', html = '', link = '', type = 'info', channels } = {}) {
    const safeTitle = cleanString(title, 200) || 'Admin alert'
    const safeMessage = String(message || '').slice(0, 6000)
    const wanted = Array.isArray(channels) && channels.length ? channels : ['telegram', 'email', 'bell']
    const text = safeMessage ? `${safeTitle}\n\n${safeMessage}` : safeTitle

    const [telegram, email, bell] = await Promise.all([
        wanted.includes('telegram') ? sendTelegramAlert(text) : Promise.resolve(channel(false, true)),
        wanted.includes('email') ? sendEmailAlert(safeTitle, safeMessage, html) : Promise.resolve(channel(false, true)),
        wanted.includes('bell')
            ? createAdminNotifications(safeMessage ? `${safeTitle} — ${safeMessage.split('\n')[0]}` : safeTitle, type, link)
                .then(count => count > 0 ? channel(true) : channel(false, true))
                .catch(error => {
                    console.error(`[admin-alert] bell failed (${safeTitle}): ${error?.message || error}`)
                    return channel(false, false, 'Bell notification failed')
                })
            : Promise.resolve(channel(false, true)),
    ])
    if (telegram.error) console.error(`[admin-alert] telegram failed (${safeTitle}): ${telegram.error}`)

    const results = [telegram, email, bell]
    const ok = results.some(result => result.ok) || results.every(result => result.skipped)
    return { ok, telegram, email, bell }
}

/**
 * Premium admin email + short Telegram/bell text for one order event:
 * 'New Order' | 'Order Cancelled' | 'Return Requested' | 'Return Update' | 'Refund'.
 * Fire-and-forget safe: never throws, failures are logged by sendAdminAlert,
 * so it can never block/fail the order, cancel or return action itself.
 */
export function notifyAdminOrderEvent({ event = 'New Order', order = {}, customer = {}, reason = '', cancelledBy = '', refund = null, returnInfo = null, extraRows = [], type } = {}) {
    try {
        const plainOrder = typeof order?.toObject === 'function' ? order.toObject() : (order || {})
        const summary = adminOrderSummary(plainOrder)
        const snapshot = plainOrder.delivery_address_snapshot || {}
        const name = customer.name || snapshot.name || ''
        const phone = customer.phone || customer.mobile || snapshot.mobile || ''
        const addressLine = [snapshot.address_line, snapshot.landmark, snapshot.city, snapshot.state, snapshot.pincode].filter(Boolean).join(', ')
        const itemLines = (plainOrder.items || []).map(item => {
            const qty = Number(item.quantity) || 1
            const unit = Number(item.offerPrice ?? item.price) || 0
            return `- ${cleanString(item.product_details?.name, 120) || 'Saree'}${item.variant?.name ? ` (${cleanString(item.variant.name, 60)})` : ''} x ${qty} = ₹${unit * qty}`
        })
        const titleAmount = event === 'Refund' && refund?.amount ? refund.amount
            : returnInfo?.amount ? returnInfo.amount
            : summary.grandTotal
        const title = `${event} ${plainOrder.orderId || ''} — ₹${titleAmount}`.replace(/\s+/g, ' ').trim()
        const message = [
            `Order ID: ${plainOrder.orderId || '—'}`,
            `Date: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
            name ? `Customer: ${name}` : '',
            phone ? `Phone: ${phone}` : '',
            customer.email ? `Email: ${customer.email}` : '',
            addressLine ? `Address: ${addressLine}` : '',
            cancelledBy ? `Cancelled by: ${cancelledBy === 'admin' ? 'Admin' : 'Customer'}` : '',
            reason ? `Reason: ${reason}` : '',
            returnInfo?.status ? `Return status: ${returnInfo.status}` : '',
            returnInfo?.reason ? `Return reason: ${returnInfo.reason}` : '',
            returnInfo?.description ? `Customer note: ${returnInfo.description}` : '',
            itemLines.length ? 'Items:' : '',
            ...itemLines,
            summary.subTotalAmt ? `Subtotal: ₹${summary.subTotalAmt}` : '',
            summary.bundleDiscount > 0 ? `Combo savings: - ₹${summary.bundleDiscount}` : '',
            summary.couponDiscount > 0 ? `Coupon ${summary.couponCode}: - ₹${summary.couponDiscount}` : '',
            summary.wallet > 0 ? `Wallet used: - ₹${summary.wallet}` : '',
            `Delivery: ${summary.deliveryCharge > 0 ? `₹${summary.deliveryCharge}` : 'FREE'}`,
            `Grand total: ₹${summary.grandTotal}`,
            `Payment: ${summary.paymentLabel}`,
            summary.wallet > 0 ? `Paid by wallet: ₹${summary.wallet}` : '',
            summary.prepaidAmount > 0 ? `Paid online: ₹${summary.prepaidAmount}` : '',
            summary.isCod && summary.codAmount > 0
                ? `${event === 'Order Cancelled' ? 'COD (not collected)' : 'COD to collect on delivery'}: ₹${summary.codAmount}${summary.codFee ? ` (including ₹${summary.codFee} COD fee)` : ''}` : '',
            refund?.failed ? '⚠️ Refund needs manual review' : '',
            refund && Number(refund.amount) > 0 ? `Refund total: ₹${refund.amount}` : '',
            refund && Number(refund.walletAmount) > 0 ? `Refunded to wallet: ₹${refund.walletAmount}` : '',
            refund && Number(refund.onlineAmount) > 0 ? `Refunded online: ₹${refund.onlineAmount}` : '',
            refund?.method ? `Refund method: ${refund.method}` : '',
            `Admin: ${ADMIN_ORDERS_URL}`,
        ].filter(Boolean).join('\n')
        const html = adminOrderEmailTemplate({
            event, order: plainOrder, customer: { ...customer, name, phone },
            reason, cancelledBy, refund, returnInfo, extraRows,
        })
        return sendAdminAlert({
            title, message, html, link: '/dashboard/admin-orders',
            type: type || (event === 'New Order' ? 'success' : event === 'Order Cancelled' ? 'warning' : 'info'),
        }).catch(error => {
            console.error(`[admin-alert] ${event} alert failed: ${error?.message || error}`)
            return { ok: false }
        })
    } catch (error) {
        console.error(`[admin-alert] ${event} alert build failed: ${error?.message || error}`)
        return Promise.resolve({ ok: false })
    }
}

export const notifyAdmins = sendAdminAlert
export default sendAdminAlert
