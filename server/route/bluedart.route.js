import { Router } from 'express'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import {
    createBluedartOrder,
    getBluedartTracking,
    bluedartWebhookController,
} from '../controllers/bluedart.controller.js'

const bluedartRouter = Router()

// Public — Blue Dart calls this directly (no auth, optional webhook secret)
bluedartRouter.post('/webhook', bluedartWebhookController)

// Admin only
bluedartRouter.post('/create-order', auth, admin, createBluedartOrder)
bluedartRouter.get('/track',         auth, admin, getBluedartTracking)

export default bluedartRouter
