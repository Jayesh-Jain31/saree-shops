import React, { useEffect, useState } from 'react'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import uploadImage, { validateMediaFile } from '../utils/UploadImage'
import toast from 'react-hot-toast'
import {
  MdAdd, MdEdit, MdDelete, MdImage, MdClose, MdSave,
  MdVisibility, MdVisibilityOff, MdArrowUpward, MdArrowDownward, MdVideocam, MdPlayArrow
} from 'react-icons/md'
import { FaImages, FaPlus, FaTrash } from 'react-icons/fa'
import AdminConfirmModal, { AdminErrorState } from '../components/AdminConfirmModal'
import { apiErrorMessage, ensureSuccess, safeNotificationTarget } from '../utils/adminHelpers'

const MAX_SLIDES = 4
const MIN_SLIDES = 1

const emptySlide = { mediaType: 'image', image: '', imageMobile: '', video: '', videoMobile: '', poster: '', title: '', link: '' }

const normalizeSlide = (slide = {}) => ({
  ...emptySlide,
  ...slide,
  mediaType: slide.mediaType === 'video' || (!slide.image && slide.video) ? 'video' : 'image',
})

const isValidSlide = (slide) => slide?.mediaType === 'video' ? Boolean(slide.video) : Boolean(slide?.image)

const emptyForm = {
  title: '',
  slides: [{ ...emptySlide }],
  isActive: true,
  displayOrder: 0,
  placement: 'hero',
}

const SlideEditor = ({ slide, index, total, onChange, onRemove, uploading, onUploadMedia }) => (
  <div className='border border-gray-200 rounded-xl p-4 bg-gray-50 relative'>
    <div className='flex items-center justify-between mb-3'>
      <span className='text-xs font-bold text-gray-600 bg-white border rounded-full px-2.5 py-0.5'>Slide {index + 1}</span>
      {total > MIN_SLIDES && (
        <button
          type='button'
          onClick={() => onRemove(index)}
          className='w-7 h-7 flex items-center justify-center rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 transition-colors'
          title='Remove slide'
        >
          <FaTrash size={11} />
        </button>
      )}
    </div>

    <div className='grid grid-cols-2 gap-2 mb-3' role='group' aria-label={`Slide ${index + 1} media type`}>
      {[
        { value: 'image', label: 'Image', icon: MdImage },
        { value: 'video', label: 'Video', icon: MdVideocam },
      ].map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type='button'
          onClick={() => onChange(index, 'mediaType', value)}
          aria-pressed={slide.mediaType === value}
          className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${slide.mediaType === value ? 'border-[#789575] bg-[#E5E8CE] text-[#2f4230] shadow-sm' : 'border-gray-200 bg-white text-gray-500 hover:border-[#b7c69c]'}`}
        >
          <Icon size={16} /> {label}
        </button>
      ))}
    </div>

    {slide.mediaType === 'video' ? (
      <>
        <div className='mb-3'>
          <label className='block text-[11px] font-semibold text-gray-500 mb-1'>
            Desktop Video <span className='text-red-500'>*</span>
            <span className='font-normal text-gray-400 ml-1'>(MP4/WebM/MOV · max 50MB)</span>
          </label>
          {slide.video ? (
            <div className='relative rounded-lg overflow-hidden border border-[#b7c69c] bg-[#1e2d20]' style={{ height: '150px' }}>
              <video src={slide.video} poster={slide.poster || undefined} className='w-full h-full object-cover' controls muted loop playsInline preload='metadata' />
              <button type='button' onClick={() => onChange(index, 'video', '')} className='absolute top-1.5 right-1.5 w-6 h-6 bg-white/90 border rounded-md flex items-center justify-center text-red-500' aria-label='Remove desktop video'><MdClose size={13} /></button>
            </div>
          ) : (
            <label className='flex flex-col items-center justify-center border-2 border-dashed border-[#b7c69c] rounded-lg cursor-pointer hover:border-[#789575] hover:bg-[#f7f8ec] transition-colors' style={{ height: '90px' }}>
              {uploading?.video === index ? <div className='w-5 h-5 border-2 border-[#789575] border-t-transparent rounded-full animate-spin'></div> : <><MdVideocam className='text-[#789575] mb-1' size={24} /><span className='text-xs text-gray-500'>Click to upload video</span></>}
              <input type='file' accept='video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov' className='hidden' onChange={e => onUploadMedia(e, index, 'video', 'video')} disabled={uploading?.video === index} />
            </label>
          )}
        </div>

        <div className='grid sm:grid-cols-2 gap-3 mb-3'>
          <div>
            <label className='block text-[11px] font-semibold text-gray-500 mb-1'>Mobile Video <span className='font-normal text-gray-400'>(optional)</span></label>
            {slide.videoMobile ? (
              <div className='relative rounded-lg overflow-hidden border border-[#b7c69c] bg-[#1e2d20]' style={{ height: '90px' }}>
                <video src={slide.videoMobile} poster={slide.poster || undefined} className='w-full h-full object-cover' controls muted loop playsInline preload='metadata' />
                <button type='button' onClick={() => onChange(index, 'videoMobile', '')} className='absolute top-1.5 right-1.5 w-6 h-6 bg-white/90 border rounded-md flex items-center justify-center text-red-500' aria-label='Remove mobile video'><MdClose size={13} /></button>
              </div>
            ) : (
              <label className='flex flex-col items-center justify-center border-2 border-dashed border-gray-200 rounded-lg cursor-pointer hover:border-[#789575] hover:bg-[#f7f8ec] transition-colors' style={{ height: '70px' }}>
                {uploading?.videoMobile === index ? <div className='w-4 h-4 border-2 border-[#789575] border-t-transparent rounded-full animate-spin'></div> : <span className='text-xs text-gray-400'>+ Mobile video</span>}
                <input type='file' accept='video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov' className='hidden' onChange={e => onUploadMedia(e, index, 'videoMobile', 'video')} disabled={uploading?.videoMobile === index} />
              </label>
            )}
          </div>
          <div>
            <label className='block text-[11px] font-semibold text-gray-500 mb-1'>Poster Image <span className='font-normal text-gray-400'>(optional)</span></label>
            {slide.poster ? (
              <div className='relative rounded-lg overflow-hidden border border-gray-200' style={{ height: '90px' }}>
                <img src={slide.poster} alt='Video poster' className='w-full h-full object-cover' />
                <button type='button' onClick={() => onChange(index, 'poster', '')} className='absolute top-1.5 right-1.5 w-6 h-6 bg-white/90 border rounded-md flex items-center justify-center text-red-500' aria-label='Remove poster image'><MdClose size={13} /></button>
              </div>
            ) : (
              <label className='flex flex-col items-center justify-center border-2 border-dashed border-gray-200 rounded-lg cursor-pointer hover:border-[#789575] hover:bg-[#f7f8ec] transition-colors' style={{ height: '70px' }}>
                {uploading?.poster === index ? <div className='w-4 h-4 border-2 border-[#789575] border-t-transparent rounded-full animate-spin'></div> : <span className='text-xs text-gray-400'>+ Poster image</span>}
                <input type='file' accept='image/*' className='hidden' onChange={e => onUploadMedia(e, index, 'poster', 'image')} disabled={uploading?.poster === index} />
              </label>
            )}
          </div>
        </div>
      </>
    ) : (
      <>

    {/* Desktop image */}
    <div className='mb-3'>
      <label className='block text-[11px] font-semibold text-gray-500 mb-1'>
        Desktop Image <span className='text-red-500'>*</span>
        <span className='font-normal text-gray-400 ml-1'>(1400×400px recommended)</span>
      </label>
      {slide.image ? (
        <div className='relative rounded-lg overflow-hidden border border-gray-200' style={{ height: '110px' }}>
          <img src={slide.image} alt='desktop' className='w-full h-full object-cover' />
          <button
            type='button'
            onClick={() => onChange(index, 'image', '')}
            className='absolute top-1.5 right-1.5 w-6 h-6 bg-white/90 border rounded-md flex items-center justify-center text-red-500'
          >
            <MdClose size={13} />
          </button>
        </div>
      ) : (
        <label className='flex flex-col items-center justify-center border-2 border-dashed border-gray-200 rounded-lg cursor-pointer hover:border-green-400 hover:bg-green-50 transition-colors' style={{ height: '80px' }}>
          {uploading?.desktop === index ? (
            <div className='w-5 h-5 border-2 border-green-500 border-t-transparent rounded-full animate-spin'></div>
          ) : (
            <>
              <MdImage className='text-gray-300 mb-1' size={22} />
              <span className='text-xs text-gray-400'>Click to upload</span>
            </>
          )}
          <input type='file' accept='image/*' className='hidden'
            onChange={e => onUploadMedia(e, index, 'image', 'image')} disabled={uploading?.desktop === index} />
        </label>
      )}
    </div>

    {/* Mobile image */}
    <div className='mb-3'>
      <label className='block text-[11px] font-semibold text-gray-500 mb-1'>
        Mobile Image <span className='font-normal text-gray-400'>(optional · 800×400px)</span>
      </label>
      {slide.imageMobile ? (
        <div className='relative rounded-lg overflow-hidden border border-gray-200' style={{ height: '80px' }}>
          <img src={slide.imageMobile} alt='mobile' className='w-full h-full object-cover' />
          <button
            type='button'
            onClick={() => onChange(index, 'imageMobile', '')}
            className='absolute top-1.5 right-1.5 w-6 h-6 bg-white/90 border rounded-md flex items-center justify-center text-red-500'
          >
            <MdClose size={13} />
          </button>
        </div>
      ) : (
        <label className='flex flex-col items-center justify-center border-2 border-dashed border-gray-200 rounded-lg cursor-pointer hover:border-purple-400 hover:bg-purple-50 transition-colors' style={{ height: '60px' }}>
          {uploading?.mobile === index ? (
            <div className='w-4 h-4 border-2 border-purple-500 border-t-transparent rounded-full animate-spin'></div>
          ) : (
            <span className='text-xs text-gray-400'>+ Mobile image</span>
          )}
          <input type='file' accept='image/*' className='hidden'
            onChange={e => onUploadMedia(e, index, 'imageMobile', 'image')} disabled={uploading?.mobile === index} />
        </label>
      )}
    </div>

      </>
    )}

    {/* Slide title & link */}
    <div className='grid grid-cols-2 gap-2'>
      <div>
        <label className='block text-[11px] font-semibold text-gray-500 mb-1'>Slide Title</label>
        <input
          type='text'
          value={slide.title}
          onChange={e => onChange(index, 'title', e.target.value)}
          placeholder='e.g. Summer Sale'
          className='w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-green-500'
        />
      </div>
      <div>
        <label className='block text-[11px] font-semibold text-gray-500 mb-1'>Click Link</label>
        <input
          type='text'
          value={slide.link}
          onChange={e => onChange(index, 'link', e.target.value)}
          placeholder='/category or URL'
          className='w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-green-500'
        />
      </div>
    </div>
  </div>
)

const BannerAdmin = () => {
  const [banners, setBanners] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [uploading, setUploading] = useState({})
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [previewSlide, setPreviewSlide] = useState({})

  const fetchBanners = async () => {
    try {
      setLoading(true)
      setLoadError('')
      const res = await Axios({ ...SummaryApi.getAllBannersAdmin })
      const data = ensureSuccess(res, 'Failed to load banners')
      setBanners(Array.isArray(data.data) ? data.data : [])
    } catch (e) {
      setLoadError(apiErrorMessage(e, 'Failed to load banners'))
      setBanners([])
    }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchBanners() }, [])

  // Normalize old single-image banners to slides format
  const normalizeBanner = (banner) => {
    if (banner.slides && banner.slides.length > 0) return banner.slides.map(normalizeSlide)
    if (banner.image) return [normalizeSlide({ image: banner.image, imageMobile: banner.imageMobile || '', title: banner.title || '', link: banner.link || '' })]
    return [{ ...emptySlide }]
  }

  const openCreate = () => {
    setEditingId(null)
    setForm({ ...emptyForm, slides: [{ ...emptySlide }], displayOrder: banners.length })
    setShowForm(true)
  }

  const openEdit = (banner) => {
    setEditingId(banner._id)
    setForm({
      title: banner.title || '',
      slides: normalizeBanner(banner),
      isActive: banner.isActive,
      displayOrder: banner.displayOrder,
      placement: banner.placement || 'hero',
    })
    setShowForm(true)
  }

  const handleSlideChange = (index, field, value) => {
    setForm(f => {
      const slides = [...f.slides]
      slides[index] = { ...slides[index], [field]: value }
      return { ...f, slides }
    })
  }

  const addSlide = () => {
    if (form.slides.length >= MAX_SLIDES) {
      toast.error(`Maximum ${MAX_SLIDES} slides allowed`)
      return
    }
    setForm(f => ({ ...f, slides: [...f.slides, { ...emptySlide }] }))
  }

  const removeSlide = (index) => {
    setForm(f => ({ ...f, slides: f.slides.filter((_, i) => i !== index) }))
  }

  const handleUploadSlideMedia = async (e, index, field, kind) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    const validationError = validateMediaFile(file, kind)
    if (validationError) {
      toast.error(validationError)
      return
    }
    const uploadingKey = field === 'image' ? 'desktop' : field === 'imageMobile' ? 'mobile' : field
    setUploading(u => ({ ...u, [uploadingKey]: index }))
    try {
      const res = await uploadImage(file)
      const uploadedUrl = res?.data?.data?.secure_url || res?.data?.data?.url
      if (uploadedUrl) {
        handleSlideChange(index, field, uploadedUrl)
        toast.success(kind === 'video' ? 'Video uploaded' : 'Image uploaded')
      } else {
        toast.error('Upload failed')
      }
    } catch (error) { toast.error(error?.message || 'Upload failed') }
    finally { setUploading(u => ({ ...u, [uploadingKey]: undefined })) }
  }

  const handleSave = async () => {
    const validSlides = form.slides.map(normalizeSlide).filter(isValidSlide)
    if (validSlides.length === 0) {
      toast.error('Please upload at least one banner image or desktop video')
      return
    }
    const badLink = validSlides.find(slide => slide.link && !safeNotificationTarget(slide.link))
    if (badLink) {
      toast.error('Banner link must start with / (inside the shop) or be an https:// URL')
      return
    }
    if (saving) return
    setSaving(true)
    try {
      const payload = {
        title: form.title,
        slides: validSlides,
        image: validSlides[0]?.image || validSlides[0]?.poster || '',
        imageMobile: validSlides[0]?.imageMobile || validSlides[0]?.poster || '',
        link: validSlides[0]?.link || '',
        isActive: form.isActive,
        displayOrder: form.displayOrder,
        placement: form.placement || 'hero',
      }
      let res
      if (editingId) {
        res = await Axios({ ...SummaryApi.updateBanner, url: `${SummaryApi.updateBanner.url}/${editingId}`, data: payload })
      } else {
        res = await Axios({ ...SummaryApi.createBanner, data: payload })
      }
      const data = ensureSuccess(res, 'Failed to save banner')
      toast.success(data.message || (editingId ? 'Banner updated' : 'Banner created'))
      setShowForm(false)
      fetchBanners()
    } catch (e) { toast.error(apiErrorMessage(e, 'Failed to save banner')) }
    finally { setSaving(false) }
  }

  const handleDelete = async (id) => {
    if (deleting) return
    setDeleting(true)
    try {
      const res = await Axios({ ...SummaryApi.deleteBanner, url: `${SummaryApi.deleteBanner.url}/${id}` })
      const data = ensureSuccess(res, 'Failed to delete banner')
      toast.success(data.message || 'Banner deleted')
      setDeleteId(null)
      fetchBanners()
    } catch (e) { toast.error(apiErrorMessage(e, 'Failed to delete banner')) }
    finally { setDeleting(false) }
  }

  const handleToggleActive = async (banner) => {
    if (busyId) return
    setBusyId(banner._id)
    try {
      const res = await Axios({
        ...SummaryApi.updateBanner,
        url: `${SummaryApi.updateBanner.url}/${banner._id}`,
        data: { ...banner, isActive: !banner.isActive },
      })
      ensureSuccess(res, 'Failed to update banner')
      toast.success(banner.isActive ? 'Banner hidden' : 'Banner visible')
      fetchBanners()
    } catch (e) { toast.error(apiErrorMessage(e, 'Failed to update banner')) }
    finally { setBusyId(null) }
  }

  const handleReorder = async (banner, direction) => {
    const idx = banners.findIndex(b => b._id === banner._id)
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= banners.length) return
    const swapBanner = banners[swapIdx]
    if (busyId) return
    setBusyId(banner._id)
    try {
      const results = await Promise.all([
        Axios({ ...SummaryApi.updateBanner, url: `${SummaryApi.updateBanner.url}/${banner._id}`, data: { ...banner, displayOrder: swapBanner.displayOrder } }),
        Axios({ ...SummaryApi.updateBanner, url: `${SummaryApi.updateBanner.url}/${swapBanner._id}`, data: { ...swapBanner, displayOrder: banner.displayOrder } }),
      ])
      results.forEach(r => ensureSuccess(r, 'Failed to reorder banners'))
      fetchBanners()
    } catch (e) { toast.error(apiErrorMessage(e, 'Failed to reorder banners')) }
    finally { setBusyId(null) }
  }

  const getBannerSlides = (banner) => {
    if (banner.slides && banner.slides.length > 0) return banner.slides.map(normalizeSlide)
    if (banner.image) return [normalizeSlide({ image: banner.image, imageMobile: banner.imageMobile || '', title: banner.title || '', link: banner.link || '' })]
    return []
  }

  return (
    <div className='min-h-screen bg-gray-50'>
      {/* Header */}
      <div className='bg-white border-b sticky top-0 z-10'>
        <div className='max-w-5xl mx-auto p-4 flex items-center justify-between'>
          <div className='flex items-center gap-3'>
            <div className='w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center'>
              <FaImages className='text-purple-600' size={18} />
            </div>
            <div>
              <h1 className='font-bold text-xl text-gray-800'>Banner Management</h1>
              <p className='text-xs text-gray-500'>{banners.length} banner{banners.length !== 1 ? 's' : ''} · each banner can have up to {MAX_SLIDES} slides</p>
            </div>
          </div>
          <button onClick={openCreate} className='flex items-center gap-2 bg-green-600 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-green-700 transition-colors shadow-sm'>
            <MdAdd size={18} /> Add Banner
          </button>
        </div>
      </div>

      <div className='max-w-5xl mx-auto p-4'>
        <div className='bg-blue-50 border border-blue-200 rounded-xl p-3 mb-4 text-xs text-blue-700'>
          <strong>How it works:</strong> Each slide can be an <strong>image or video</strong>. Video slides play fully before moving to the next slide; a single video loops.
          <strong>Hero</strong> = top of homepage. <strong>Section 1/2/3</strong> = full-width banner between product sections (after 2nd, 4th, 6th category).
        </div>

        {loading ? (
          <div className='space-y-3'>{[1,2,3].map(i => <div key={i} className='bg-white rounded-xl border h-32 animate-pulse'></div>)}</div>
        ) : loadError ? (
          <AdminErrorState message={loadError} onRetry={fetchBanners} />
        ) : banners.length === 0 ? (
          <div className='flex flex-col items-center justify-center py-20 text-gray-400'>
            <FaImages size={48} className='mb-4' />
            <p className='font-semibold text-gray-500 text-lg'>No banners yet</p>
            <p className='text-sm mt-1 mb-4'>Add your first banner to show on the homepage</p>
            <button onClick={openCreate} className='flex items-center gap-2 bg-green-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-green-700'>
              <MdAdd size={18} /> Create First Banner
            </button>
          </div>
        ) : (
          <div className='space-y-3'>
            {banners.map((banner, idx) => {
              const slides = getBannerSlides(banner)
              const currentSlide = previewSlide[banner._id] || 0
              return (
                <div key={banner._id} className={`bg-white rounded-xl border overflow-hidden shadow-sm ${!banner.isActive ? 'opacity-60' : ''}`}>
                  <div className='flex items-stretch'>
                    {/* Slides preview strip */}
                    <div className='flex-shrink-0 bg-gray-50 border-r border-gray-100 flex flex-col w-24 sm:w-36 md:w-48'>
                      {slides.length > 0 && (
                        <div className='relative h-20 sm:h-24 md:h-28 bg-[#E5E8CE]'>
                          {slides[currentSlide]?.mediaType === 'video' && slides[currentSlide]?.video ? (
                            <>
                              <video src={slides[currentSlide].video} poster={slides[currentSlide].poster || undefined} className='w-full h-full object-cover' muted loop playsInline preload='metadata' />
                              <span className='absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-[#1e2d20]/80 text-white text-[9px] font-bold px-2 py-0.5'><MdPlayArrow size={11} /> VIDEO</span>
                            </>
                          ) : (
                            <img
                              src={slides[currentSlide]?.image || slides[currentSlide]?.poster || slides[0]?.image || slides[0]?.poster}
                              alt=''
                              className='w-full h-full object-cover'
                            />
                          )}
                          {!banner.isActive && (
                            <div className='absolute inset-0 bg-white/60 flex items-center justify-center'>
                              <span className='text-[10px] font-bold text-gray-500 bg-white px-2 py-0.5 rounded-full border'>HIDDEN</span>
                            </div>
                          )}
                        </div>
                      )}
                      {/* Slide thumbnails */}
                      {slides.length > 1 && (
                        <div className='flex gap-1 p-1.5 overflow-x-auto'>
                          {slides.map((slide, si) => (
                            <button
                              key={si}
                              onClick={() => setPreviewSlide(p => ({ ...p, [banner._id]: si }))}
                              className={`relative flex-shrink-0 w-8 h-8 rounded overflow-hidden border-2 transition-all bg-[#E5E8CE] ${(previewSlide[banner._id] || 0) === si ? 'border-[#789575]' : 'border-transparent'}`}
                            >
                              {slide.mediaType === 'video' && slide.video ? (
                                <>
                                  <video src={slide.video} poster={slide.poster || undefined} className='w-full h-full object-cover' muted playsInline preload='metadata' />
                                  <span className='absolute inset-0 flex items-center justify-center bg-[#1e2d20]/25 text-white'><MdPlayArrow size={14} /></span>
                                </>
                              ) : (
                                <img src={slide.image || slide.poster} alt='' className='w-full h-full object-cover' />
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Info */}
                    <div className='flex-1 p-4 min-w-0'>
                      <div className='flex items-start justify-between gap-2'>
                        <div className='min-w-0'>
                          <p className='font-semibold text-gray-800 text-sm line-clamp-1'>
                            {banner.title || <span className='text-gray-400 italic'>No title</span>}
                          </p>
                          <div className='flex flex-wrap items-center gap-2 mt-2'>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${banner.isActive ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                              {banner.isActive ? 'Visible' : 'Hidden'}
                            </span>
                            <span className='text-[10px] px-2 py-0.5 rounded-full font-semibold bg-purple-50 text-purple-700 border border-purple-200'>
                              {slides.length} slide{slides.length !== 1 ? 's' : ''}
                            </span>
                            {(() => {
                              const placementLabels = {
                                'hero': 'Hero',
                                'section-1': 'Section 1',
                                'section-2': 'Section 2',
                                'section-3': 'Section 3'
                              }
                              const placementColors = {
                                'hero': 'bg-blue-50 text-blue-700 border-blue-200',
                                'section-1': 'bg-pink-50 text-pink-700 border-pink-200',
                                'section-2': 'bg-orange-50 text-orange-700 border-orange-200',
                                'section-3': 'bg-teal-50 text-teal-700 border-teal-200'
                              }
                              return (
                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${placementColors[banner.placement] || placementColors['hero']}`}>
                                  {placementLabels[banner.placement] || 'Hero'}
                                </span>
                              )
                            })()}
                            <span className='text-[10px] text-gray-400'>Order: {banner.displayOrder}</span>
                          </div>
                          {slides.length > 1 && (
                            <p className='text-[10px] text-gray-400 mt-1'>Click thumbnails above to preview each slide</p>
                          )}
                        </div>

                        {/* Actions */}
                        <div className='flex items-center gap-1 flex-shrink-0'>
                          <button onClick={() => handleReorder(banner, 'up')} disabled={idx === 0 || busyId === banner._id} className='w-8 h-8 rounded-lg border flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-50 disabled:opacity-30'>
                            <MdArrowUpward size={15} />
                          </button>
                          <button onClick={() => handleReorder(banner, 'down')} disabled={idx === banners.length - 1 || busyId === banner._id} className='w-8 h-8 rounded-lg border flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-50 disabled:opacity-30'>
                            <MdArrowDownward size={15} />
                          </button>
                          <button onClick={() => handleToggleActive(banner)} disabled={busyId === banner._id} className='w-8 h-8 rounded-lg border flex items-center justify-center text-gray-400 hover:text-purple-600 hover:border-purple-300 hover:bg-purple-50'>
                            {banner.isActive ? <MdVisibilityOff size={15} /> : <MdVisibility size={15} />}
                          </button>
                          <button onClick={() => openEdit(banner)} className='w-8 h-8 rounded-lg border flex items-center justify-center text-gray-400 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50'>
                            <MdEdit size={15} />
                          </button>
                          <button onClick={() => setDeleteId(banner._id)} className='w-8 h-8 rounded-lg border flex items-center justify-center text-gray-400 hover:text-red-600 hover:border-red-300 hover:bg-red-50'>
                            <MdDelete size={15} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Create/Edit Modal */}
      {showForm && (
        <div className='fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4'>
          <div className='bg-white w-full sm:max-w-2xl sm:rounded-2xl max-h-[92vh] flex flex-col'>
            {/* Modal header */}
            <div className='flex items-center justify-between p-4 border-b flex-shrink-0'>
              <div>
                <h2 className='font-bold text-lg text-gray-800'>{editingId ? 'Edit Banner' : 'Add New Banner'}</h2>
                <p className='text-xs text-gray-400'>Add up to {MAX_SLIDES} slides that auto-rotate on the homepage</p>
              </div>
              <button onClick={() => setShowForm(false)} className='w-8 h-8 rounded-lg border flex items-center justify-center text-gray-400 hover:bg-gray-50'>
                <MdClose size={18} />
              </button>
            </div>

            <div className='overflow-y-auto flex-1 p-4 space-y-4'>
              {/* Banner group title + placement */}
              <div className='grid grid-cols-2 gap-3'>
                <div>
                  <label className='block text-xs font-semibold text-gray-600 mb-1.5'>Banner Group Name <span className='font-normal text-gray-400'>(optional)</span></label>
                  <input
                    type='text'
                    value={form.title}
                    onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                    placeholder='e.g. "Homepage Hero" or "Seasonal Sale"'
                    className='w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500'
                  />
                </div>
                <div>
                  <label className='block text-xs font-semibold text-gray-600 mb-1.5'>Placement</label>
                  <select
                    value={form.placement || 'hero'}
                    onChange={e => setForm(f => ({ ...f, placement: e.target.value }))}
                    className='w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500 bg-white'
                  >
                    <option value='hero'>Homepage Hero (Main Banner)</option>
                    <option value='section-1'>Section 1 — After 2nd Category</option>
                    <option value='section-2'>Section 2 — After 4th Category</option>
                    <option value='section-3'>Section 3 — After 6th Category</option>
                  </select>
                  <p className='text-[11px] text-gray-400 mt-1'>
                    {form.placement === 'hero' ? 'Shows at top of homepage' : `Shows between product sections on home page`}
                  </p>
                </div>
              </div>

              {/* Slides */}
              <div>
                <div className='flex items-center justify-between mb-2'>
                  <label className='text-xs font-semibold text-gray-600'>
                    Slides <span className='text-gray-400 font-normal'>({form.slides.length}/{MAX_SLIDES})</span>
                  </label>
                  {form.slides.length < MAX_SLIDES && (
                    <button
                      type='button'
                      onClick={addSlide}
                      className='flex items-center gap-1.5 text-xs bg-green-50 text-green-700 border border-green-200 px-3 py-1.5 rounded-lg font-semibold hover:bg-green-100 transition-colors'
                    >
                      <FaPlus size={10} /> Add Slide
                    </button>
                  )}
                </div>
                <div className='space-y-3'>
                  {form.slides.map((slide, i) => (
                    <SlideEditor
                      key={i}
                      slide={slide}
                      index={i}
                      total={form.slides.length}
                      onChange={handleSlideChange}
                      onRemove={removeSlide}
                      uploading={uploading}
                      onUploadMedia={handleUploadSlideMedia}
                    />
                  ))}
                </div>
              </div>

              {/* Settings */}
              <div className='grid grid-cols-2 gap-3'>
                <div>
                  <label className='block text-xs font-semibold text-gray-600 mb-1.5'>Display Order</label>
                  <input
                    type='number'
                    value={form.displayOrder}
                    onChange={e => setForm(f => ({ ...f, displayOrder: parseInt(e.target.value) || 0 }))}
                    min='0'
                    className='w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500'
                  />
                  <p className='text-[11px] text-gray-400 mt-1'>Lower = shown first</p>
                </div>
                <div className='flex flex-col justify-between'>
                  <label className='block text-xs font-semibold text-gray-600 mb-1.5'>Visibility</label>
                  <div className='flex items-center justify-between bg-gray-50 border border-gray-200 rounded-xl p-3'>
                    <span className='text-sm text-gray-700'>{form.isActive ? 'Visible' : 'Hidden'}</span>
                    <button
                      type='button'
                      onClick={() => setForm(f => ({ ...f, isActive: !f.isActive }))}
                      className={`relative w-10 h-5 rounded-full transition-colors ${form.isActive ? 'bg-green-500' : 'bg-gray-300'}`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${form.isActive ? 'translate-x-5' : 'translate-x-0'}`}></span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className='flex gap-3 p-4 border-t bg-gray-50 flex-shrink-0'>
              <button onClick={() => setShowForm(false)} className='flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-white'>
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving || form.slides.every(s => !isValidSlide(normalizeSlide(s)))}
                className='flex-1 flex items-center justify-center gap-2 py-2.5 bg-[#789575] text-white rounded-xl text-sm font-semibold hover:bg-[#4f6b4e] disabled:opacity-50 disabled:cursor-not-allowed'
              >
                {saving ? <div className='w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin'></div> : <MdSave size={16} />}
                {saving ? 'Saving…' : editingId ? 'Update Banner' : 'Create Banner'}
              </button>
            </div>
          </div>
        </div>
      )}

      <AdminConfirmModal
        open={!!deleteId}
        title='Delete this banner?'
        message='All slides in this banner will be permanently removed from the shop.'
        confirmLabel='Delete banner'
        danger
        busy={deleting}
        onCancel={() => setDeleteId(null)}
        onConfirm={() => handleDelete(deleteId)}
      />
    </div>
  )
}

export default BannerAdmin
