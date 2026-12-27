import axios from 'axios'

// Blue Dart API gateway. A merchant account is required: the API key is the
// gateway client id, LoginID + LicenceKey come from the Blue Dart account.
// Shipper details come from BLUEDART_SHIPPER_* env vars (see controller).
const BLUEDART_BASE = process.env.BLUEDART_BASE_URL || 'https://apigateway.bluedart.com'
let cachedJwt = null
let jwtExpiry = 0

export function bluedartConfigured() {
    return Boolean(process.env.BLUEDART_API_KEY && process.env.BLUEDART_LOGIN_ID && process.env.BLUEDART_LICENCE_KEY)
}

function credentials() {
    const apiKey = process.env.BLUEDART_API_KEY
    const loginId = process.env.BLUEDART_LOGIN_ID
    const licenceKey = process.env.BLUEDART_LICENCE_KEY
    if (!apiKey || !loginId || !licenceKey) {
        const error = new Error('Blue Dart is not configured. Set BLUEDART_API_KEY, BLUEDART_LOGIN_ID and BLUEDART_LICENCE_KEY in Northflank environment.')
        error.code = 'COURIER_NOT_CONFIGURED'
        throw error
    }
    return { apiKey, loginId, licenceKey }
}

async function getJwt() {
    if (cachedJwt && Date.now() < jwtExpiry) return cachedJwt
    const { apiKey, loginId, licenceKey } = credentials()
    const res = await axios.get(`${BLUEDART_BASE}/in/transportation/token/v1/login`, {
        headers: { ClientID: apiKey, clientSecret: licenceKey, LoginID: loginId, Accept: 'application/json' },
        timeout: 30000,
    })
    const jwt = res.data?.JWTToken || res.data?.jwtToken || res.data?.token
    if (!jwt) throw new Error('Blue Dart token response did not include a JWT')
    cachedJwt = jwt
    jwtExpiry = Date.now() + 20 * 60 * 60 * 1000
    return cachedJwt
}

export async function bluedartGenerateWaybill(request) {
    const { loginId, licenceKey } = credentials()
    const jwt = await getJwt()
    const res = await axios.post(
        `${BLUEDART_BASE}/in/transportation/waybill/v1/GenerateWayBill`,
        {
            Request: request,
            Profile: { LoginID: loginId, LicenceKey: licenceKey, Api_type: 'S' },
        },
        { headers: { JWTToken: jwt, 'Content-Type': 'application/json', Accept: 'application/json' }, timeout: 30000 }
    )
    return res.data
}

export async function bluedartTrack(awb) {
    const { loginId, licenceKey } = credentials()
    const jwt = await getJwt()
    const res = await axios.get(`${BLUEDART_BASE}/in/transportation/tracking/v1/shipment`, {
        params: { handler: 'tnt', loginid: loginId, licencekey: licenceKey, awb, scan: 1, action: 'custawbquery' },
        headers: { JWTToken: jwt, Accept: 'application/json' },
        timeout: 30000,
    })
    return res.data
}
