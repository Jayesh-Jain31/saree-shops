import { Router } from 'express'
import auth from '../middleware/auth.js'
import {
    CashOnDeliveryOrderController,
    getOrderDetailsController,
    getOrderByIdController,
    cancelOrderController,
    razorpayOrderController,
    razorpayVerifyController,
    walletPlaceOrderController,
    updateOrderAddressController,
} from '../controllers/order.controller.js'
import { trackOrderController } from '../controllers/orderTracking.controller.js'

const orderRouter = Router()
// Public tracking: order ID + phone verified in the controller, rate-limited in server/index.js
orderRouter.post('/track', trackOrderController)
orderRouter.post('/cash-on-delivery', auth, CashOnDeliveryOrderController)
orderRouter.get('/order-list', auth, getOrderDetailsController)
orderRouter.get('/order-details/:id', auth, getOrderByIdController)
orderRouter.put('/cancel/:id', auth, cancelOrderController)
orderRouter.put('/update-address/:id', auth, updateOrderAddressController)
orderRouter.post('/razorpay', auth, razorpayOrderController)
orderRouter.post('/razorpay-verify', auth, razorpayVerifyController)
orderRouter.post('/wallet-place', auth, walletPlaceOrderController)

const legacyPartialCodDisabled = (req, res) => res.status(410).json({ message: 'Please place your order through checkout: pay online in full or choose Cash on Delivery.', error: true, success: false })
orderRouter.post('/partial-cod', auth, legacyPartialCodDisabled)
orderRouter.post('/partial-cod-verify', auth, legacyPartialCodDisabled)

export default orderRouter
