import { GoogleGenerativeAI } from '@google/generative-ai'
import { v2 as cloudinary } from 'cloudinary'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])
const QUOTA_PER_HOUR = 10
const quotaByAdmin = new Map()

function checkQuota(adminId) {
    const now = Date.now()
    const key = String(adminId || 'unknown')
    const hits = (quotaByAdmin.get(key) || []).filter(t => now - t < 60 * 60 * 1000)
    if (hits.length >= QUOTA_PER_HOUR) {
        quotaByAdmin.set(key, hits)
        return false
    }
    hits.push(now)
    quotaByAdmin.set(key, hits)
    if (quotaByAdmin.size > 1000) quotaByAdmin.clear()
    return true
}

// SSRF guard: only https images hosted on res.cloudinary.com (and, when a
// cloud name is configured, only that cloud's path). No credentials, no
// non-standard ports, no redirects to anywhere else, no private hosts.
function validateImageUrl(raw) {
    let url
    try { url = new URL(String(raw || '')) } catch { return null }
    if (url.protocol !== 'https:') return null
    if (url.hostname !== 'res.cloudinary.com') return null
    if (url.username || url.password) return null
    if (url.port && url.port !== '443') return null
    const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim()
    if (cloudName && !url.pathname.startsWith(`/${cloudName}/`)) return null
    return url
}

async function fetchImageCapped(url) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
        const res = await fetch(url.href, { redirect: 'manual', signal: controller.signal })
        if (res.status >= 300 && res.status < 400) throw new Error('Image URL redirects are not allowed')
        if (!res.ok) throw new Error('Could not fetch the image from URL')
        const mimeType = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
        if (!ALLOWED_MIME.has(mimeType)) throw new Error('URL is not a supported image (JPEG, PNG or WebP)')
        const declared = Number(res.headers.get('content-length') || 0)
        if (declared > MAX_IMAGE_BYTES) throw new Error('Image is too large (max 10 MB)')

        const chunks = []
        let total = 0
        const reader = res.body?.getReader()
        if (!reader) throw new Error('Could not read the image')
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            total += value.length
            if (total > MAX_IMAGE_BYTES) {
                await reader.cancel().catch(() => {})
                throw new Error('Image is too large (max 10 MB)')
            }
            chunks.push(value)
        }
        if (!total) throw new Error('Image is empty')
        return { buffer: Buffer.concat(chunks.map(c => Buffer.from(c))), mimeType }
    } finally {
        clearTimeout(timer)
    }
}

export async function generateAiModelImage(req, res) {
    try {
        const url = validateImageUrl(req.body?.imageUrl)
        if (!url) {
            return res.status(400).json({
                message: 'imageUrl must be an https Cloudinary product image (res.cloudinary.com)',
                error: true, success: false,
            })
        }
        if (!process.env.GEMINI_API_KEY) {
            return res.status(503).json({ message: 'AI image generation is not configured', error: true, success: false })
        }
        if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
            return res.status(503).json({ message: 'Image upload is not configured', error: true, success: false })
        }
        if (!checkQuota(req.userId)) {
            return res.status(429).json({ message: `AI image limit reached (${QUOTA_PER_HOUR} per hour). Please try again later.`, error: true, success: false })
        }

        const { buffer, mimeType } = await fetchImageCapped(url)
        const base64Image = buffer.toString('base64')

        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
        const model = genAI.getGenerativeModel({
            model: 'gemini-2.0-flash-exp-image-generation',
            generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
        })

        const result = await model.generateContent([
            {
                text: `You are a professional fashion photographer. The attached image shows a saree product.
Generate a high-quality fashion photograph of a beautiful Indian woman elegantly wearing this exact saree.
Requirements:
- Preserve the exact colors, patterns, borders, and fabric design from the saree in the image
- Drape the saree in traditional Indian style
- Full body shot, the model standing gracefully
- Clean white studio background with soft, professional lighting
- The model should look natural and elegant
- High resolution, professional e-commerce product photography style`
            },
            {
                inlineData: { mimeType, data: base64Image }
            }
        ])

        const parts = result.response.candidates?.[0]?.content?.parts || []
        let generatedBase64 = null
        let generatedMime = 'image/png'

        for (const part of parts) {
            if (part.inlineData) {
                generatedBase64 = part.inlineData.data
                generatedMime = String(part.inlineData.mimeType || 'image/png').split(';')[0]
                break
            }
        }

        if (!generatedBase64 || !ALLOWED_MIME.has(generatedMime)) {
            return res.status(502).json({
                message: 'AI could not generate the model image. Try a clearer product photo.',
                error: true, success: false
            })
        }

        cloudinary.config({
            cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
            api_key: process.env.CLOUDINARY_API_KEY,
            api_secret: process.env.CLOUDINARY_API_SECRET,
        })
        const uploadResult = await new Promise((resolve, reject) => {
            cloudinary.uploader.upload(
                `data:${generatedMime};base64,${generatedBase64}`,
                { folder: 'binkeyit/ai-model', transformation: [{ quality: 'auto', fetch_format: 'auto' }] },
                (err, result) => { if (err) return reject(err); resolve(result) }
            )
        })

        audit(req, 'ai_model_image.generate', 'product', url.pathname.slice(0, 200),
            'AI model image generated', { sourceHost: url.hostname })
        return res.json({
            message: 'AI model image generated!',
            data: { url: uploadResult.secure_url },
            success: true, error: false
        })
    } catch (err) {
        const known = ['Could not fetch the image from URL', 'Image URL redirects are not allowed',
            'URL is not a supported image (JPEG, PNG or WebP)', 'Image is too large (max 10 MB)',
            'Could not read the image', 'Image is empty']
        const message = err?.name === 'AbortError'
            ? 'Fetching the product image timed out'
            : known.includes(err?.message) ? err.message : 'Failed to generate model image'
        return res.status(500).json({ message, error: true, success: false })
    }
}
