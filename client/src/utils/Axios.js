import axios from "axios";
import SummaryApi, { baseURL } from "../common/SummaryApi";

const Axios = axios.create({
    baseURL: baseURL,
    withCredentials: true,
})

// Credential endpoints must surface their own result. In particular, a
// failed login must never trigger a refresh attempt with a stale token:
// that would replace the real "invalid email or password" / 429 response
// with an unrelated refresh error and can make the login page look stuck.
const AUTH_ENDPOINTS = new Set([
    '/api/user/login',
    '/api/user/google-login',
    '/api/user/register',
    '/api/user/forgot-password',
    '/api/user/verify-forgot-password-otp',
    '/api/user/reset-password',
    '/api/user/verify-email',
    '/api/user/refresh-token',
])

const requestPath = (url) => {
    if (!url || typeof url !== 'string') return ''
    try {
        // Works for both relative API paths and absolute URLs.
        return new URL(url, 'https://akshara-collection.invalid').pathname.replace(/\/+$/, '') || '/'
    } catch {
        return url.split(/[?#]/)[0].replace(/\/+$/, '')
    }
}

const isAuthEndpoint = (config) => AUTH_ENDPOINTS.has(requestPath(config?.url))

const setAuthorization = (config, value) => {
    if (typeof config.headers.set === 'function') config.headers.set('Authorization', value)
    else config.headers.Authorization = value
}

const deleteAuthorization = (config) => {
    if (typeof config.headers.delete === 'function') config.headers.delete('Authorization')
    delete config.headers.Authorization
    delete config.headers.authorization
}

// ── Shared refresh-token deduplication ──────────────────────────────────────
// If multiple 401s arrive simultaneously, only ONE refresh call is made.
// All pending requests wait for that single refresh and then retry.
let isRefreshing = false
let failedRequestQueue = []

function processQueue(error) {
    failedRequestQueue.forEach(({ resolve, reject }) => {
        if (error) {
            reject(error)
        } else {
            resolve()
        }
    })
    failedRequestQueue = []
}

// ── Request interceptor ──────────────────────────────────────────────────────
Axios.interceptors.request.use(
    (config) => {
        config.headers = config.headers || {}

        // The refresh call explicitly supplies the refresh token. Never let
        // the stored access token overwrite that header.
        if (config.__preserveAuthorization) return config

        if (isAuthEndpoint(config)) {
            // Do not send a stale access token with credential requests.
            deleteAuthorization(config)
            return config
        }

        const token = localStorage.getItem('accesstoken')
        if (token) {
            setAuthorization(config, `Bearer ${token}`)
        } else {
            deleteAuthorization(config)
        }
        return config
    },
    (error) => Promise.reject(error)
)

// ── Response interceptor — handle 401 with single shared refresh ─────────────
Axios.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originRequest = error.config

        // Preserve the original error for credential endpoints and for any
        // request we cannot safely identify/retry.
        if (!originRequest || isAuthEndpoint(originRequest)) {
            return Promise.reject(error)
        }

        if (error.response?.status === 401 && !originRequest._retry) {
            if (isRefreshing) {
                // Another refresh is already in progress — queue this request.
                // If refresh fails, callers still receive their original 401,
                // not the refresh request's error.
                return new Promise((resolve, reject) => {
                    failedRequestQueue.push({ resolve, reject })
                }).then(() => Axios(originRequest))
                  .catch(() => Promise.reject(error))
            }

            originRequest._retry = true
            isRefreshing = true

            try {
                const refreshToken = localStorage.getItem('refreshToken')
                const refreshResponse = await Axios({
                    ...SummaryApi.refreshToken,
                    __preserveAuthorization: true,
                    headers: refreshToken ? { Authorization: `Bearer ${refreshToken}` } : {}
                })
                const newAccessToken = refreshResponse?.data?.data?.accessToken
                const newRefreshToken = refreshResponse?.data?.data?.refreshToken
                if (!newAccessToken) throw new Error('Refresh did not return an access token')
                localStorage.setItem('accesstoken', newAccessToken)
                if (newRefreshToken) localStorage.setItem('refreshToken', newRefreshToken)
                processQueue(null)
                return Axios(originRequest)
            } catch (refreshError) {
                processQueue(refreshError)
                // A definitively rejected refresh token is stale; remove it so
                // the next login starts clean. Transient/network failures keep
                // the stored session for a later retry.
                if ([401, 403].includes(refreshError?.response?.status)) {
                    localStorage.removeItem('accesstoken')
                    localStorage.removeItem('refreshToken')
                }
                return Promise.reject(error)
            } finally {
                isRefreshing = false
            }
        }

        return Promise.reject(error)
    }
)

export default Axios
