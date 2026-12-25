import SettingsModel from '../models/settings.model.js'
import { cleanString } from '../utils/security.js'

const PUBLIC_SETTING_KEYS = new Set([
    'store_name', 'store_logo', 'store_email', 'store_phone', 'store_address',
    'theme_color', 'announcement_enabled', 'announcement_text',
    'contact_email', 'contact_phone', 'contact_address',
    'social_facebook', 'social_instagram', 'social_linkedin', 'social_youtube',
    'whatsapp_enabled', 'whatsapp_number', 'cod_enabled',
    'outside_delivery_time', 'return_period_days',
    'flash_sale_enabled', 'flash_sale_title', 'flash_sale_discount', 'flash_sale_end_time',
    'maintenance_mode', 'maintenance_message', 'custom_policy_pages',
    'loyalty_earn_per_100', 'loyalty_point_value', 'loyalty_min_redeem',
    'loyalty_max_redeem_pct', 'loyalty_return_period_days',
])
const SECRET_SETTING_KEYS = new Set(['whatsapp_access_token'])
const CONFIGURED_SETTING_KEYS = new Set(['whatsapp_access_token', 'whatsapp_phone_number_id'])
const isPublicSetting = (key) => PUBLIC_SETTING_KEYS.has(key) || key.startsWith('page_')
const validSettingKey = (key) => /^[a-z0-9_]{1,80}$/.test(key)

export async function getSettingsController(request, response) {
    try {
        const settings = await SettingsModel.find({}).lean()
        const result = {}
        settings.forEach(s => { if (isPublicSetting(s.key)) result[s.key] = s.value })
        return response.json({ data: result, error: false, success: true })
    } catch {
        return response.status(500).json({ message: 'Unable to load store settings', error: true, success: false })
    }
}

export async function getAdminSettingsController(request, response) {
    try {
        const settings = await SettingsModel.find({}).lean()
        const result = {}
        settings.forEach(s => {
            if (SECRET_SETTING_KEYS.has(s.key)) {
                result[s.key] = ''
                result[`${s.key}_configured`] = !!s.value
            } else if (CONFIGURED_SETTING_KEYS.has(s.key)) {
                // Phone-number ID is not a credential, but keep the admin UI
                // write-only for consistency and avoid exposing account IDs.
                result[s.key] = ''
                result[`${s.key}_configured`] = !!s.value
            } else {
                result[s.key] = s.value
            }
        })
        return response.json({ data: result, error: false, success: true })
    } catch {
        return response.status(500).json({ message: 'Unable to load store settings', error: true, success: false })
    }
}

export async function updateSettingController(request, response) {
    try {
        const key = cleanString(request.body?.key, 80)
        const rawValue = request.body?.value
        if (!validSettingKey(key) || (typeof rawValue !== 'string' && typeof rawValue !== 'number' && typeof rawValue !== 'boolean')) {
            return response.status(400).json({ message: 'A valid setting key and value are required', error: true, success: false })
        }
        const value = String(rawValue).slice(0, 100000)
        // Blank secret/configured fields preserve the existing stored value.
        if (CONFIGURED_SETTING_KEYS.has(key) && !value.trim()) {
            const existing = await SettingsModel.findOne({ key }).select('value').lean()
            return response.json({
                message: existing?.value ? 'Existing credential kept' : 'No credential saved',
                data: { key, value: '', configured: !!existing?.value },
                error: false, success: true,
            })
        }
        const setting = await SettingsModel.findOneAndUpdate({ key }, { value }, { upsert: true, new: true }).lean()
        const safeSetting = CONFIGURED_SETTING_KEYS.has(key)
            ? { key, value: '', configured: true }
            : setting
        return response.json({ message: 'Setting saved', data: safeSetting, error: false, success: true })
    } catch {
        return response.status(500).json({ message: 'Unable to save setting', error: true, success: false })
    }
}
