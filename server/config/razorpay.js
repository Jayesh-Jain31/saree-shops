import Razorpay from 'razorpay'
import dotenv from 'dotenv'
dotenv.config()

let razorpayClient = null

// Env values pasted into hosting dashboards sometimes carry spaces or
// surrounding quotes; trim them so order creation and the client popup
// key (/api/config/razorpay-key) always use the identical credential.
// Mode is decided solely by this key: rzp_live_ = Live, rzp_test_ =
// Test (popup badge + Test-mode Magic callback URLs).
const cleanEnv = (value) => String(value || '').trim().replace(/^["']|["']$/g, '')

const getRazorpay = () => {
    if (!razorpayClient) {
        const keyId = cleanEnv(process.env.RAZORPAY_KEY_ID)
        const keySecret = cleanEnv(process.env.RAZORPAY_KEY_SECRET)
        if (!keyId || !keySecret) {
            return null
        }
        razorpayClient = new Razorpay({
            key_id: keyId,
            key_secret: keySecret,
        })
    }
    return razorpayClient
}

// Proxy so existing code `Razorpay.orders.create(...)` works unchanged.
// If keys are missing, methods will throw a clear error at call-time, not at import.
const razorpayProxy = new Proxy({}, {
    get(_, prop) {
        const instance = getRazorpay()
        if (!instance) {
            // Return an object whose methods all throw a helpful error
            return new Proxy({}, {
                get(__, method) {
                    return async () => {
                        throw new Error(`Razorpay not configured: set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET secrets.`)
                    }
                }
            })
        }
        const val = instance[prop]
        return typeof val === 'function' ? val.bind(instance) : val
    }
})

export default razorpayProxy
