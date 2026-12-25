import SettingsModel from '../models/settings.model.js'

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

const isPublicSetting = (key) => PUBLIC_SETTING_KEYS.has(key) || key.startsWith('page_')

export async function getSettingsController(request, response) {
    try {
        const settings = await SettingsModel.find({})
        const result = {}
        settings.forEach(s => { if (isPublicSetting(s.key)) result[s.key] = s.value })
        return response.json({ data: result, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to load store settings', error: true, success: false })
    }
}

export async function getAdminSettingsController(request, response) {
    try {
        const settings = await SettingsModel.find({})
        const result = {}
        settings.forEach(s => { result[s.key] = s.value })
        return response.json({ data: result, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to load store settings', error: true, success: false })
    }
}

export async function updateSettingController(request, response) {
    try {
        const { key, value } = request.body
        if (!key || typeof key !== 'string') return response.status(400).json({ message: 'key is required', error: true, success: false })

        const setting = await SettingsModel.findOneAndUpdate(
            { key },
            { value },
            { upsert: true, new: true }
        )

        return response.json({ message: 'Setting saved', data: setting, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: 'Unable to save setting', error: true, success: false })
    }
}
