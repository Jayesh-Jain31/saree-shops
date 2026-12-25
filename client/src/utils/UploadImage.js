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

// Error contract: resolves with the Axios response on success and THROWS
// an Error carrying the server's message on failure (including HTTP 200
// with success:false, or a success response with no usable URL). Callers
// must wrap in try/catch — failures are never returned as a fake response.
const uploadImage = async (image) => {
    const formData = new FormData()
    formData.append('image', image)

    let response
    try {
        response = await Axios({
            ...SummaryApi.uploadImage,
            data: formData,
            timeout: 10 * 60 * 1000,
        })
    } catch (error) {
        throw new Error(error?.response?.data?.message || error?.message || 'Upload failed. Please try again.')
    }

    if (response?.data?.success === false) {
        throw new Error(response.data.message || 'Upload failed. Please try again.')
    }

    const uploaded = response?.data?.data
    if (uploaded?.secure_url) {
        uploaded.url = uploaded.secure_url
    }
    if (!uploaded?.url) {
        throw new Error(response?.data?.message || 'Upload finished but no file URL was returned. Please try again.')
    }

    return response
}

export const uploadMedia = uploadImage

export default uploadImage
