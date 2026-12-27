import axios from 'axios'

const DELHIVERY_BASE = process.env.DELHIVERY_BASE_URL || 'https://track.delhivery.com'

export function delhiveryConfigured() {
    return Boolean(process.env.DELHIVERY_API_TOKEN)
}

function token() {
    const value = process.env.DELHIVERY_API_TOKEN
    if (!value) {
        const error = new Error('Delhivery is not configured. Set DELHIVERY_API_TOKEN in Northflank environment.')
        error.code = 'COURIER_NOT_CONFIGURED'
        throw error
    }
    return value
}

// Delhivery CMU create: POST /api/cmu/create.json, form field format=json and
// data=<JSON string>. Auth header is "Authorization: Token <api token>".
export async function delhiveryCreateShipment(payload) {
    const body = new URLSearchParams({
        format: 'json',
        data: JSON.stringify(payload),
    })
    const res = await axios.post(`${DELHIVERY_BASE}/api/cmu/create.json`, body.toString(), {
        headers: {
            Authorization: `Token ${token()}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
        },
        timeout: 30000,
    })
    return res.data
}

export async function delhiveryTrack(waybill) {
    const res = await axios.get(`${DELHIVERY_BASE}/api/v1/packages/json/`, {
        params: { waybill },
        headers: { Authorization: `Token ${token()}`, Accept: 'application/json' },
        timeout: 30000,
    })
    return res.data
}
