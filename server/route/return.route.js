import { Router } from "express"
import auth from "../middleware/auth.js"
import { admin } from "../middleware/Admin.js"
import {
    createReturnRequest,
    getMyReturns,
    getReturnByOrderId,
    getAllReturnsAdmin,
    updateReturnStatus,
    retryReturnRefund,
    exportReturnsCsv
} from "../controllers/return.controller.js"

const returnRouter = Router()

returnRouter.post('/create', auth, createReturnRequest)
returnRouter.get('/my-returns', auth, getMyReturns)
returnRouter.get('/order/:orderId', auth, getReturnByOrderId)
returnRouter.get('/admin/all', auth, admin, getAllReturnsAdmin)
returnRouter.get('/admin/export.csv', auth, admin, exportReturnsCsv)
returnRouter.put('/admin/update/:returnId', auth, admin, updateReturnStatus)
returnRouter.put('/admin/retry-refund/:returnId', auth, admin, retryReturnRefund)

export default returnRouter
