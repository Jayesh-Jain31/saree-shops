import uploadImageClodinary from '../utils/uploadImageClodinary.js'
import { isAllowedImageFile, isAllowedMediaFile, MAX_CUSTOMER_IMAGE_SIZE, MAX_MEDIA_FILE_SIZE } from '../middleware/multer.js'

const makeUploadController = ({ checker, maxSize, message }) => async (request, response) => {
    try {
        const file = request.file
        if (!file) return response.status(400).json({ message: 'Please choose a file', error: true, success: false })
        if (!checker(file)) return response.status(400).json({ message, error: true, success: false })
        if (file.size > maxSize) return response.status(413).json({ message: `File is too large. Maximum size is ${Math.round(maxSize / 1024 / 1024)}MB`, error: true, success: false })
        const upload = await uploadImageClodinary(file)
        const url = String(upload?.secure_url || upload?.url || '').replace(/^http:\/\//i, 'https://')
        if (!url) return response.status(502).json({ message: 'Upload failed. Please try again.', error: true, success: false })
        return response.json({ message: 'Upload done', data: { ...upload, url, secure_url: url }, success: true, error: false })
    } catch {
        return response.status(500).json({ message: 'Upload failed. Please try again.', error: true, success: false })
    }
}

export const uploadCustomerImageController = makeUploadController({
    checker: isAllowedImageFile,
    maxSize: MAX_CUSTOMER_IMAGE_SIZE,
    message: 'Only JPG, PNG, WebP, GIF or AVIF images are allowed',
})

const uploadImageController = makeUploadController({
    checker: isAllowedMediaFile,
    maxSize: MAX_MEDIA_FILE_SIZE,
    message: 'Only JPG, PNG, WebP, GIF, AVIF images and MP4, WebM or MOV videos are allowed',
})

export default uploadImageController
