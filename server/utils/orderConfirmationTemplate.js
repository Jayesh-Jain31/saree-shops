const esc = (str) => {
    if (!str) return ''
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`
const imgUrl = (item) => String(item?.product_details?.image?.[0] || item?.variant?.image || '').replace(/^http:\/\//i, 'https://')

// Order confirmation email — normal-size photo, full information.
const orderConfirmationTemplate = ({ orderId, items = [], totalAmt, subTotalAmt = 0, discountAmt = 0, bundleDiscount = 0, couponCode = '', couponDiscount = 0, walletDeduction = 0, payment_status, prepaidAmount = 0, codAmount = 0, codFee = 0, deliveryCharge = 0, customerName = '', address = null, orderDate = null, trackingId = '', courierName = '' }) => {
    const dateText = (orderDate ? new Date(orderDate) : new Date()).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    const eta = new Date(Date.now() + 5 * 86400000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    const subtotal = Number(subTotalAmt) || items.reduce((s, i) => s + (Number(i.offerPrice ?? i.price) || 0) * (Number(i.quantity) || 1), 0)
    const wallet = Number(walletDeduction) || 0
    // totalAmt is the remainder after wallet; grand total adds it back.
    const grandTotal = (Number(totalAmt) || 0) + wallet
    const paymentLabel = payment_status === 'WALLET' ? 'Wallet — paid in full'
        : payment_status === 'CASH ON DELIVERY' ? (wallet > 0 ? 'Wallet + Cash on Delivery' : 'Cash on Delivery')
        : wallet > 0 ? 'Wallet + Online' : 'Online — paid in full'

    const itemRows = items.map(item => {
        const qty = Number(item.quantity) || 1
        const unit = Number(item.offerPrice ?? item.price) || 0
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

    const row = (label, value, bold = false) => `<tr><td style="padding:7px 0;font-size:14px;color:#6b7263;">${label}</td><td style="padding:7px 0;font-size:14px;color:#2f3a2c;text-align:right;">${bold ? `<strong>${value}</strong>` : value}</td></tr>`

    return `
    <div style="background:#E5E8CE;padding:24px 12px;font-family:Georgia,'Times New Roman',serif;">
      <div style="max-width:600px;margin:0 auto;background:#fbfbf4;border-radius:18px;overflow:hidden;border:1px solid #dfe3cf;">
        <div style="background:#789575;padding:26px 24px;text-align:center;">
            <p style="margin:0 0 6px;color:#E5E8CE;font-size:13px;letter-spacing:3px;">AKSHARA COLLECTION</p>
            <h1 style="color:#ffffff;margin:0;font-size:27px;font-weight:normal;">Order Confirmed</h1>
            <p style="margin:8px 0 0;color:#E5E8CE;font-size:14px;">Timeless Sarees, Crafted with Grace</p>
        </div>
        <div style="padding:24px;">
            <p style="color:#2f3a2c;font-size:16px;margin:0 0 14px;">Namaste${customerName ? ` ${esc(customerName)}` : ''}, your order has been placed successfully. Thank you for shopping with us.</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;margin:0 0 18px;">
                <tr><td style="padding:14px 16px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        ${row('Order ID', esc(orderId), true)}
                        ${row('Order date', dateText)}
                        ${row('Expected delivery', `By ${eta} (3–5 days)`)}
                        ${row('Payment method', paymentLabel)}
                        ${wallet > 0 ? row('Paid from wallet', inr(wallet)) : ''}
                        ${payment_status === 'CASH ON DELIVERY' ? row('Pay on delivery', inr(codAmount), true) : payment_status === 'WALLET' ? row('Amount paid', inr(wallet), true) : row('Paid online', inr(prepaidAmount || totalAmt), true)}
                        ${row('Tracking ID (AWB)', trackingId ? esc(trackingId) : 'Will be shared when shipped', Boolean(trackingId))}
                        ${courierName ? row('Courier', esc(courierName)) : ''}
                    </table>
                </td></tr>
            </table>
            <p style="margin:0 0 10px;font-size:13px;letter-spacing:2px;color:#789575;">YOUR ITEMS</p>
            ${itemRows}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E5E8CE;border-radius:12px;margin:6px 0 18px;">
                <tr><td style="padding:16px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        ${row('Subtotal', inr(subtotal))}
                        ${Number(bundleDiscount) > 0 ? row('Combo savings', `− ${inr(bundleDiscount)}`) : ''}
                        ${Number(couponDiscount) > 0 ? row(`Coupon${couponCode ? ` (${esc(couponCode)})` : ''}`, `− ${inr(couponDiscount)}`) : ''}
                        ${!(Number(bundleDiscount) > 0) && !(Number(couponDiscount) > 0) && Number(discountAmt) > 0 ? row('Discount', `− ${inr(discountAmt)}`) : ''}
                        ${row('Delivery charge', Number(deliveryCharge) > 0 ? inr(deliveryCharge) : 'FREE')}
                        ${row('Grand total', inr(grandTotal), true)}
                        ${wallet > 0 ? row('Wallet used', `− ${inr(wallet)}`) : ''}
                        ${payment_status === 'CASH ON DELIVERY' && Number(codFee) > 0 ? row('COD fee (on delivery)', inr(codFee)) : ''}
                        <tr><td colspan="2" style="border-top:1px solid #c9d2ae;padding-top:4px;"></td></tr>
                        ${payment_status === 'WALLET' ? row('Paid from wallet', inr(wallet), true) : payment_status === 'CASH ON DELIVERY' ? '' : row('Paid online', inr(prepaidAmount || totalAmt), true)}
                        ${payment_status === 'CASH ON DELIVERY' ? row('Total to pay on delivery', inr(codAmount), true) : ''}
                    </table>
                </td></tr>
            </table>
            ${address ? `<div style="background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;padding:16px;margin:0 0 16px;">
                <p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#789575;">DELIVERY ADDRESS</p>
                <p style="margin:0;font-size:14px;color:#2f3a2c;">${esc(address.name || customerName)}<br>${esc([address.address_line, address.landmark, address.city, address.state, address.pincode].filter(Boolean).join(', '))}${address.mobile ? `<br>Mobile: ${esc(address.mobile)}` : ''}</p>
            </div>` : ''}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
                <tr>
                    <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;"><p style="margin:0;font-size:20px;">🚚</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Delivery in<br>3–5 days</p></td>
                    <td width="4"></td>
                    <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;"><p style="margin:0;font-size:20px;">↩️</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Easy<br>7-day return</p></td>
                    <td width="4"></td>
                    <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;"><p style="margin:0;font-size:20px;">✨</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Premium<br>quality checked</p></td>
                </tr>
            </table>
            <p style="text-align:center;margin:0 0 10px;">
                <a href="https://saree-shops-iota.vercel.app/track-order?orderId=${encodeURIComponent(orderId || '')}" style="display:inline-block;background:#789575;color:#ffffff;text-decoration:none;padding:14px 34px;border-radius:999px;font-size:15px;">Track Your Order</a>
            </p>
            <p style="text-align:center;margin:0;">
                <a href="https://wa.me/919530097616?text=${encodeURIComponent(`Namaste, my order ${orderId || ''} ke baare me help chahiye`)}" style="display:inline-block;background:#ffffff;color:#2f3a2c;border:1px solid #789575;text-decoration:none;padding:12px 28px;border-radius:999px;font-size:14px;">Help on WhatsApp</a>
            </p>
            <p style="color:#6b7263;font-size:12px;text-align:center;margin:16px 0 0;">We will email you again when your order is shipped, out for delivery and delivered. If anything is wrong, contact us within 7 days for return/exchange.</p>
        </div>
        <div style="background:#789575;padding:18px;text-align:center;">
            <p style="margin:0;color:#E5E8CE;font-size:13px;">Thank you for shopping with Akshara Collection</p>
            <p style="margin:6px 0 0;color:#E5E8CE;font-size:12px;">Instagram @sareeofcollection &nbsp;|&nbsp; WhatsApp +91 95300 97616</p>
        </div>
      </div>
    </div>`
}

export default orderConfirmationTemplate
