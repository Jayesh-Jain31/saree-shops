import { Router } from 'express'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import {
    createDelhiveryOrder,
    getDelhiveryTracking,
    delhiveryWebhookController,
} from '../controllers/delhivery.controller.js'

const delhiveryRouter = Router()

// Public — Delhivery calls this directly (no auth, optional webhook secret)
delhiveryRouter.post('/webhook', delhiveryWebhookController)

// Admin only
delhiveryRouter.post('/create-order', auth, admin, createDelhiveryOrder)
delhiveryRouter.get('/track',         auth, admin, getDelhiveryTracking)

export default delhiveryRouter
