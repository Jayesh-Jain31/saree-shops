import multer from 'multer'

export const MAX_MEDIA_FILE_SIZE = 50 * 1024 * 1024

const allowedVideoTypes = new Set([
    'video/mp4',
    'video/webm',
    'video/quicktime',
])

const allowedVideoExtensions = new Set(['mp4', 'webm', 'mov'])

const getExtension = (fileName = '') => String(fileName).split('.').pop()?.toLowerCase() || ''

export const isAllowedMediaFile = (file) => {
    if (!file) return false
    const mimeType = String(file.mimetype || '').toLowerCase()
    const extension = getExtension(file.originalname)

    if (mimeType.startsWith('image/')) return true
    return allowedVideoTypes.has(mimeType) || allowedVideoExtensions.has(extension)
}

const storage = multer.memoryStorage()

const upload = multer({
    storage,
    limits: { fileSize: MAX_MEDIA_FILE_SIZE, files: 1 },
    fileFilter: (request, file, callback) => {
        if (isAllowedMediaFile(file)) return callback(null, true)
        const error = new Error('Only images and MP4, WebM or MOV videos are allowed')
        error.code = 'INVALID_MEDIA_TYPE'
        return callback(error)
    },
})

export default upload
