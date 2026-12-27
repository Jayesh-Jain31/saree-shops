const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Shared premium email wrapper — sage brand, full information rows.
export const premiumEmail = ({ title, greeting = '', intro = '', rows = [], note = '', orderId = '', items = [], ctaText = 'Track Your Order', ctaUrl = '' }) => `
<div style="background:#E5E8CE;padding:24px 12px;font-family:Georgia,'Times New Roman',serif;">
  <div style="max-width:600px;margin:auto;background:#fbfbf4;border-radius:18px;overflow:hidden;border:1px solid #dfe3cf;">
    <div style="background:#789575;padding:26px 24px;text-align:center;">
        <p style="margin:0 0 6px;color:#E5E8CE;font-size:13px;letter-spacing:3px;">AKSHARA COLLECTION</p>
        <h1 style="color:#ffffff;margin:0;font-size:27px;font-weight:normal;">${esc(title)}</h1>
        <p style="margin:8px 0 0;color:#E5E8CE;font-size:14px;">Timeless Sarees, Crafted with Grace</p>
    </div>
    <div style="padding:24px;">
        ${greeting ? `<p style="font-size:16px;color:#2f3a2c;margin:0 0 10px;">${esc(greeting)}</p>` : ''}
        ${intro ? `<p style="font-size:15px;color:#2f3a2c;margin:0 0 18px;">${esc(intro)}</p>` : ''}
        ${items.length ? `<p style="margin:0 0 10px;font-size:13px;letter-spacing:2px;color:#789575;">PRODUCT</p>${items.map(item => {
            const img = String(item?.product_details?.image?.[0] || item?.variant?.image || '').replace(/^http:\/\//i, 'https://')
            const qty = Number(item?.quantity) || 1
            const unit = Number(item?.offerPrice ?? item?.price) || 0
            return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;overflow:hidden;"><tr><td width="96" style="padding:0;vertical-align:top;">${img ? `<img src="${esc(img)}" alt="${esc(item?.product_details?.name || 'Saree')}" width="96" style="display:block;width:96px;height:120px;object-fit:cover;" />` : ''}</td><td style="padding:14px;vertical-align:top;"><p style="margin:0 0 4px;font-size:16px;color:#2f3a2c;"><strong>${esc(item?.product_details?.name || 'Saree')}</strong></p>${item?.variant?.name ? `<p style="margin:0 0 4px;font-size:13px;color:#789575;">Colour / Variant: ${esc(item.variant.name)}</p>` : ''}<p style="margin:0 0 4px;font-size:13px;color:#6b7263;">Price: ₹${unit.toLocaleString('en-IN')} &nbsp;|&nbsp; Quantity: ${qty}</p><p style="margin:0;font-size:15px;color:#2f3a2c;">Item total: <strong>₹${(unit * qty).toLocaleString('en-IN')}</strong></p></td></tr></table>`
        }).join('')}` : ''}
        ${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;margin:0 0 18px;"><tr><td style="padding:14px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${rows.map(([label, value, bold]) => `<tr><td style="padding:7px 0;font-size:14px;color:#6b7263;">${esc(label)}</td><td style="padding:7px 0;font-size:14px;color:#2f3a2c;text-align:right;">${bold ? `<strong>${esc(value)}</strong>` : esc(value)}</td></tr>`).join('')}
        </table></td></tr></table>` : ''}
        ${note ? `<p style="font-size:14px;color:#6b7263;margin:0 0 18px;">${esc(note)}</p>` : ''}
        <p style="text-align:center;margin:0 0 10px;">
            <a href="${esc(ctaUrl || `https://saree-shops-iota.vercel.app/track-order${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ''}`)}" style="display:inline-block;background:#789575;color:#ffffff;text-decoration:none;padding:13px 32px;border-radius:999px;font-size:15px;">${esc(ctaText)}</a>
        </p>
        <p style="text-align:center;margin:0;">
            <a href="https://wa.me/919530097616" style="display:inline-block;background:#ffffff;color:#2f3a2c;border:1px solid #789575;text-decoration:none;padding:11px 26px;border-radius:999px;font-size:14px;">Help on WhatsApp</a>
        </p>
    </div>
    <div style="background:#789575;padding:18px;text-align:center;">
        <p style="margin:0;color:#E5E8CE;font-size:13px;">Thank you for shopping with Akshara Collection</p>
        <p style="margin:6px 0 0;color:#E5E8CE;font-size:12px;">Instagram @sareeofcollection &nbsp;|&nbsp; WhatsApp +91 95300 97616</p>
    </div>
  </div>
</div>`

export default premiumEmail
