import { Router } from 'express'
import multer from 'multer'
import auth from '../middleware/auth.js'
import uploadImageController from '../controllers/uploadImage.controller.js'
import upload from '../middleware/multer.js'

const uploadRouter = Router()

const handleUpload = (request, response, next) => {
    upload.single("image")(request, response, (error) => {
        if (!error) return next()

        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            return response.status(413).json({
                message: 'File is too large. Maximum size is 50MB',
                error: true,
                success: false,
            })
        }

        return response.status(400).json({
            message: error.message || 'Invalid upload file',
            error: true,
            success: false,
        })
    })
}

uploadRouter.post("/upload",auth,handleUpload,uploadImageController)

export default uploadRouter
