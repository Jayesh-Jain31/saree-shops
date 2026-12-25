import multer from 'multer'

export const MAX_MEDIA_FILE_SIZE = 50 * 1024 * 1024
export const MAX_CUSTOMER_IMAGE_SIZE = 5 * 1024 * 1024
export const MAX_AVATAR_SIZE = 2 * 1024 * 1024

const imageTypes = new Map([
    ['image/jpeg', new Set(['jpg', 'jpeg'])],
    ['image/png', new Set(['png'])],
    ['image/webp', new Set(['webp'])],
    ['image/gif', new Set(['gif'])],
    ['image/avif', new Set(['avif'])],
])
const videoTypes = new Map([
    ['video/mp4', new Set(['mp4'])],
    ['video/webm', new Set(['webm'])],
    ['video/quicktime', new Set(['mov'])],
])
const getExtension = (fileName = '') => String(fileName).split('.').pop()?.toLowerCase() || ''
const matches = (file, types) => {
    if (!file) return false
    const mimeType = String(file.mimetype || '').toLowerCase().split(';')[0].trim()
    const extension = getExtension(file.originalname)
    return !!types.get(mimeType)?.has(extension)
}
export const isAllowedImageFile = (file) => matches(file, imageTypes)
export const isAllowedMediaFile = (file) => isAllowedImageFile(file) || matches(file, videoTypes)

const makeUpload = (fileSize, checker, message) => multer({
    storage: multer.memoryStorage(),
    limits: { fileSize, files: 1, fields: 10, fieldSize: 16 * 1024 },
    fileFilter: (request, file, callback) => {
        if (checker(file)) return callback(null, true)
        const error = new Error(message)
        error.code = 'INVALID_MEDIA_TYPE'
        return callback(error)
    },
})

const upload = makeUpload(MAX_MEDIA_FILE_SIZE, isAllowedMediaFile, 'Only JPG, PNG, WebP, GIF, AVIF images and MP4, WebM or MOV videos are allowed')
export const customerImageUpload = makeUpload(MAX_CUSTOMER_IMAGE_SIZE, isAllowedImageFile, 'Only JPG, PNG, WebP, GIF or AVIF images are allowed')
export const avatarUpload = makeUpload(MAX_AVATAR_SIZE, isAllowedImageFile, 'Only JPG, PNG, WebP, GIF or AVIF images are allowed')
export default upload
