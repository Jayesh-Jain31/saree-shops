import mongoose from 'mongoose'

const slideSchema = new mongoose.Schema({
    mediaType: { type: String, enum: ['image', 'video'], default: 'image' },
    image: { type: String, default: '' },
    imageMobile: { type: String, default: '' },
    video: { type: String, default: '' },
    videoMobile: { type: String, default: '' },
    poster: { type: String, default: '' },
    title: { type: String, default: '' },
    link: { type: String, default: '' },
}, { _id: false })

const bannerSchema = new mongoose.Schema({
    title: { type: String, default: '' },
    slides: { type: [slideSchema], default: [] },
    image: { type: String, default: '' },
    imageMobile: { type: String, default: '' },
    link: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },
    placement: { type: String, default: 'hero', enum: ['hero', 'section-1', 'section-2', 'section-3'] },
}, { timestamps: true })

const BannerModel = mongoose.model('Banner', bannerSchema)

export default BannerModel
