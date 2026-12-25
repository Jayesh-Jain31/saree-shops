import uploadImageClodinary from "../utils/uploadImageClodinary.js"
import { isAllowedMediaFile, MAX_MEDIA_FILE_SIZE } from "../middleware/multer.js"

const uploadImageController = async(request,response)=>{
    try {
        const file = request.file

        if (!file) {
            return response.status(400).json({
                message : "Please choose an image or video file",
                error : true,
                success : false
            })
        }

        if (!isAllowedMediaFile(file)) {
            return response.status(400).json({
                message : "Only images and MP4, WebM or MOV videos are allowed",
                error : true,
                success : false
            })
        }

        if (file.size > MAX_MEDIA_FILE_SIZE) {
            return response.status(413).json({
                message : "File is too large. Maximum size is 50MB",
                error : true,
                success : false
            })
        }

        const uploadImage = await uploadImageClodinary(file)

        return response.json({
            message : "Upload done",
            data : uploadImage,
            success : true,
            error : false
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export default uploadImageController
