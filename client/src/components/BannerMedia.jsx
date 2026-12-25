import React, { useState } from 'react'

const BannerMedia = ({ slide, variant = 'hero', loop = false, onEnded }) => {
  const [videoFailed, setVideoFailed] = useState(false)
  const isVideo = slide?.mediaType ? slide.mediaType === 'video' : Boolean(slide?.video)
  const poster = slide?.poster || slide?.imageMobile || slide?.image || ''
  const fallbackImage = slide?.poster || slide?.image || slide?.imageMobile || ''

  const imageClassName = variant === 'hero'
    ? 'w-full object-cover'
    : 'w-full object-cover'
  const imageStyle = variant === 'hero'
    ? undefined
    : { maxHeight: '320px', minHeight: '180px' }
  const mobileImageStyle = variant === 'hero'
    ? undefined
    : { maxHeight: '220px', minHeight: '140px' }
  const videoClassName = variant === 'hero'
    ? 'w-full object-cover aspect-[4/3] sm:aspect-[16/8] lg:aspect-auto lg:h-[520px] lg:min-h-[320px] bg-[#E5E8CE]'
    : 'w-full object-cover h-[190px] sm:h-[240px] md:h-[320px] bg-[#E5E8CE]'

  if (isVideo && slide?.video && !videoFailed) {
    const mobileBreakpoint = variant === 'hero' ? 1023 : 767
    const handleVideoError = () => {
      setVideoFailed(true)
      if (onEnded) onEnded()
    }
    return (
      <video
        key={`${slide.video}-${slide.videoMobile || ''}`}
        className={videoClassName}
        autoPlay
        muted
        loop={loop}
        playsInline
        preload='auto'
        poster={poster || undefined}
        onEnded={onEnded}
        onError={handleVideoError}
        aria-label={slide.title || 'Akshara Collection banner video'}
      >
        {slide.videoMobile && (
          <source src={slide.videoMobile} media={`(max-width: ${mobileBreakpoint}px)`} />
        )}
        <source src={slide.video} onError={handleVideoError} />
      </video>
    )
  }

  if (fallbackImage) {
    return (
      <>
        <img
          src={slide.image || fallbackImage}
          className={`${imageClassName} ${variant === 'hero' ? 'hidden lg:block' : 'hidden md:block'}`}
          style={variant === 'hero' ? { maxHeight: '520px', minHeight: '320px' } : imageStyle}
          alt={slide.title || 'banner'}
          loading='lazy'
        />
        <img
          src={slide.imageMobile || fallbackImage}
          className={`${imageClassName} ${variant === 'hero' ? 'lg:hidden' : 'md:hidden'}`}
          style={mobileImageStyle}
          alt={slide.title || 'banner'}
          loading='lazy'
        />
      </>
    )
  }

  return <div className={`${videoClassName} flex items-center justify-center text-[#4f6b4e] font-serif`} aria-label={slide?.title || 'Akshara Collection banner'}>Akshara Collection</div>
}

export default BannerMedia
