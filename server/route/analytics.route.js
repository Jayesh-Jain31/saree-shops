import { Router } from 'express'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import {
    getAnalyticsController,
    getAllOrdersAdminController,
    updateOrderStatusAdminController,
    cancelOrderAdminController,
    getOrderDetailAdminController,
    getCustomersAdminController,
    exportCustomersCsvController,
    exportOrdersCsvController,
    getAuditLogsController,
    getCustomerDetailAdmin,
    toggleCustomerCOD,
    updateCustomerStatus,
    adminWalletAdjust,
    getReturnAnalyticsController,
    whatsappBroadcastController,
    couponBlastController,
    getCustomerLoyaltyController,
    getReferralInfoController,
    abandonedCartRecoveryController,
    abandonedCartStatsController
} from '../controllers/analytics.controller.js'

const analyticsRouter = Router()

analyticsRouter.get("/dashboard", auth, admin, getAnalyticsController)
analyticsRouter.post("/orders", auth, admin, getAllOrdersAdminController)
analyticsRouter.get("/orders", auth, admin, getAllOrdersAdminController)
analyticsRouter.get("/orders/export.csv", auth, admin, exportOrdersCsvController)
// Both forms are supported: /order-status/:orderId {status} and the legacy
// /order-status {orderId, status}.
analyticsRouter.put("/order-status/:orderId", auth, admin, updateOrderStatusAdminController)
analyticsRouter.put("/order-status", auth, admin, updateOrderStatusAdminController)
analyticsRouter.put("/order-cancel/:orderId", auth, admin, cancelOrderAdminController)
analyticsRouter.get("/order-detail", auth, admin, getOrderDetailAdminController)
analyticsRouter.get("/order-detail/:orderId", auth, admin, getOrderDetailAdminController)
analyticsRouter.get("/customers", auth, admin, getCustomersAdminController)
analyticsRouter.get("/customers/export.csv", auth, admin, exportCustomersCsvController)
analyticsRouter.get("/audit-logs", auth, admin, getAuditLogsController)
analyticsRouter.get("/customer/:userId", auth, admin, getCustomerDetailAdmin)
analyticsRouter.put("/customer/:userId/cod", auth, admin, toggleCustomerCOD)
analyticsRouter.put("/customer/:userId/status", auth, admin, updateCustomerStatus)
analyticsRouter.post("/customer/:userId/wallet", auth, admin, adminWalletAdjust)
analyticsRouter.get("/return-analytics", auth, admin, getReturnAnalyticsController)
analyticsRouter.post("/whatsapp-broadcast", auth, admin, whatsappBroadcastController)
analyticsRouter.post("/coupon-blast", auth, admin, couponBlastController)
analyticsRouter.get("/my-loyalty", auth, getCustomerLoyaltyController)
analyticsRouter.get("/my-referral", auth, getReferralInfoController)
analyticsRouter.post("/abandoned-cart-recovery", auth, admin, abandonedCartRecoveryController)
analyticsRouter.get("/abandoned-cart-stats", auth, admin, abandonedCartStatsController)

export default analyticsRouter
