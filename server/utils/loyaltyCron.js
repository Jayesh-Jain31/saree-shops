import OrderModel from '../models/order.model.js'
import SettingModel from '../models/settings.model.js'
import { createNotification } from './notificationHelper.js'
import { creditWalletInternal } from '../controllers/wallet.controller.js'

const getReturnPeriodDays = async () => {
    try {
        const setting = await SettingModel.findOne({ key: 'loyalty_return_period_days' }).lean()
        const days = parseInt(setting?.value)
        return Number.isFinite(days) ? Math.min(365, Math.max(0, days)) : 7
    } catch { return 7 }
}

const getPointValue = async () => {
    try {
        const setting = await SettingModel.findOne({ key: 'loyalty_point_value' }).lean()
        const value = parseFloat(setting?.value)
        return Number.isFinite(value) && value > 0 && value <= 10 ? value : 0.25
    } catch { return 0.25 }
}

export const processLoyaltyRewards = async () => {
    try {
        const returnPeriodDays = await getReturnPeriodDays()
        const deliveredCutoff = new Date(Date.now() - returnPeriodDays * 24 * 60 * 60 * 1000)
        const eligibleOrders = await OrderModel.find({
            loyaltyPointsPending: { $gt: 0 },
            loyaltyPointsProcessed: { $ne: true },
            orderStatus: 'Delivered',
            deliveredAt: { $ne: null, $lte: deliveredCutoff },
        }).limit(200).lean()
        if (!eligibleOrders.length) return
        const pointValue = await getPointValue()

        for (const order of eligibleOrders) {
            const points = Math.floor(Number(order.loyaltyPointsPending) || 0)
            const rupeeValue = Math.round(points * pointValue * 100) / 100
            // Atomically claim before crediting so concurrent cron runs cannot
            // credit the same delivered order twice.
            const claimed = await OrderModel.findOneAndUpdate(
                { _id: order._id, orderStatus: 'Delivered', loyaltyPointsProcessed: { $ne: true } },
                { $set: { loyaltyPointsProcessed: true } },
                { new: true }
            ).lean()
            if (!claimed) continue
            if (rupeeValue <= 0) continue
            try {
                await creditWalletInternal(order.userId, rupeeValue, `Loyalty reward — ${points} pts for order ${order.orderId}`, order.orderId)
                createNotification(order.userId, `₹${rupeeValue} loyalty reward credited to your wallet for order ${order.orderId}!`, 'success', '/dashboard/wallet').catch(() => {})
            } catch {
                // Release the claim for a later retry.
                await OrderModel.updateOne({ _id: order._id }, { $set: { loyaltyPointsProcessed: false } }).catch(() => {})
            }
        }
    } catch {}
}

export const startLoyaltyCron = () => {
    setTimeout(() => processLoyaltyRewards().catch(() => {}), 10000)
    setInterval(() => processLoyaltyRewards().catch(() => {}), 6 * 60 * 60 * 1000)
}
