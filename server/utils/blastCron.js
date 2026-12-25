import ScheduledBlastModel from '../models/scheduledBlast.model.js'
import UserModel from '../models/user.model.js'
import CouponModel from '../models/coupon.model.js'
import { sendFreeTextWhatsApp } from './whatsapp.js'

const MAX_RECIPIENTS = 5000
let running = false

const runBlasts = async () => {
    if (running) return
    running = true
    try {
        const now = new Date()
        const dueIds = await ScheduledBlastModel.find({
            status: 'pending',
            scheduledAt: { $lte: now }
        }).select('_id').limit(20).lean()

        for (const { _id } of dueIds) {
            // Atomically claim the blast so overlapping cron ticks (or two
            // server instances) cannot send it twice.
            const blast = await ScheduledBlastModel.findOneAndUpdate(
                { _id, status: 'pending' },
                { status: 'sending' },
                { new: true }
            ).lean()
            if (!blast) continue
            console.log(`[BlastCron] Starting blast "${blast.couponCode}" scheduled for ${blast.scheduledAt}`)

            try {
                const coupon = await CouponModel.findOne({ code: blast.couponCode, isActive: true }).lean()
                const couponUsable = coupon &&
                    (!coupon.expiresAt || new Date(coupon.expiresAt) > new Date()) &&
                    (coupon.usageLimit === null || coupon.usageLimit === undefined || (coupon.usageCount || 0) < coupon.usageLimit)
                if (!couponUsable) {
                    await ScheduledBlastModel.updateOne(
                        { _id: blast._id, status: 'sending' },
                        { status: 'failed', sentAt: new Date(), sentCount: 0, failedCount: 0 }
                    )
                    console.warn(`[BlastCron] Coupon "${blast.couponCode}" not found/inactive/expired — blast failed`)
                    continue
                }

                const users = await UserModel.find({ mobile: { $nin: [null, ''] }, status: 'Active' })
                    .select('mobile name').limit(MAX_RECIPIENTS).lean()
                let sent = 0, failed = 0

                for (const user of users) {
                    const personalised = String(blast.message || '')
                        .replace(/{{name}}/gi, user.name || 'Customer')
                        .replace(/{{code}}/gi, coupon.code)
                        .slice(0, 4096)
                    const result = await sendFreeTextWhatsApp(user.mobile, personalised)
                    if (result?.ok) sent++; else failed++
                    await new Promise(r => setTimeout(r, 120))
                }

                await ScheduledBlastModel.updateOne(
                    { _id: blast._id, status: 'sending' },
                    {
                        // Truthful status: "sent" only if someone was reached
                        // (or there was nobody to send to).
                        status: sent > 0 || users.length === 0 ? 'sent' : 'failed',
                        sentAt: new Date(),
                        sentCount: sent,
                        failedCount: failed,
                    }
                )
                console.log(`[BlastCron] Blast "${blast.couponCode}" done — sent: ${sent}, failed: ${failed}`)
            } catch (err) {
                await ScheduledBlastModel.updateOne(
                    { _id: blast._id, status: 'sending' },
                    { status: 'failed', sentAt: new Date() }
                ).catch(() => {})
                console.error(`[BlastCron] Blast "${blast.couponCode}" error:`, err.message)
            }
        }
    } catch (err) {
        console.error('[BlastCron] Error:', err.message)
    } finally {
        running = false
    }
}

export const startBlastCron = () => {
    setTimeout(() => runBlasts().catch(() => {}), 5000)
    setInterval(() => runBlasts().catch(() => {}), 60 * 1000)
    console.log('[BlastCron] Started — checks every minute')
}
