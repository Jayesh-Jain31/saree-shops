import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'

export const MAX_MEDIA_FILE_SIZE = 50 * 1024 * 1024

const videoTypes = new Set(['video/mp4', 'video/webm', 'video/quicktime'])
const videoExtensions = new Set(['mp4', 'webm', 'mov'])

const extensionOf = (file) => String(file?.name || '').split('.').pop()?.toLowerCase() || ''

export const validateMediaFile = (file, kind = 'media') => {
    if (!file) return 'Please choose a file'
    if (file.size > MAX_MEDIA_FILE_SIZE) return 'File is too large. Maximum size is 50MB'

    const isImage = String(file.type || '').startsWith('image/')
    const isVideo = videoTypes.has(file.type) || videoExtensions.has(extensionOf(file))

    if (kind === 'image' && !isImage) return 'Please choose an image file'
    if (kind === 'video' && !isVideo) return 'Please choose an MP4, WebM or MOV video'
    if (kind === 'media' && !isImage && !isVideo) return 'Only images and MP4, WebM or MOV videos are allowed'
    return ''
}

const uploadImage = async(image)=>{
    try {
        const formData = new FormData()
        formData.append('image',image)

        const response = await Axios({
            ...SummaryApi.uploadImage,
            data : formData,
            timeout: 10 * 60 * 1000,
        })

        const uploaded = response?.data?.data
        if (uploaded && !uploaded.url && uploaded.secure_url) {
            uploaded.url = uploaded.secure_url
        } else if (uploaded?.secure_url) {
            uploaded.url = uploaded.secure_url
        }

        return response
    } catch (error) {
        return error
    }
}

export const uploadMedia = uploadImage

export default uploadImage
