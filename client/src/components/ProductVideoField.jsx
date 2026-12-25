import React, { useState } from 'react'
import toast from 'react-hot-toast'
import { FaCloudUploadAlt } from 'react-icons/fa'
import { MdClose, MdVideocam } from 'react-icons/md'
import uploadImage, { validateMediaFile } from '../utils/UploadImage'
import Loading from './Loading'

const ProductVideoField = ({ video = '', videoPoster = '', onChange }) => {
  const [uploading, setUploading] = useState('')

  const handleUpload = async (event, field, kind) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return

    const validationError = validateMediaFile(file, kind)
    if (validationError) {
      toast.error(validationError)
      return
    }

    setUploading(field)
    try {
      const response = await uploadImage(file)
      const uploadedUrl = response?.data?.data?.secure_url || response?.data?.data?.url
      if (uploadedUrl) {
        onChange(field, uploadedUrl)
        toast.success(kind === 'video' ? 'Product video uploaded' : 'Video poster uploaded')
      } else {
        toast.error(response?.response?.data?.message || 'Upload failed')
      }
    } catch {
      toast.error('Upload failed')
    } finally {
      setUploading('')
    }
  }

  return (
    <div className='grid gap-2 rounded-2xl border border-[#b7c69c] bg-[#f7f8ec] p-4'>
      <div>
        <p className='font-semibold text-[#2f4230] flex items-center gap-2'><MdVideocam className='text-[#789575]' /> Product Video <span className='text-xs font-normal text-stone-500'>(optional)</span></p>
        <p className='text-xs text-stone-500 mt-1'>MP4, WebM or MOV · maximum 50MB. It will appear in the product gallery with a play button.</p>
      </div>

      {video ? (
        <div className='relative overflow-hidden rounded-2xl border border-[#b7c69c] bg-[#1e2d20]'>
          <video
            src={video}
            poster={videoPoster || undefined}
            className='w-full max-h-80 object-contain bg-[#1e2d20]'
            controls
            muted
            loop
            playsInline
            preload='metadata'
          />
          <button
            type='button'
            onClick={() => onChange('video', '')}
            className='absolute top-2 right-2 flex items-center gap-1 rounded-full bg-white/95 px-3 py-1.5 text-xs font-bold text-red-600 shadow'
          >
            <MdClose /> Remove video
          </button>
        </div>
      ) : (
        <label className='flex h-24 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#b7c69c] bg-white/70 text-[#4f6b4e] transition hover:border-[#789575] hover:bg-[#E5E8CE]/60'>
          {uploading === 'video' ? <Loading /> : <><FaCloudUploadAlt size={30} /><span className='mt-1 text-sm font-semibold'>Upload Product Video</span></>}
          <input
            type='file'
            className='hidden'
            accept='video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov'
            onChange={(event) => handleUpload(event, 'video', 'video')}
            disabled={uploading === 'video'}
          />
        </label>
      )}

      <div className='grid gap-1.5'>
        <p className='text-sm font-semibold text-stone-700'>Video Poster Image <span className='font-normal text-stone-400'>(optional)</span></p>
        {videoPoster ? (
          <div className='relative w-36 overflow-hidden rounded-2xl border border-[#b7c69c] bg-white'>
            <img src={videoPoster} alt='Product video poster' className='h-28 w-full object-cover' />
            <button
              type='button'
              onClick={() => onChange('videoPoster', '')}
              className='absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/95 text-red-600 shadow'
              aria-label='Remove video poster'
            >
              <MdClose />
            </button>
          </div>
        ) : (
          <label className='flex h-16 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#d3dab8] bg-white/70 text-sm font-semibold text-[#4f6b4e] transition hover:border-[#789575] hover:bg-[#E5E8CE]/60'>
            {uploading === 'videoPoster' ? <Loading /> : <><FaCloudUploadAlt size={20} /> Upload Poster Image</>}
            <input
              type='file'
              className='hidden'
              accept='image/*'
              onChange={(event) => handleUpload(event, 'videoPoster', 'image')}
              disabled={uploading === 'videoPoster'}
            />
          </label>
        )}
      </div>
    </div>
  )
}

export default ProductVideoField
