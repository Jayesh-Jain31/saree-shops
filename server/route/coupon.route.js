import { Router } from 'express'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import {
    validateCouponController,
    getBagCouponsController,
    getActiveCouponsPublic,
    getAllCouponsController,
    createCouponController,
    updateCouponController,
    deleteCouponController,
    exportCouponsCsv,
} from '../controllers/coupon.controller.js'

const couponRouter = Router()

// Public (no auth needed)
couponRouter.get('/active', getActiveCouponsPublic)

// User
couponRouter.post('/validate', auth, validateCouponController)
couponRouter.post('/bag', auth, getBagCouponsController)

// Admin
couponRouter.get('/all', auth, admin, getAllCouponsController)
couponRouter.get('/export.csv', auth, admin, exportCouponsCsv)
couponRouter.post('/create', auth, admin, createCouponController)
couponRouter.put('/update', auth, admin, updateCouponController)
couponRouter.delete('/delete', auth, admin, deleteCouponController)

export default couponRouter
