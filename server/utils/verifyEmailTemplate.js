const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const verifyEmailTemplate = ({ name, url }) => `
<div style="background:#E5E8CE;padding:24px 12px;font-family:Georgia,'Times New Roman',serif;">
  <div style="max-width:600px;margin:auto;background:#fbfbf4;border-radius:18px;overflow:hidden;border:1px solid #dfe3cf;">
    <div style="background:#789575;padding:26px 24px;text-align:center;">
        <p style="margin:0 0 6px;color:#E5E8CE;font-size:13px;letter-spacing:3px;">AKSHARA COLLECTION</p>
        <h1 style="color:#ffffff;margin:0;font-size:27px;font-weight:normal;">Welcome to Akshara Collection</h1>
        <p style="margin:8px 0 0;color:#E5E8CE;font-size:14px;">Timeless Sarees, Crafted with Grace</p>
    </div>
    <div style="padding:24px;text-align:center;">
        <p style="font-size:16px;color:#2f3a2c;margin:0 0 10px;">Namaste ${esc(name || '')}, welcome to our family ✨</p>
        <p style="font-size:15px;color:#2f3a2c;margin:0 0 18px;">Your account is ready. Please verify your email to start shopping premium sarees with Cash on Delivery and easy 7-day return.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">
            <tr>
                <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;"><p style="margin:0;font-size:20px;">🚚</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Pan-India<br>delivery</p></td>
                <td width="4"></td>
                <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;"><p style="margin:0;font-size:20px;">💵</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Cash on<br>Delivery</p></td>
                <td width="4"></td>
                <td width="33%" style="text-align:center;padding:12px 6px;background:#ffffff;border:1px solid #dfe3cf;border-radius:12px;"><p style="margin:0;font-size:20px;">↩️</p><p style="margin:6px 0 0;font-size:12px;color:#2f3a2c;">Easy<br>7-day return</p></td>
            </tr>
        </table>
        <p style="margin:0 0 14px;"><a href="${esc(url)}" style="display:inline-block;background:#789575;color:#ffffff;text-decoration:none;padding:14px 36px;border-radius:999px;font-size:15px;">Verify My Email</a></p>
        <p style="font-size:13px;color:#6b7263;margin:0 0 6px;">Button not working? Copy this link:</p>
        <p style="font-size:12px;color:#789575;word-break:break-all;margin:0 0 14px;">${esc(url)}</p>
        <p style="font-size:13px;color:#6b7263;margin:0;">If you did not create this account, ignore this email.</p>
    </div>
    <div style="background:#789575;padding:18px;text-align:center;">
        <p style="margin:0;color:#E5E8CE;font-size:13px;">Thank you for joining Akshara Collection</p>
        <p style="margin:6px 0 0;color:#E5E8CE;font-size:12px;">Instagram @sareeofcollection &nbsp;|&nbsp; WhatsApp +91 95300 97616</p>
    </div>
  </div>
</div>`

export default verifyEmailTemplate
