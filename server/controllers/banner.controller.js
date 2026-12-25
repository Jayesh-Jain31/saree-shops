import BannerModel from '../models/banner.model.js'
import { cleanString, isObjectId } from '../utils/security.js'
import { logAdminAction } from '../utils/auditLog.js'

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const PLACEMENTS = new Set(['hero', 'section-1', 'section-2', 'section-3'])
const fail = (response, status, message) => response.status(status).json({ message, error: true, success: false })

// Links: empty, an internal path, or an https URL. Nothing else
// (no javascript:, data:, http:, or protocol-relative URLs).
const validLink = (value) => {
    const link = cleanString(value, 1000)
    if (!link) return ''
    if (link.startsWith('/') && !link.startsWith('//')) return link
    try { return new URL(link).protocol === 'https:' ? link : null } catch { return null }
}
const validMedia = (value) => {
    const url = cleanString(value, 1000)
    if (!url) return ''
    if (url.startsWith('/') && !url.startsWith('//')) return url
    try { return new URL(url).protocol === 'https:' ? url : null } catch { return null }
}

// Returns a cleaned slide, or null when a supplied field is invalid.
const sanitizeSlide = (slide = {}) => {
    if (!slide || typeof slide !== 'object' || Array.isArray(slide)) return null
    const media = {}
    for (const key of ['image', 'imageMobile', 'video', 'videoMobile', 'poster']) {
        media[key] = validMedia(slide[key])
        if (media[key] === null) return null
    }
    const link = validLink(slide.link)
    if (link === null) return null
    const requestedType = cleanString(slide.mediaType, 20).toLowerCase()
    if (requestedType && !['image', 'video'].includes(requestedType)) return null
    const mediaType = requestedType === 'video' || (!media.image && media.video) ? 'video' : 'image'
    return {
        mediaType,
        ...media,
        title: cleanString(slide.title, 200),
        link,
    }
}

const sanitizeSlides = (slides) => {
    if (!Array.isArray(slides) || slides.length > 20) return null
    const cleaned = slides.map(sanitizeSlide)
    if (cleaned.some(slide => slide === null)) return null
    return cleaned.filter(slide => slide.mediaType === 'video' ? Boolean(slide.video) : Boolean(slide.image))
}

function bannerFields(body = {}, { partial = false } = {}) {
    const fields = {}
    if (body.title !== undefined) fields.title = cleanString(body.title, 200)
    if (!partial || body.slides !== undefined) {
        if (body.slides !== undefined) {
            const slides = sanitizeSlides(body.slides)
            if (!slides) return { error: 'Check the banner slides (media and links must be https or internal paths)' }
            fields.slides = slides
        } else if (!partial) {
            fields.slides = []
        }
    }
    for (const key of ['image', 'imageMobile']) {
        if (body[key] !== undefined) {
            const value = validMedia(body[key])
            if (value === null) return { error: `Banner ${key} must be an https URL` }
            fields[key] = value
        } else if (!partial) {
            fields[key] = ''
        }
    }
    if (body.link !== undefined) {
        const link = validLink(body.link)
        if (link === null) return { error: 'Banner link must be an internal path (like /shop) or an https URL' }
        fields.link = link
    } else if (!partial) {
        fields.link = ''
    }
    if (body.isActive !== undefined) {
        if (typeof body.isActive !== 'boolean') return { error: 'isActive must be true or false' }
        fields.isActive = body.isActive
    } else if (!partial) {
        fields.isActive = true
    }
    if (body.displayOrder !== undefined) {
        const order = Number(body.displayOrder)
        if (!Number.isInteger(order) || order < 0 || order > 10000) return { error: 'Display order is out of range' }
        fields.displayOrder = order
    }
    if (body.placement !== undefined) {
        if (!PLACEMENTS.has(body.placement)) return { error: 'Invalid banner placement' }
        fields.placement = body.placement
    } else if (!partial) {
        fields.placement = 'hero'
    }
    return { fields }
}

export async function getBannersController(request, response) {
    try {
        const { placement } = request.query
        if (placement && !PLACEMENTS.has(placement)) return fail(response, 400, 'Invalid banner placement')
        const filter = { isActive: true }
        if (placement) {
            if (placement === 'hero') {
                filter.$or = [{ placement: 'hero' }, { placement: { $exists: false } }]
            } else {
                filter.placement = placement
            }
        }
        const banners = await BannerModel.find(filter).sort({ displayOrder: 1, createdAt: -1 }).limit(100).lean()
        return response.json({ message: 'Banners', data: banners, total: banners.length, error: false, success: true })
    } catch {
        return fail(response, 500, 'Unable to load banners')
    }
}

export async function getAllBannersAdminController(request, response) {
    try {
        const search = cleanString(request.query.search, 100)
        const filter = search
            ? { title: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }
            : {}
        const hasPaging = request.query.page !== undefined || request.query.limit !== undefined
        const page = Math.min(10000, Math.max(1, parseInt(request.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit) || 50))
        const query = BannerModel.find(filter).sort({ displayOrder: 1, createdAt: -1 })
        if (hasPaging) query.skip((page - 1) * limit).limit(limit)
        else query.limit(200)
        const [banners, total] = await Promise.all([query.lean(), BannerModel.countDocuments(filter)])
        return response.json({ message: 'All banners', data: banners, total, page, limit, error: false, success: true })
    } catch {
        return fail(response, 500, 'Unable to load banners')
    }
}

export async function createBannerController(request, response) {
    try {
        const { fields, error } = bannerFields(request.body || {})
        if (error) return fail(response, 400, error)
        if (!fields.slides.length && !fields.image) {
            return fail(response, 400, 'At least one banner image or video is required')
        }
        if (fields.displayOrder === undefined) {
            fields.displayOrder = await BannerModel.countDocuments({ placement: fields.placement })
        }
        const banner = await new BannerModel(fields).save()
        audit(request, 'banner.create', 'banner', String(banner._id),
            `Created banner "${fields.title || fields.placement}"`, { placement: fields.placement, slides: fields.slides.length })
        return response.json({ message: 'Banner created', data: banner, error: false, success: true })
    } catch {
        return fail(response, 500, 'Unable to create banner')
    }
}

export async function updateBannerController(request, response) {
    try {
        const { id } = request.params
        if (!isObjectId(String(id || ''))) return fail(response, 400, 'Valid banner ID is required')
        const existing = await BannerModel.findById(id).lean()
        if (!existing) return fail(response, 404, 'Banner not found')
        const { fields, error } = bannerFields(request.body || {}, { partial: true })
        if (error) return fail(response, 400, error)
        if (!Object.keys(fields).length) return fail(response, 400, 'Nothing to update')
        const nextSlides = fields.slides !== undefined ? fields.slides : existing.slides || []
        const nextImage = fields.image !== undefined ? fields.image : existing.image || ''
        if (!nextSlides.length && !nextImage) {
            return fail(response, 400, 'At least one banner image or video is required')
        }
        const banner = await BannerModel.findByIdAndUpdate(id, fields, { new: true, runValidators: true })
        audit(request, 'banner.update', 'banner', String(id),
            `Updated banner "${banner.title || banner.placement}"`, { fields: Object.keys(fields) })
        return response.json({ message: 'Banner updated', data: banner, error: false, success: true })
    } catch {
        return fail(response, 500, 'Unable to update banner')
    }
}

export async function deleteBannerController(request, response) {
    try {
        const { id } = request.params
        if (!isObjectId(String(id || ''))) return fail(response, 400, 'Valid banner ID is required')
        const banner = await BannerModel.findByIdAndDelete(id)
        if (!banner) return fail(response, 404, 'Banner not found')
        audit(request, 'banner.delete', 'banner', String(id),
            `Deleted banner "${banner.title || banner.placement}"`, {})
        return response.json({ message: 'Banner deleted', error: false, success: true })
    } catch {
        return fail(response, 500, 'Unable to delete banner')
    }
}
