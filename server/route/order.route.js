import { Router } from 'express'
import auth from '../middleware/auth.js'
import {
    CashOnDeliveryOrderController,
    getOrderDetailsController,
    getOrderByIdController,
    cancelOrderController,
    razorpayOrderController,
    razorpayVerifyController,
    partialCodOrderController,
    partialCodVerifyController,
    updateOrderAddressController,
} from '../controllers/order.controller.js'

const orderRouter = Router()

orderRouter.post("/cash-on-delivery", auth, CashOnDeliveryOrderController)
orderRouter.get("/order-list", auth, getOrderDetailsController)
orderRouter.get("/order-details/:id", auth, getOrderByIdController)
orderRouter.put("/cancel/:id", auth, cancelOrderController)
orderRouter.put("/update-address/:id", auth, updateOrderAddressController)

orderRouter.post('/razorpay', auth, razorpayOrderController)
orderRouter.post('/razorpay-verify', auth, razorpayVerifyController)

const legacyPartialCodDisabled = (req, res) => res.status(410).json({ message: 'Partial COD is available only inside Razorpay Magic Checkout when enabled for this store.', error: true, success: false })
orderRouter.post('/partial-cod', auth, legacyPartialCodDisabled)
orderRouter.post('/partial-cod-verify', auth, legacyPartialCodDisabled)

export default orderRouter
