import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
dotenv.config()
import cookieParser from 'cookie-parser'
import morgan from 'morgan'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import compression from 'compression'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import connectDB from './config/connectDB.js'
import userRouter from './route/user.route.js'
import categoryRouter from './route/category.route.js'
import uploadRouter from './route/upload.router.js'
import subCategoryRouter from './route/subCategory.route.js'
import productRouter from './route/product.route.js'
import cartRouter from './route/cart.route.js'
import addressRouter from './route/address.route.js'
import orderRouter from './route/order.route.js'
import couponRouter from './route/coupon.route.js'
import wishlistRouter from './route/wishlist.route.js'
import reviewRouter from './route/review.route.js'
import analyticsRouter from './route/analytics.route.js'
import deliveryZoneRouter from './route/deliveryZone.route.js'
import bannerRouter from './route/banner.route.js'
import returnRouter from './route/return.route.js'
import walletRouter from './route/wallet.route.js'
import shiprocketRouter from './route/shiprocket.route.js'
import delhiveryRouter from './route/delhivery.route.js'
import bluedartRouter from './route/bluedart.route.js'
import settingsRouter from './route/settings.route.js'
import fraudRouter from './route/fraud.route.js'
import qaRouter from './route/qa.route.js'
import otpRouter from './route/otp.route.js'
import loyaltyRouter from './route/loyalty.route.js'
import bundleRouter from './route/bundle.route.js'
import magicCheckoutRouter from './route/magicCheckout.route.js'
import { ensureWelcomeCoupon } from './utils/checkoutPricing.js'
import { startLoyaltyCron } from './utils/loyaltyCron.js'
import { startBlastCron } from './utils/blastCron.js'
import notificationRouter from './route/notification.route.js'
import freeGiftRouter from './route/freeGift.route.js'
import aiAgentRouter from './route/aiAgent.route.js'
import codeAgentRouter from './route/codeAgent.route.js'
import blastRouter from './route/scheduledBlast.route.js'
import marketingRouter from './route/marketing.route.js'
import { razorpayWebhookController } from './controllers/razorpayWebhook.controller.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()

app.set('trust proxy', 1)
app.disable('x-powered-by')

// ── Magic Checkout callbacks ──────────────────────────────────────────
// Razorpay calls these from its servers and checkout popup. No credentials
// are used here; each handler validates the Razorpay order server-side.
// Razorpay refund webhook needs the RAW body for signature verification,
// so it is mounted before any JSON body parser.
app.post('/api/razorpay-webhook', express.raw({ type: 'application/json', limit: '256kb' }), razorpayWebhookController)

const magicLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, message: { message: 'Too many checkout requests', error: true, success: false }, standardHeaders: true, legacyHeaders: false })
const magicOrigins = new Set(['https://checkout.razorpay.com', 'https://api.razorpay.com', 'https://razorpay.com'])
app.use('/api/magic-checkout', cors({
    origin: (origin, callback) => callback(null, !origin || magicOrigins.has(origin)),
    credentials: false,
    methods: ['GET', 'POST'],
}), magicLimiter, express.json({ limit: '256kb' }), magicCheckoutRouter)

// ── Rate limiters ─────────────────────────────────────────────────────
const limiter = (windowMs, max, message, options = {}) => rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    ...options,
    // Always return a clear, readable 429 body the login page can show.
    handler: (req, res) => res.status(429).json({ message, error: true, success: false }),
})
const generalLimiter = limiter(60 * 1000, 150, 'Too many requests, please slow down')
// Login and refresh get their own buckets so ordinary session refreshes can
// never consume the login allowance (or vice versa) and lock the owner out.
// Successful logins do not count against the login limit; only failures do.
const loginLimiter = limiter(15 * 60 * 1000, 15, 'Too many login attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true })
const refreshLimiter = limiter(15 * 60 * 1000, 60, 'Too many session refresh attempts. Please wait a few minutes and login again.', { skipSuccessfulRequests: true })
const authLimiter = limiter(15 * 60 * 1000, 10, 'Too many attempts. Please try again after 15 minutes.')
const otpLimiter = limiter(15 * 60 * 1000, 10, 'Too many OTP requests. Please try again later.')
const orderLimiter = limiter(15 * 60 * 1000, 30, 'Too many order requests. Please slow down.')
const couponLimiter = limiter(15 * 60 * 1000, 60, 'Too many coupon attempts. Please slow down.')
const uploadLimiter = limiter(15 * 60 * 1000, 60, 'Too many uploads. Please slow down.')
const moneyLimiter = limiter(15 * 60 * 1000, 60, 'Too many requests. Please slow down.')
// Public order tracking: only failed lookups count, so guessing order IDs is throttled
const trackOrderLimiter = limiter(15 * 60 * 1000, 10, 'Too many tracking attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true })

// ── Core middleware ───────────────────────────────────────────────────
app.use(compression())
const isProduction = process.env.NODE_ENV === 'production'
const configuredFrontendUrls = [
    ...(process.env.FRONTEND_URLS || '').split(','),
    process.env.FRONTEND_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.NORTHFLANK_URL,
    'https://saree-shops-iota.vercel.app',
    ...(!isProduction ? ['http://localhost:5000', 'http://localhost:3000', 'http://localhost:5173'] : []),
].filter(Boolean).map(url => String(url).trim().replace(/\/$/, '')).filter(url => {
    try {
        const parsed = new URL(url)
        return parsed.protocol === 'https:' || (!isProduction && parsed.hostname === 'localhost')
    } catch { return false }
})
const allowedOrigins = new Set(configuredFrontendUrls)

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true)
        return callback(null, allowedOrigins.has(origin))
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
}))
// A few admin/content endpoints legitimately carry larger JSON documents.
app.use(['/api/product/bulk-import', '/api/settings/update', '/api/ai-agent', '/api/code-agent'], express.json({ limit: '2mb' }))
app.use(express.json({ limit: '512kb' }))
app.use(cookieParser())
morgan.token('safe-url', (req) => String(req.originalUrl || req.url || '').split('?')[0])
app.use(morgan(':method :safe-url :status :response-time ms'))
app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true } : false,
}))
app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        res.setHeader('Cache-Control', 'no-store')
    }
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")')
    next()
})
app.use(generalLimiter)

for (const path of ['/api/user/login', '/api/user/google-login']) app.use(path, loginLimiter)
app.use('/api/user/refresh-token', refreshLimiter)
for (const path of ['/api/user/register', '/api/user/forgot-password', '/api/user/verify-forgot-password-otp', '/api/user/reset-password', '/api/user/verify-email']) app.use(path, authLimiter)
app.use('/api/otp', otpLimiter)
app.use('/api/coupon/validate', couponLimiter)
app.use('/api/file', uploadLimiter)
app.use('/api/user/upload-avatar', uploadLimiter)
for (const path of ['/api/order/cash-on-delivery', '/api/order/razorpay', '/api/order/razorpay-verify', '/api/order/cancel']) app.use(path, orderLimiter)
app.use('/api/wallet', moneyLimiter)
app.use('/api/return', moneyLimiter)
app.use('/api/order/track', trackOrderLimiter)

// ── API Routes ────────────────────────────────────────────────────────
app.use('/api/user', userRouter)
app.use('/api/category', categoryRouter)
app.use('/api/file', uploadRouter)
app.use('/api/subcategory', subCategoryRouter)
app.use('/api/product', productRouter)
app.use('/api/cart', cartRouter)
app.use('/api/address', addressRouter)
app.use('/api/order', orderRouter)
app.use('/api/coupon', couponRouter)
app.use('/api/wishlist', wishlistRouter)
app.use('/api/review', reviewRouter)
app.use('/api/analytics', analyticsRouter)
app.use('/api/delivery-zone', deliveryZoneRouter)
app.use('/api/banner', bannerRouter)
app.use('/api/return', returnRouter)
app.use('/api/wallet', walletRouter)
app.use('/api/shiprocket', shiprocketRouter)
app.use('/api/delhivery', delhiveryRouter)
app.use('/api/bluedart', bluedartRouter)
app.use('/api/settings', settingsRouter)
app.use('/api/fraud', fraudRouter)
app.use('/api/qa', qaRouter)
app.use('/api/otp', otpRouter)
app.use('/api/loyalty', loyaltyRouter)
app.use('/api/bundle', bundleRouter)
app.use('/api/notification', notificationRouter)
app.use('/api/free-gift', freeGiftRouter)
app.use('/api/ai-agent', aiAgentRouter)
app.use('/api/code-agent', codeAgentRouter)
app.use('/api/blast', blastRouter)
app.use('/api/marketing', marketingRouter)

// The client popup key comes only from this server env (no VITE_ key,
// no hardcoded fallback), so popup mode always matches the mode orders
// are created in. A rzp_test_ key here means Northflank
// RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET are test credentials: the popup
// shows "Test Mode" and Razorpay uses the Test-mode Magic Checkout
// callback URLs, not the Live ones saved in the dashboard.
const razorpayKeyId = () => String(process.env.RAZORPAY_KEY_ID || '').trim().replace(/^["']|["']$/g, '')
const razorpayMode = () => razorpayKeyId().startsWith('rzp_live_') ? 'live'
    : razorpayKeyId().startsWith('rzp_test_') ? 'test' : 'unknown'
app.get('/api/config/razorpay-key', (req, res) => {
    res.json({ keyId: razorpayKeyId(), mode: razorpayMode() })
})

// ── Static serving in production ──────────────────────────────────────
const PORT = process.env.PORT || 8080
const HOST = process.env.HOST || '0.0.0.0'

app.get('/', (req, res) => {
    res.json({ message: "API is running 🚀" })
})

// Serve built React app for production deployments (Northflank, etc)
if (process.env.NODE_ENV === 'production') {
    const clientDistPath = path.join(__dirname, '..', 'client', 'dist')
    if (fs.existsSync(clientDistPath)) {
        app.use(express.static(clientDistPath))
        app.get('*', (req, res) => {
            if (req.path.startsWith('/api/')) return res.status(404).json({ message: 'API route not found', error: true, success: false })
            res.sendFile(path.join(clientDistPath, 'index.html'))
        })
    } else {
        console.log('[static] client/dist not found, serving API only')
    }
}

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    if (error?.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large', error: true, success: false })
    if (error instanceof SyntaxError && 'body' in error) return res.status(400).json({ message: 'Invalid request data', error: true, success: false })
    return res.status(500).json({ message: 'Something went wrong. Please try again.', error: true, success: false })
})

connectDB().then(() => {
    // Advertised banner coupon must exist in admin even before the
    // first eligible checkout (seed-on-insert; admin off stays off).
    ensureWelcomeCoupon()
        .then(coupon => console.log(`[coupon] WELCOME10 record ready (active=${coupon?.isActive !== false})`))
        .catch(error => console.error('[coupon] WELCOME10 seed failed:', error?.message))
    if (isProduction && razorpayMode() !== 'live') {
        console.error(`[razorpay] WARNING: production backend is using ${razorpayMode()} Razorpay keys. Set live RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in hosting env; popup will show Test Mode and Live Magic callback URLs will not be used until then.`)
    } else {
        console.log(`[razorpay] mode=${razorpayMode()}`)
    }
    app.listen(PORT, HOST, () => {
        console.log(`Server is running on ${HOST}:${PORT}`)
        startLoyaltyCron()
        startBlastCron()
    })
})
