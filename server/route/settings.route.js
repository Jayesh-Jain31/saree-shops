import { Router } from 'express'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import {
    getSettingsController,
    getAdminSettingsController,
    updateSettingController,
    testEmailController,
    testTelegramController,
} from '../controllers/settings.controller.js'
import { sendOrderConfirmationWhatsApp, sendCODVerificationWhatsApp, testWhatsAppConnection } from '../utils/whatsapp.js'

const settingsRouter = Router()

settingsRouter.get('/get', getSettingsController)
settingsRouter.get('/get-admin', auth, admin, getAdminSettingsController)
settingsRouter.put('/update', auth, admin, updateSettingController)
settingsRouter.post('/test-email', auth, admin, testEmailController)
settingsRouter.post('/test-telegram', auth, admin, testTelegramController)

settingsRouter.post('/whatsapp-test-connection', auth, admin, async (req, res) => {
    try {
        const result = await testWhatsAppConnection()
        if (!result.ok) {
            return res.status(400).json({
                message: result.error,
                data: { ok: false, error: result.error, configured: Boolean(result.configured) },
                error: true, success: false,
            })
        }
        return res.json({
            message: `Connected! Number: ${result.displayPhoneNumber || 'N/A'} | Name: ${result.verifiedName || 'N/A'}`,
            data: { ok: true, error: null, configured: true },
            error: false, success: true
        })
    } catch {
        return res.status(500).json({ message: 'WhatsApp test failed. Please check the saved credentials.', error: true, success: false })
    }
})

settingsRouter.post('/test-whatsapp', auth, admin, async (req, res) => {
    try {
        const { mobile, template = 'order_confirmation' } = req.body || {}
        if (!mobile || String(mobile).replace(/\D/g, '').length < 10) {
            return res.status(400).json({ message: 'A valid mobile number is required', error: true, success: false })
        }

        let result
        if (template === 'order_confirmation') {
            result = await sendOrderConfirmationWhatsApp({
                mobile,
                name: 'Test Customer',
                orderId: 'ORD-TEST-001',
                totalAmt: 999,
                paymentMethod: 'PAID'
            })
        } else if (template === 'cod_verification') {
            result = await sendCODVerificationWhatsApp({
                mobile,
                name: 'Test Customer',
                orderId: 'ORD-TEST-001',
                totalAmt: 999
            })
        } else {
            return res.status(400).json({ message: 'Unknown WhatsApp template', error: true, success: false })
        }

        if (!result?.ok) {
            return res.status(502).json({
                message: `Test WhatsApp failed: ${result?.error || 'not sent'}`,
                data: { ok: false, error: result?.error || 'not sent' },
                error: true, success: false,
            })
        }
        return res.json({
            message: 'Test WhatsApp sent.',
            data: { ok: true, error: null, id: result.id },
            error: false, success: true,
        })
    } catch {
        return res.status(500).json({ message: 'WhatsApp test failed. Please check the saved credentials.', error: true, success: false })
    }
})

export default settingsRouter
