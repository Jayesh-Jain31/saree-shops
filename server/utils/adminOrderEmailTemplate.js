// Premium admin email — same sage brand/format as the customer order
// email (orderConfirmationTemplate.js), full details for the owner.
// One reusable template for every admin order event:
//   New Order / Order Cancelled / Return Requested / Return Update / Refund
// Pure string builder, no imports, safe to import for previews.

const esc = (str) => String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`
const num = (n) => Number(n || 0) || 0
const imgUrl = (item) => String(item?.product_details?.image?.[0] || item?.variant?.image || '').replace(/^http:\/\//i, 'https://')

export const ADMIN_ORDERS_URL = 'https://saree-shops-iota.vercel.app/dashboard/admin-orders'

const istDateTime = (value) => {
    const date = value ? new Date(value) : new Date()
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    })
}

// Money summary shared by the email body and the short Telegram/bell text.
// totalAmt on the order is the remainder after wallet; grand total adds
// the wallet part back. COD collect includes the ₹20 fee (codAmount).
export function adminOrderSummary(order = {}) {
    const wallet = num(order.walletDeduction)
    const grandTotal = num(order.totalAmt) + wallet
    const ps = String(order.payment_status || '').toUpperCase()
    const isCod = ps.includes('CASH') || ps === 'COD' || ps === 'PARTIAL COD'
    const paymentLabel = ps === 'WALLET' ? 'Wallet — paid in full'
        : isCod ? (wallet > 0 ? 'Wallet + Cash on Delivery' : 'Cash on Delivery')
        : wallet > 0 ? 'Wallet + Online' : 'Online — paid in full'
    return {
        wallet,
        grandTotal,
        isCod,
        paymentLabel,
        prepaidAmount: num(order.prepaidAmount),
        codAmount: num(order.codAmount),
        codFee: num(order.codFee),
        deliveryCharge: num(order.deliveryCharge),
        subTotalAmt: num(order.subTotalAmt),
        bundleDiscount: num(order.bundleDiscount),
        couponDiscount: num(order.couponDiscount),
        couponCode: order.couponCode || '',
    }
}

const EVENT_META = {
    'New Order': { badge: '🛍️ NEW ORDER', intro: 'A new order has been placed on your website. Full details below — please confirm and pack it.' },
    'Order Cancelled': { badge: '❌ ORDER CANCELLED', intro: 'This order has been cancelled. Refund and stock details are below.' },
    'Return Requested': { badge: '↩️ RETURN REQUESTED', intro: 'A customer has requested a return. Please check the reason and approve or reject it from admin.' },
    'Return Update': { badge: '↩️ RETURN UPDATE', intro: 'A return request status has changed. Details below.' },
    'Refund': { badge: '💸 REFUND', intro: 'A refund has been processed. Details below.' },
}

export function adminOrderEmailTemplate({
    event = 'New Order',
    order = {},
    customer = {},
    reason = '',
    cancelledBy = '',
    refund = null,        // { amount, walletAmount, onlineAmount, method, status, failed }
    returnInfo = null,    // { status, reason, description, amount }
    extraRows = [],       // [[label, value, bold?]]
    eventDate = null,
} = {}) {
    const meta = EVENT_META[event] || EVENT_META['New Order']
    const summary = adminOrderSummary(order)
    const snapshot = order.delivery_address_snapshot || {}
    const name = customer.name || snapshot.name || ''
    const phone = customer.phone || customer.mobile || snapshot.mobile || ''
    const email = customer.email || ''
    const addressLine = [snapshot.address_line, snapshot.landmark, snapshot.city, snapshot.state, snapshot.pincode].filter(Boolean).join(', ')
    const items = Array.isArray(order.items) ? order.items : []
    const subtotal = summary.subTotalAmt || items.reduce((s, i) => s + num(i.offerPrice ?? i.price) * (num(i.quantity) || 1), 0)

    const row = (label, value, bold = false) => value === '' || value === null || value === undefined ? ''
        : `<tr><td style="padding:7px 0;font-size:14px;color:#6b7263;">${esc(label)}</td><td style="padding:7px 0;font-size:14px;color:#2f3a2c;text-align:right;">${bold ? `<strong>${esc(value)}</strong>` : esc(value)}</td></tr>`

    const itemRows = items.map(item => {
        const qty = num(item.quantity) || 1
        const unit = num(item.offerPrice ?? item.price)
        return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;overflow:hidden;">
            <tr>
                <td width="96" style="padding:0;vertical-align:top;">${imgUrl(item) ? `<img src="${esc(imgUrl(item))}" alt="${esc(item.product_details?.name || 'Saree')}" width="96" style="display:block;width:96px;height:120px;object-fit:cover;" />` : ''}</td>
                <td style="padding:14px;vertical-align:top;">
                    <p style="margin:0 0 4px;font-size:16px;color:#2f3a2c;"><strong>${esc(item.product_details?.name || 'Saree')}</strong></p>
                    ${item.variant?.name ? `<p style="margin:0 0 4px;font-size:13px;color:#789575;">Colour / Variant: ${esc(item.variant.name)}</p>` : ''}
                    <p style="margin:0 0 4px;font-size:13px;color:#6b7263;">Price: ${inr(unit)} &nbsp;|&nbsp; Quantity: ${qty}</p>
                    <p style="margin:0;font-size:15px;color:#2f3a2c;">Item total: <strong>${inr(unit * qty)}</strong></p>
                </td>
            </tr>
        </table>`
    }).join('')

    const refundRows = refund ? [
        row('Refund status', refund.failed ? '⚠️ Needs manual review' : (refund.status || 'Processed'), true),
        num(refund.amount) > 0 ? row('Total refund', inr(refund.amount), true) : '',
        num(refund.walletAmount) > 0 ? row('Refunded to wallet', inr(refund.walletAmount)) : '',
        num(refund.onlineAmount) > 0 ? row('Refunded online (Razorpay)', inr(refund.onlineAmount)) : '',
        refund.method ? row('Refund method', refund.method) : '',
    ].join('') : ''

    const returnRows = returnInfo ? [
        returnInfo.status ? row('Return status', returnInfo.status, true) : '',
        returnInfo.reason ? row('Return reason', returnInfo.reason) : '',
        returnInfo.description ? row('Customer note', returnInfo.description) : '',
        num(returnInfo.amount) > 0 ? row('Return / refund amount', inr(returnInfo.amount), true) : '',
    ].join('') : ''

    return `
    <div style="background:#E5E8CE;padding:24px 12px;font-family:Georgia,'Times New Roman',serif;">
      <div style="max-width:600px;margin:0 auto;background:#fbfbf4;border-radius:18px;overflow:hidden;border:1px solid #dfe3cf;">
        <div style="background:#789575;padding:26px 24px;text-align:center;">
            <p style="margin:0 0 6px;color:#E5E8CE;font-size:13px;letter-spacing:3px;">AKSHARA COLLECTION &nbsp;·&nbsp; ADMIN</p>
            <h1 style="color:#ffffff;margin:0;font-size:27px;font-weight:normal;">${esc(event)}</h1>
            <p style="margin:8px 0 0;color:#E5E8CE;font-size:14px;">${esc(meta.badge)} &nbsp;·&nbsp; Order ${esc(order.orderId || '')}</p>
        </div>
        <div style="padding:24px;">
            <p style="color:#2f3a2c;font-size:16px;margin:0 0 14px;">${esc(meta.intro)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;margin:0 0 18px;">
                <tr><td style="padding:14px 16px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        ${row('Order ID', order.orderId, true)}
                        ${row('Order date', istDateTime(order.createdAt))}
                        ${row(event === 'New Order' ? 'Placed at' : 'Event time', istDateTime(eventDate || Date.now()))}
                        ${order.orderStatus ? row('Order status', order.orderStatus, true) : ''}
                        ${cancelledBy ? row('Cancelled by', cancelledBy === 'admin' ? 'Admin (you)' : 'Customer', true) : ''}
                        ${reason ? row(event === 'Order Cancelled' ? 'Cancel reason' : 'Reason', reason) : ''}
                        ${row('Payment method', summary.paymentLabel)}
                        ${summary.wallet > 0 ? row('Paid from wallet', inr(summary.wallet)) : ''}
                        ${summary.prepaidAmount > 0 ? row('Paid online', inr(summary.prepaidAmount)) : ''}
                        ${summary.isCod && summary.codAmount > 0 ? row(event === 'Order Cancelled' ? 'COD amount (not collected)' : 'COD to collect on delivery', `${inr(summary.codAmount)}${summary.codFee ? ` (incl. ${inr(summary.codFee)} COD fee)` : ''}`, true) : ''}
                        ${order.awbCode ? row('Tracking ID (AWB)', order.awbCode, true) : ''}
                        ${order.courierName ? row('Courier', order.courierName) : ''}
                        ${refundRows}
                        ${returnRows}
                        ${extraRows.map(([label, value, bold]) => row(label, value, bold)).join('')}
                    </table>
                </td></tr>
            </table>
            <div style="background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;padding:16px;margin:0 0 18px;">
                <p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#789575;">CUSTOMER</p>
                <p style="margin:0;font-size:15px;color:#2f3a2c;">
                    <strong>${esc(name || 'Customer')}</strong>
                    ${phone ? `<br>Phone: <a href="tel:${esc(phone)}" style="color:#2f3a2c;">${esc(phone)}</a> &nbsp;·&nbsp; <a href="https://wa.me/91${esc(String(phone).replace(/\D/g, '').slice(-10))}" style="color:#789575;">WhatsApp</a>` : ''}
                    ${email ? `<br>Email: ${esc(email)}` : ''}
                    ${addressLine ? `<br>Address: ${esc(addressLine)}` : ''}
                </p>
            </div>
            ${items.length ? `<p style="margin:0 0 10px;font-size:13px;letter-spacing:2px;color:#789575;">ITEMS</p>${itemRows}` : ''}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E5E8CE;border-radius:12px;margin:6px 0 18px;">
                <tr><td style="padding:16px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        ${row('Subtotal', inr(subtotal))}
                        ${summary.bundleDiscount > 0 ? row('Combo savings', `− ${inr(summary.bundleDiscount)}`) : ''}
                        ${summary.couponDiscount > 0 ? row(`Coupon${summary.couponCode ? ` (${summary.couponCode})` : ''}`, `− ${inr(summary.couponDiscount)}`) : ''}
                        ${row('Delivery charge', summary.deliveryCharge > 0 ? inr(summary.deliveryCharge) : 'FREE')}
                        ${row('Grand total', inr(summary.grandTotal), true)}
                        ${summary.wallet > 0 ? row('Wallet used', `− ${inr(summary.wallet)}`) : ''}
                        ${summary.isCod && summary.codFee > 0 ? row('COD fee (on delivery)', inr(summary.codFee)) : ''}
                        <tr><td colspan="2" style="border-top:1px solid #c9d2ae;padding-top:4px;"></td></tr>
                        ${summary.wallet > 0 ? row('Paid from wallet', inr(summary.wallet), true) : ''}
                        ${summary.prepaidAmount > 0 ? row('Paid online', inr(summary.prepaidAmount), true) : ''}
                        ${summary.isCod && summary.codAmount > 0 ? row(event === 'Order Cancelled' ? 'COD (not collected)' : 'Total to collect on delivery', inr(summary.codAmount), true) : ''}
                    </table>
                </td></tr>
            </table>
            <p style="text-align:center;margin:0 0 10px;">
                <a href="${ADMIN_ORDERS_URL}" style="display:inline-block;background:#789575;color:#ffffff;text-decoration:none;padding:14px 34px;border-radius:999px;font-size:15px;">Open Admin Orders</a>
            </p>
            <p style="color:#6b7263;font-size:12px;text-align:center;margin:14px 0 0;">This is an admin alert for Akshara Collection. Customer ko alag se email gaya hai.</p>
        </div>
        <div style="background:#789575;padding:18px;text-align:center;">
            <p style="margin:0;color:#E5E8CE;font-size:13px;">Akshara Collection — Admin Alerts</p>
            <p style="margin:6px 0 0;color:#E5E8CE;font-size:12px;">Instagram @sareeofcollection &nbsp;|&nbsp; WhatsApp +91 95300 97616</p>
        </div>
      </div>
    </div>`
}

export default adminOrderEmailTemplate
