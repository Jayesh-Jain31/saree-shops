const esc = (str) => {
    if (!str) return ''
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`
const imgUrl = (item) => {
    const raw = item?.product_details?.image?.[0] || item?.variant?.image || ''
    return String(raw).replace(/^http:\/\//i, 'https://')
}

// Premium order confirmation email — sage brand colours, big saree photo.
const orderConfirmationTemplate = ({ orderId, items = [], totalAmt, payment_status, prepaidAmount = 0, codAmount = 0, codFee = 0, deliveryCharge = 0, customerName = '', address = null }) => {
    const hero = imgUrl(items[0])
    const itemCards = items.map(item => `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;background:#ffffff;border:1px solid #dfe3cf;border-radius:14px;overflow:hidden;">
            <tr>
                <td width="128" style="padding:0;vertical-align:top;">
                    ${imgUrl(item) ? `<img src="${esc(imgUrl(item))}" alt="${esc(item.product_details?.name || 'Saree')}" width="128" style="display:block;width:128px;height:160px;object-fit:cover;" />` : ''}
                </td>
                <td style="padding:16px;vertical-align:top;font-family:Georgia,'Times New Roman',serif;">
                    <p style="margin:0 0 6px;font-size:18px;color:#2f3a2c;">${esc(item.product_details?.name || 'Saree')}</p>
                    ${item.variant?.name ? `<p style="margin:0 0 6px;font-size:13px;color:#789575;">${esc(item.variant.name)}</p>` : ''}
                    <p style="margin:0 0 6px;font-size:13px;color:#6b7263;">Quantity: ${Number(item.quantity) || 1}</p>
                    <p style="margin:0;font-size:16px;color:#2f3a2c;"><strong>${inr((Number(item.offerPrice ?? item.price) || 0) * (Number(item.quantity) || 1))}</strong></p>
                </td>
            </tr>
        </table>`).join('')

    const paymentLine = payment_status === 'CASH ON DELIVERY'
        ? `Pay on delivery: <strong>${inr(codAmount)}</strong>${Number(codFee) > 0 ? `<br><span style="color:#6b7263;font-size:13px;">Includes COD fee ${inr(codFee)}</span>` : ''}`
        : `Paid online: <strong>${inr(prepaidAmount || totalAmt)}</strong>`

    return `
    <div style="background:#E5E8CE;padding:24px 12px;font-family:Georgia,'Times New Roman',serif;">
      <div style="max-width:600px;margin:0 auto;background:#fbfbf4;border-radius:18px;overflow:hidden;border:1px solid #dfe3cf;">
        <div style="background:#789575;padding:28px 24px;text-align:center;">
            <p style="margin:0 0 6px;color:#E5E8CE;font-size:13px;letter-spacing:3px;">AKSHARA COLLECTION</p>
            <h1 style="color:#ffffff;margin:0;font-size:28px;font-weight:normal;">Order Confirmed</h1>
            <p style="margin:8px 0 0;color:#E5E8CE;font-size:14px;">Timeless Sarees, Crafted with Grace</p>
        </div>
        ${hero ? `<img src="${esc(hero)}" alt="Your saree" width="600" style="display:block;width:100%;max-height:520px;object-fit:cover;" />` : ''}
        <div style="padding:26px 24px;">
            <p style="color:#2f3a2c;font-size:16px;margin:0 0 6px;">Namaste${customerName ? ` ${esc(customerName)}` : ''}, your order has been placed successfully.</p>
            <p style="color:#6b7263;font-size:14px;margin:0 0 22px;">Order ID: <strong style="color:#2f3a2c;">${esc(orderId)}</strong></p>
            ${itemCards}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E5E8CE;border-radius:14px;margin:6px 0 18px;">
                <tr><td style="padding:18px;text-align:center;">
                    <p style="margin:0;color:#6b7263;font-size:12px;letter-spacing:2px;">TOTAL AMOUNT</p>
                    <p style="margin:6px 0;color:#2f3a2c;font-size:30px;"><strong>${inr(totalAmt)}</strong></p>
                    <p style="margin:0;color:#2f3a2c;font-size:15px;">${paymentLine}</p>
                    ${Number(deliveryCharge) > 0 ? `<p style="margin:6px 0 0;color:#6b7263;font-size:13px;">Delivery charge ${inr(deliveryCharge)} included</p>` : `<p style="margin:6px 0 0;color:#6b7263;font-size:13px;">Delivery: FREE</p>`}
                </td></tr>
            </table>
            <p style="text-align:center;margin:0 0 8px;">
                <a href="https://saree-shops-iota.vercel.app/track-order?orderId=${encodeURIComponent(orderId || '')}" style="display:inline-block;background:#789575;color:#ffffff;text-decoration:none;padding:14px 34px;border-radius:999px;font-size:15px;">Track Your Order</a>
            </p>
            <p style="color:#6b7263;font-size:13px;text-align:center;margin:14px 0 0;">Payment: <strong>${payment_status === 'PAID' ? 'Online — paid in full' : payment_status === 'WALLET' ? 'Wallet' : 'Cash on Delivery'}</strong></p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0;">
                <tr>
                    <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;">
                        <p style="margin:0;font-size:20px;">🚚</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Delivery in<br>3–5 days</p>
                    </td>
                    <td width="4"></td>
                    <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;">
                        <p style="margin:0;font-size:20px;">↩️</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Easy<br>7-day return</p>
                    </td>
                    <td width="4"></td>
                    <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;">
                        <p style="margin:0;font-size:20px;">✨</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Premium<br>quality checked</p>
                    </td>
                </tr>
            </table>
            ${address ? `<div style="background:#ffffff;border:1px solid #dfe3cf;border-radius:14px;padding:16px;margin:16px 0 0;">
                <p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#789575;">DELIVERY ADDRESS</p>
                <p style="margin:0;font-size:14px;color:#2f3a2c;">${esc(address.name || customerName)}<br>${esc([address.address_line, address.city, address.state, address.pincode].filter(Boolean).join(', '))}${address.mobile ? `<br>Mobile: ${esc(address.mobile)}` : ''}</p>
            </div>` : ''}
            <p style="text-align:center;margin:20px 0 0;">
                <a href="https://wa.me/919530097616?text=${encodeURIComponent(`Namaste, my order ${orderId || ''} ke baare me help chahiye`)}" style="display:inline-block;background:#ffffff;color:#2f3a2c;border:1px solid #789575;text-decoration:none;padding:12px 28px;border-radius:999px;font-size:14px;">Help on WhatsApp</a>
            </p>
            <p style="color:#6b7263;font-size:12px;text-align:center;margin:16px 0 0;">We will email you again when your order is shipped and delivered.</p>
        </div>
        <div style="background:#789575;padding:18px;text-align:center;">
            <p style="margin:0;color:#E5E8CE;font-size:13px;">Thank you for shopping with Akshara Collection</p>
            <p style="margin:6px 0 0;color:#E5E8CE;font-size:12px;">Instagram @sareeofcollection</p>
        </div>
      </div>
    </div>`
}

export default orderConfirmationTemplate
