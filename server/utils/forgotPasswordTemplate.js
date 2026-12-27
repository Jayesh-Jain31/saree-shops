const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const forgotPasswordTemplate = ({ name, otp }) => `
<div style="background:#E5E8CE;padding:24px 12px;font-family:Georgia,'Times New Roman',serif;">
  <div style="max-width:600px;margin:auto;background:#fbfbf4;border-radius:18px;overflow:hidden;border:1px solid #dfe3cf;">
    <div style="background:#789575;padding:26px 24px;text-align:center;">
        <p style="margin:0 0 6px;color:#E5E8CE;font-size:13px;letter-spacing:3px;">AKSHARA COLLECTION</p>
        <h1 style="color:#ffffff;margin:0;font-size:27px;font-weight:normal;">Reset Your Password</h1>
        <p style="margin:8px 0 0;color:#E5E8CE;font-size:14px;">Timeless Sarees, Crafted with Grace</p>
    </div>
    <div style="padding:24px;text-align:center;">
        <p style="font-size:16px;color:#2f3a2c;margin:0 0 10px;">Namaste ${esc(name || '')},</p>
        <p style="font-size:15px;color:#2f3a2c;margin:0 0 20px;">You asked to reset your password. Use this OTP on the Akshara Collection website:</p>
        <div style="background:#E5E8CE;border:1px solid #c9d2ae;border-radius:14px;padding:20px;margin:0 0 18px;">
            <p style="margin:0 0 6px;font-size:12px;letter-spacing:3px;color:#789575;">YOUR OTP</p>
            <p style="margin:0;font-size:36px;letter-spacing:8px;color:#2f3a2c;"><strong>${esc(otp)}</strong></p>
        </div>
        <p style="font-size:14px;color:#6b7263;margin:0 0 8px;">This OTP is valid for <strong>15 minutes</strong> only.</p>
        <p style="font-size:13px;color:#6b7263;margin:0;">If you did not ask for this, ignore this email — your password will not change. Never share this OTP with anyone.</p>
        <p style="margin:20px 0 0;"><a href="https://saree-shops-iota.vercel.app/forgot-password" style="display:inline-block;background:#789575;color:#ffffff;text-decoration:none;padding:13px 32px;border-radius:999px;font-size:15px;">Reset Password</a></p>
    </div>
    <div style="background:#789575;padding:18px;text-align:center;">
        <p style="margin:0;color:#E5E8CE;font-size:13px;">Thank you for shopping with Akshara Collection</p>
        <p style="margin:6px 0 0;color:#E5E8CE;font-size:12px;">Instagram @sareeofcollection &nbsp;|&nbsp; WhatsApp +91 95300 97616</p>
    </div>
  </div>
</div>`

export default forgotPasswordTemplate
