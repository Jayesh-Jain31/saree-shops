import BannerModel from '../models/banner.model.js'

const cleanString = (value) => typeof value === 'string' ? value.trim() : ''

const sanitizeSlide = (slide = {}) => {
    const video = cleanString(slide.video)
    const image = cleanString(slide.image)
    const requestedType = cleanString(slide.mediaType).toLowerCase()
    const mediaType = requestedType === 'video' || (!image && video) ? 'video' : 'image'

    return {
        mediaType,
        image,
        imageMobile: cleanString(slide.imageMobile),
        video,
        videoMobile: cleanString(slide.videoMobile),
        poster: cleanString(slide.poster),
        title: cleanString(slide.title),
        link: cleanString(slide.link),
    }
}

const sanitizeSlides = (slides) => Array.isArray(slides)
    ? slides.map(sanitizeSlide).filter(slide => slide.mediaType === 'video' ? Boolean(slide.video) : Boolean(slide.image))
    : []

export async function getBannersController(request, response) {
    try {
        const { placement } = request.query
        const filter = { isActive: true }
        if (placement) {
            if (placement === 'hero') {
                filter.$or = [
                    { placement: 'hero' },
                    { placement: { $exists: false } }
                ]
            } else {
                filter.placement = placement
            }
        }
        const banners = await BannerModel.find(filter).sort({ displayOrder: 1, createdAt: -1 })
        return response.json({ message: 'Banners', data: banners, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: error.message || error, error: true, success: false })
    }
}

export async function getAllBannersAdminController(request, response) {
    try {
        const banners = await BannerModel.find().sort({ displayOrder: 1, createdAt: -1 })
        return response.json({ message: 'All banners', data: banners, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: error.message || error, error: true, success: false })
    }
}

export async function createBannerController(request, response) {
    try {
        const { title, slides, image, imageMobile, link, isActive, displayOrder, placement } = request.body
        const cleanSlides = sanitizeSlides(slides)
        const hasSlides = cleanSlides.length > 0

        if (!hasSlides && !cleanString(image)) {
            return response.status(400).json({ message: 'At least one banner image or video is required', error: true, success: false })
        }

        const count = await BannerModel.countDocuments({ placement: placement || 'hero' })
        const banner = new BannerModel({
            title: cleanString(title),
            slides: hasSlides ? cleanSlides : [],
            image: cleanString(image),
            imageMobile: cleanString(imageMobile),
            link: cleanString(link),
            isActive: isActive !== undefined ? isActive : true,
            displayOrder: displayOrder !== undefined ? displayOrder : count,
            placement: placement || 'hero',
        })
        await banner.save()
        return response.json({ message: 'Banner created', data: banner, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: error.message || error, error: true, success: false })
    }
}

export async function updateBannerController(request, response) {
    try {
        const { id } = request.params
        const { title, slides, image, imageMobile, link, isActive, displayOrder, placement } = request.body
        const updates = {}

        if (title !== undefined) updates.title = cleanString(title)
        if (slides !== undefined) {
            const cleanSlides = sanitizeSlides(slides)
            if (!cleanSlides.length && !cleanString(image)) {
                return response.status(400).json({ message: 'At least one banner image or video is required', error: true, success: false })
            }
            updates.slides = cleanSlides
        }
        if (image !== undefined) updates.image = cleanString(image)
        if (imageMobile !== undefined) updates.imageMobile = cleanString(imageMobile)
        if (link !== undefined) updates.link = cleanString(link)
        if (isActive !== undefined) updates.isActive = isActive
        if (displayOrder !== undefined) updates.displayOrder = displayOrder
        if (placement !== undefined) updates.placement = placement

        const banner = await BannerModel.findByIdAndUpdate(id, updates, { new: true, runValidators: true })
        if (!banner) {
            return response.status(404).json({ message: 'Banner not found', error: true, success: false })
        }
        return response.json({ message: 'Banner updated', data: banner, error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: error.message || error, error: true, success: false })
    }
}

export async function deleteBannerController(request, response) {
    try {
        const { id } = request.params
        const banner = await BannerModel.findByIdAndDelete(id)
        if (!banner) {
            return response.status(404).json({ message: 'Banner not found', error: true, success: false })
        }
        return response.json({ message: 'Banner deleted', error: false, success: true })
    } catch (error) {
        return response.status(500).json({ message: error.message || error, error: true, success: false })
    }
}
