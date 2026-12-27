import React, { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import BannerMedia from './BannerMedia'

const SectionBanner = ({ placement = 'section-1', className = '', overrideImage = '', overrideTitle = '', overrideEyebrow = '', overrideLink = '', overrideAlt = '' }) => {
  const [slides, setSlides] = useState([])
  const [current, setCurrent] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (overrideImage) {
      setLoading(false)
      return
    }
    const fetchBanners = async () => {
      try {
        const res = await Axios({
          ...SummaryApi.getBannersByPlacement,
          params: { placement }
        })
        if (res.data.success && res.data.data.length > 0) {
          const allSlides = []
          for (const banner of res.data.data) {
            // Safety: skip banners that don't match the requested placement
            if (banner.placement && banner.placement !== placement && banner.placement !== 'hero') continue
            if (banner.slides && banner.slides.length > 0) {
              allSlides.push(...banner.slides)
            } else if (banner.image) {
              allSlides.push({
                mediaType: 'image',
                image: banner.image,
                imageMobile: banner.imageMobile || '',
                video: '',
                videoMobile: '',
                poster: '',
                title: banner.title || '',
                link: banner.link || '',
              })
            }
          }
          setSlides(allSlides)
        } else {
          setSlides([])
        }
      } catch {
        setSlides([])
      } finally {
        setLoading(false)
      }
    }
    fetchBanners()
  }, [placement, overrideImage])

  const next = useCallback(() => setCurrent(c => (c + 1) % slides.length), [slides.length])
  const prev = useCallback(() => setCurrent(c => (c - 1 + slides.length) % slides.length), [slides.length])

  const currentSlide = slides[current]
  const currentIsVideo = currentSlide?.mediaType ? currentSlide.mediaType === 'video' : Boolean(currentSlide?.video)

  useEffect(() => {
    if (slides.length <= 1 || currentIsVideo) return
    const timer = setInterval(next, 5000)
    return () => clearInterval(timer)
  }, [slides.length, next, current, currentIsVideo])

  // Cotton Edit banner: real Cotton product/category image supplied by
  // Home, replacing the admin banner in this slot (circled in screenshot).
  if (overrideImage) {
    const content = (
      <div className='relative aspect-[16/10] w-full sm:aspect-[16/7] lg:aspect-[21/9]'>
        <img
          src={overrideImage}
          alt={overrideAlt || overrideTitle || 'Cotton saree'}
          loading='lazy'
          className='absolute inset-0 h-full w-full object-cover object-top transition duration-500 group-hover:scale-[1.02]'
        />
        <div aria-hidden='true' className='absolute inset-0 bg-gradient-to-t from-[#1e2d20]/70 via-[#1e2d20]/20 to-transparent sm:bg-gradient-to-r sm:from-[#1e2d20]/65 sm:via-[#1e2d20]/25 sm:to-transparent' />
        <div className='absolute inset-x-0 bottom-0 p-5 sm:inset-y-0 sm:right-auto sm:flex sm:max-w-md sm:flex-col sm:justify-center sm:p-8'>
          {overrideEyebrow && (
            <p className='text-[10px] font-bold uppercase tracking-[0.3em] text-[#E5E8CE] sm:text-[11px]'>{overrideEyebrow}</p>
          )}
          <p className='mt-2 font-serif text-3xl font-semibold leading-tight text-[#f7f8ec] drop-shadow sm:text-4xl'>
            {overrideTitle || 'Cotton Saree'}
          </p>
          {overrideLink && (
            <span className='mt-4 inline-flex min-h-[48px] w-fit items-center gap-2 rounded-full bg-[#f7f8ec] px-6 py-3 text-sm font-bold text-[#2f4230] shadow-lg transition group-hover:bg-white'>
              Shop Cotton Sarees <span aria-hidden='true'>→</span>
            </span>
          )}
        </div>
      </div>
    )
    return (
      <div className={`relative w-full overflow-hidden rounded-[1.75rem] border border-[#789575]/25 bg-[#E5E8CE] shadow-[0_14px_36px_rgba(47,66,48,0.13)] group my-4 ${className}`}>
        {overrideLink ? (
          <Link to={overrideLink} className='block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#789575]' aria-label={overrideTitle || 'Shop Cotton Sarees'}>
            {content}
          </Link>
        ) : content}
      </div>
    )
  }

  if (loading) {
    return (
      <div className={`w-full rounded-[1.75rem] overflow-hidden border border-[#789575]/20 shadow-[0_10px_28px_rgba(47,66,48,0.10)] my-4 ${className}`} style={{ height: '180px' }}>
        <div className='w-full h-full bg-gradient-to-r from-[#E5E8CE] via-[#d3dab8] to-[#E5E8CE] animate-pulse' />
      </div>
    )
  }

  if (slides.length === 0) return null

  const slide = slides[current]

  return (
    <div className={`relative w-full overflow-hidden rounded-[1.75rem] border border-[#789575]/20 shadow-[0_12px_32px_rgba(47,66,48,0.12)] group my-4 ${className}`}>
      <div key={current} className='transition-opacity duration-500'>
        {slide.link ? (
          <Link to={slide.link} className='block w-full' aria-label={slide.title || 'Open banner link'}>
            <BannerMedia slide={slide} variant='section' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
          </Link>
        ) : (
          <BannerMedia slide={slide} variant='section' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
        )}
      </div>

      <div aria-hidden='true' className='pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#1e2d20]/45 via-[#1e2d20]/10 to-transparent' />
      {slide.title && (
        <div className='pointer-events-none absolute bottom-8 left-4 right-4 z-[5] sm:left-6'>
          <p className='font-serif text-lg font-semibold leading-snug text-[#f7f8ec] drop-shadow sm:text-xl'>{slide.title}</p>
          {slide.link && <span className='mt-1.5 inline-flex rounded-full bg-[#f7f8ec]/95 px-3.5 py-1 text-[11px] font-bold text-[#2f4230] shadow'>Shop now</span>}
        </div>
      )}

      {/* Bottom gradient for dots visibility */}
      {slides.length > 1 && (
        <div className='absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-[#1e2d20]/45 to-transparent pointer-events-none' />
      )}

      {/* Navigation arrows */}
      {slides.length > 1 && (
        <>
          <button
            onClick={prev}
            className='absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 bg-white/90 hover:bg-white text-[#2f4230] rounded-full flex items-center justify-center shadow-lg transition-all opacity-0 group-hover:opacity-100 text-xl font-bold'
            aria-label='Previous'
          >‹</button>
          <button
            onClick={next}
            className='absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 bg-white/90 hover:bg-white text-[#2f4230] rounded-full flex items-center justify-center shadow-lg transition-all opacity-0 group-hover:opacity-100 text-xl font-bold'
            aria-label='Next'
          >›</button>

          {/* Dot indicators */}
          <div className='absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 z-10'>
            {slides.map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrent(i)}
                className={'rounded-full transition-all duration-300 ' + (i === current ? 'w-6 h-2 bg-[#f7f8ec] shadow' : 'w-2 h-2 bg-white/60 hover:bg-white/85')}
                aria-label={'Slide ' + (i + 1)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default SectionBanner
