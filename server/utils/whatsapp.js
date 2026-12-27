import SettingsModel from '../models/settings.model.js'

// Every helper returns a structured result and never throws:
//   { ok: true, id } | { ok: false, error, skipped? }
// `skipped: true` = not configured / not applicable, so callers must not
// count the message as sent.
const fail = (error, skipped = false) => ({ ok: false, error, ...(skipped ? { skipped: true } : {}) })

const formatPhone = (mobile) => {
    if (!mobile) return null
    const cleaned = String(mobile).replace(/\D/g, '')
    if (cleaned.startsWith('91') && cleaned.length === 12) return cleaned
    if (cleaned.length === 10) return `91${cleaned}`
    if (cleaned.length > 10 && cleaned.length <= 15) return cleaned
    return null
}

const getCredentials = async () => {
    try {
        const [tokenDoc, phoneIdDoc] = await Promise.all([
            SettingsModel.findOne({ key: 'whatsapp_access_token' }).lean(),
            SettingsModel.findOne({ key: 'whatsapp_phone_number_id' }).lean(),
        ])
        const token = tokenDoc?.value || process.env.WHATSAPP_ACCESS_TOKEN || ''
        const phoneNumberId = String(phoneIdDoc?.value || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim()
        return { token, phoneNumberId }
    } catch {
        return {
            token: process.env.WHATSAPP_ACCESS_TOKEN || '',
            phoneNumberId: String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
        }
    }
}

export const isWhatsAppConfigured = async () => {
    const { token, phoneNumberId } = await getCredentials()
    return Boolean(token && phoneNumberId)
}

const fetchWithTimeout = async (url, options = {}, timeoutMs = 15000) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        return await fetch(url, { ...options, signal: controller.signal })
    } finally {
        clearTimeout(timer)
    }
}

const sendWhatsApp = async (to, payload) => {
    try {
        const { token, phoneNumberId } = await getCredentials()
        if (!token || !phoneNumberId) {
            return fail('WhatsApp is not configured (Admin → Site Settings → WhatsApp API)', true)
        }
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(phoneNumberId)) {
            return fail('WhatsApp phone number ID is invalid', true)
        }
        const phone = formatPhone(to)
        if (!phone) return fail('Invalid phone number')

        const res = await fetchWithTimeout(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ messaging_product: 'whatsapp', to: phone, ...payload })
        })
        const data = await res.json().catch(() => null)
        if (!res.ok) {
            return fail(String(data?.error?.message || `WhatsApp API error (${res.status})`).slice(0, 300))
        }
        const id = data?.messages?.[0]?.id
        if (!id) return fail('WhatsApp did not confirm delivery')
        return { ok: true, id }
    } catch (err) {
        return fail(err?.name === 'AbortError' ? 'WhatsApp request timed out' : 'WhatsApp network error')
    }
}

const textParam = (text) => ({ type: 'text', text: String(text ?? '').slice(0, 1000) })

const sendTemplate = (to, templateName, langCode = 'en', bodyParams = []) => {
    return sendWhatsApp(to, {
        type: 'template',
        template: {
            name: templateName,
            language: { code: langCode },
            components: bodyParams.length > 0
                ? [{ type: 'body', parameters: bodyParams.map(textParam) }]
                : []
        }
    })
}

const rupees = (amt) => `Rs. ${(Number(amt) || 0).toLocaleString('en-IN')}`

// ─── Admin Alert helpers ─────────────────────────────────────────────────────
export const sendAdminNewOrderAlert = async (adminPhone, { orderId, customerName, customerMobile, totalAmt, paymentMethod, itemCount, prepaidAmount = 0, codAmount = 0 } = {}) => {
    if (!adminPhone) return fail('No admin WhatsApp number configured', true)
    const method = String(paymentMethod || '').toUpperCase()
    const isPartialCod = method.includes('PARTIAL')
    const isCOD = !isPartialCod && (method.includes('CASH') || method.includes('COD'))
    const paymentLine = isPartialCod
        ? `Partial COD\nPaid online: *${rupees(prepaidAmount)}*\nCollect on delivery: *${rupees(codAmount)}*`
        : isCOD ? `💵 Cash on Delivery\nCollect on delivery: *${rupees(codAmount)}*` : '✅ Online (Paid in full)'
    return sendWhatsApp(adminPhone, {
        type: 'text',
        text: {
            body: `🛍️ *NEW ORDER RECEIVED!*\n\nOrder ID: *${orderId}*\nCustomer: ${customerName || 'Unknown'}\nPhone: ${customerMobile || 'N/A'}\nItems: ${itemCount || 1}\nTotal: *${rupees(totalAmt)}*\nPayment: ${paymentLine}\n\nCheck admin dashboard for details.`
        }
    })
}

export const sendAdminNewReturnAlert = async (adminPhone, { orderId, customerName, customerMobile, reason, totalAmt } = {}) => {
    if (!adminPhone) return fail('No admin WhatsApp number configured', true)
    return sendWhatsApp(adminPhone, {
        type: 'text',
        text: {
            body: `🔄 *NEW RETURN REQUEST!*\n\nOrder ID: *${orderId}*\nCustomer: ${customerName || 'Unknown'}\nPhone: ${customerMobile || 'N/A'}\nReason: ${reason || 'Not specified'}\nAmount: *${rupees(totalAmt)}*\n\nPlease review in admin dashboard.`
        }
    })
}

export const sendAdminLowStockAlert = async (adminPhone, lowStockItems) => {
    if (!adminPhone || !lowStockItems?.length) return fail('No admin WhatsApp number or no low-stock items', true)
    const lines = lowStockItems.slice(0, 30).map(p => `• ${p.name}: *${p.stock} left*`).join('\n')
    return sendWhatsApp(adminPhone, {
        type: 'text',
        text: {
            body: `⚠️ *LOW STOCK ALERT!*\n\nThe following products are running low:\n\n${lines}\n\nPlease restock soon.`
        }
    })
}

export const sendFreeTextWhatsApp = async (phone, message) => {
    if (!phone || !String(message || '').trim()) return fail('Phone and message are required')
    return sendWhatsApp(phone, {
        type: 'text',
        text: { body: String(message).slice(0, 4096) }
    })
}

// ─── Order Confirmation ──────────────────────────────────────────────────────
export const sendOrderConfirmationWhatsApp = async ({ mobile, name, orderId } = {}) => {
    if (!formatPhone(mobile)) return fail('Invalid phone number')
    return sendTemplate(mobile, 'order_confirmation', 'en_US', [
        name || 'Customer',
        orderId,
    ])
}

// ─── COD Verification ───────────────────────────────────────────────────────
export const sendCODVerificationWhatsApp = async ({ mobile, name, orderId, totalAmt } = {}) => {
    if (!formatPhone(mobile)) return fail('Invalid phone number')
    return sendTemplate(mobile, 'cod_verification', 'en_IN', [
        name || 'Customer',
        orderId,
        rupees(totalAmt),
    ])
}

// ─── Order Status Update ─────────────────────────────────────────────────────
export const sendOrderStatusWhatsApp = async ({ mobile, name, orderId, status, totalAmt } = {}) => {
    if (!formatPhone(mobile)) return fail('Invalid phone number')
    const validStatuses = ['Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled']
    if (!validStatuses.includes(status)) return fail(`Unsupported order status: ${status}`, true)
    return sendTemplate(mobile, 'order_status_update', 'en', [
        name || 'Customer',
        orderId,
        status,
        rupees(totalAmt),
    ])
}

// ─── Return Status Update ────────────────────────────────────────────────────
export const sendReturnStatusWhatsApp = async ({ mobile, name, orderId, status, refundAmount } = {}) => {
    if (!formatPhone(mobile)) return fail('Invalid phone number')
    const validStatuses = ['Approved', 'Pick Up Scheduled', 'Rejected', 'Refund Initiated', 'Refunded']
    if (!validStatuses.includes(status)) return fail(`Unsupported return status: ${status}`, true)
    return sendTemplate(mobile, 'return_status_update', 'en', [
        name || 'Customer',
        orderId || '',
        status,
        rupees(refundAmount || 0),
    ])
}

// ─── Test connection ─────────────────────────────────────────────────────────
export const testWhatsAppConnection = async () => {
    const { token, phoneNumberId } = await getCredentials()
    if (!token || !phoneNumberId) return { ok: false, configured: false, error: 'No credentials saved' }
    try {
        const res = await fetchWithTimeout(`https://graph.facebook.com/v20.0/${phoneNumberId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        })
        const data = await res.json().catch(() => null)
        if (!res.ok) return { ok: false, configured: true, error: String(data?.error?.message || 'Invalid credentials').slice(0, 300) }
        return { ok: true, configured: true, displayPhoneNumber: data?.display_phone_number, verifiedName: data?.verified_name }
    } catch (err) {
        return { ok: false, configured: true, error: err?.name === 'AbortError' ? 'WhatsApp request timed out' : 'WhatsApp network error' }
    }
}
