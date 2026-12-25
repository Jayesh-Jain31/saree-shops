import { Router } from 'express'
import multer from 'multer'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import uploadImageController, { uploadCustomerImageController } from '../controllers/uploadImage.controller.js'
import upload, { customerImageUpload } from '../middleware/multer.js'

const uploadRouter = Router()
const handleUpload = (uploader, maxLabel) => (request, response, next) => {
    uploader.single('image')(request, response, (error) => {
        if (!error) return next()
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            return response.status(413).json({ message: `File is too large. Maximum size is ${maxLabel}`, error: true, success: false })
        }
        return response.status(400).json({ message: error.message || 'Invalid upload file', error: true, success: false })
    })
}

// Product/banner/category media: admin only, image or video up to 50MB.
uploadRouter.post('/upload', auth, admin, handleUpload(upload, '50MB'), uploadImageController)
// Customer return/review evidence: authenticated, image only up to 5MB.
uploadRouter.post('/upload-customer-image', auth, handleUpload(customerImageUpload, '5MB'), uploadCustomerImageController)

export default uploadRouter
