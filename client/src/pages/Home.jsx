import React, { useEffect, useState, useCallback } from 'react'
import { useSelector } from 'react-redux'
import { useDispatch } from 'react-redux'
import { setAllCategory } from '../store/productSlice'
import { valideURLConvert } from '../utils/valideURLConvert'
import { Link, useNavigate } from 'react-router-dom'
import CategoryWiseProductDisplay from '../components/CategoryWiseProductDisplay'
import FlashSaleCountdown from '../components/FlashSaleCountdown'
import SectionBanner from '../components/SectionBanner'
import BannerMedia from '../components/BannerMedia'
import SareeRailHero from '../components/SareeRailHero'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import bannerFallback from '../assets/banner.jpg'
import bannerMobileFallback from '../assets/banner-mobile.jpg'

const BannerCarousel = () => {
  const [slides, setSlides] = useState([])
  const [current, setCurrent] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchBanners = async () => {
      try {
        const res = await Axios({ ...SummaryApi.getBanners, params: { placement: 'hero' } })
        if (res.data.success && res.data.data.length > 0) {
          const allSlides = []
          for (const banner of res.data.data) {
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
          if (allSlides.length > 0) {
            setSlides(allSlides)
          } else {
            setSlides([{ image: bannerFallback, imageMobile: bannerMobileFallback, title: '', link: '' }])
          }
        } else {
          setSlides([{ image: bannerFallback, imageMobile: bannerMobileFallback, title: '', link: '' }])
        }
      } catch {
        setSlides([{ image: bannerFallback, imageMobile: bannerMobileFallback, title: '', link: '' }])
      } finally {
        setLoading(false)
      }
    }
    fetchBanners()
  }, [])

  const next = useCallback(() => setCurrent(c => (c + 1) % slides.length), [slides.length])
  const prev = useCallback(() => setCurrent(c => (c - 1 + slides.length) % slides.length), [slides.length])

  const currentSlide = slides[current]
  const currentIsVideo = currentSlide?.mediaType ? currentSlide.mediaType === 'video' : Boolean(currentSlide?.video)

  useEffect(() => {
    if (slides.length <= 1 || currentIsVideo) return
    const timer = setInterval(next, 4000)
    return () => clearInterval(timer)
  }, [slides.length, next, current, currentIsVideo])

  if (loading) {
    return (
      <div className='relative w-full rounded-[2rem] overflow-hidden my-4 border border-amber-100 shadow-xl shadow-rose-100 bg-gradient-to-br from-stone-950 via-rose-950 to-amber-900 text-white' style={{ minHeight: '340px' }}>
        <div className='absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(47,66,48,.28),transparent_24rem)]' />
        <div className='relative p-7 sm:p-12 max-w-xl'>
          <p className='text-[11px] font-semibold tracking-[0.28em] uppercase text-amber-100'>Akshara Collection</p>
          <h1 className='font-serif text-4xl sm:text-5xl font-semibold leading-tight mt-3'>Timeless sarees,<br />crafted with grace</h1>
          <p className='text-white/80 mt-4'>Premium festive and occasion edits with pan-India delivery and Cash on Delivery.</p>
        </div>
      </div>
    )
  }

  const slide = slides[current]

  return (
    <div className='relative w-full overflow-hidden rounded-[2rem] my-4 shadow-2xl shadow-rose-100 border border-amber-100 group bg-[#f7f8ec]' style={{ minHeight: '150px' }}>
      <div key={current} style={{ animation: 'heroFadeIn 0.4s ease' }}>
        {slide.link ? (
          <Link to={slide.link} className='block w-full' aria-label={slide.title || 'Open banner link'}>
            <BannerMedia slide={slide} variant='hero' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
          </Link>
        ) : (
          <BannerMedia slide={slide} variant='hero' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
        )}
      </div>

      <div className='absolute inset-0 bg-gradient-to-t from-stone-950/70 via-stone-950/15 to-transparent pointer-events-none' />
      <div className='absolute left-5 right-5 bottom-8 sm:left-10 sm:bottom-12 max-w-xl text-white pointer-events-none'>
        <p className='text-[11px] sm:text-xs font-semibold tracking-[0.28em] uppercase text-amber-100'>Akshara Collection</p>
        <h1 className='font-serif text-3xl sm:text-5xl font-semibold leading-tight mt-2'>Timeless sarees,<br />crafted with grace</h1>
        <p className='text-sm sm:text-base text-white/85 leading-relaxed mt-3 max-w-md'>Premium festive and occasion edits with pan-India delivery and Cash on Delivery.</p>
        <Link to='/categories' className='inline-flex mt-5 rounded-full bg-white text-stone-950 text-xs sm:text-sm font-bold tracking-wide px-5 py-2.5 shadow-lg pointer-events-auto hover:bg-amber-50 transition'>Explore the Collection</Link>
      </div>

      {slides.length > 1 && (
        <div className='absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-black/25 to-transparent pointer-events-none' />
      )}

      {slides.length > 1 && (
        <>
          <button
            onClick={prev}
            className='absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 bg-white/85 hover:bg-white text-gray-700 rounded-full flex items-center justify-center shadow-md transition-all duration-200 opacity-0 group-hover:opacity-100 focus:opacity-100 text-xl font-bold'
            aria-label='Previous'
          >‹</button>
          <button
            onClick={next}
            className='absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 bg-white/85 hover:bg-white text-gray-700 rounded-full flex items-center justify-center shadow-md transition-all duration-200 opacity-0 group-hover:opacity-100 focus:opacity-100 text-xl font-bold'
            aria-label='Next'
          >›</button>
        </>
      )}

      {slides.length > 1 && (
        <div className='absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5'>
          {slides.map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrent(i)}
              className={'rounded-full transition-all duration-300 ' + (i === current ? 'w-6 h-2 bg-white shadow' : 'w-2 h-2 bg-white/55 hover:bg-white/80')}
              aria-label={'Slide ' + (i + 1)}
            />
          ))}
        </div>
      )}

      <style>{'@keyframes heroFadeIn { from { opacity: 0.75; transform: scale(1.015); } to { opacity: 1; transform: scale(1); } }'}</style>
    </div>
  )
}
const Home = () => {
  const loadingCategory = useSelector(state => state.product.loadingCategory)
  const categoryData = useSelector(state => state.product.allCategory)
  const subCategoryData = useSelector(state => state.product.allSubCategory)
  const navigate = useNavigate()
  const dispatch = useDispatch()
  useEffect(() => {
  const fetchCategory = async () => {
    try {
      const res = await Axios({ ...SummaryApi.getCategory })
      if (res.data.success) {
        dispatch(setAllCategory(res.data.data))
      }
    } catch (error) {
      console.log(error)
    }
  }

  fetchCategory()
}, [])

  // Only show categories that have showOnHome !== false (default true for existing ones)
  const visibleCategories = categoryData.filter(c => c.showOnHome !== false)

  const handleRedirectProductListpage = (id, cat) => {
    const subcategory = subCategoryData.find(sub => sub.category.some(c => c._id == id))
    if (!subcategory) { navigate(`/search?q=${encodeURIComponent(cat)}`); return }
    const url = `/${valideURLConvert(cat)}-${id}/${valideURLConvert(subcategory.name)}-${subcategory._id}`
    navigate(url)
  }

  return (
    <section className='bg-gradient-to-b from-[#f7f8ec] via-white to-rose-50/40 pb-10'>
      {/* Flash Sale Countdown Strip — appears above banner when active */}
      <FlashSaleCountdown />

      <SareeRailHero />

      <div className='container mx-auto'>
        <BannerCarousel />
      </div>

      <div className='container mx-auto px-4'>
        <div className='grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 rounded-3xl bg-[#f7f8ec] border border-amber-100 px-3 py-4 sm:px-6 shadow-sm text-center'>
          <div><p className='font-serif text-sm sm:text-lg font-semibold text-stone-900'>Quality Checked</p><p className='text-[11px] sm:text-xs text-stone-500 mt-0.5'>Before dispatch</p></div>
          <div><p className='font-serif text-sm sm:text-lg font-semibold text-stone-900'>Cash on Delivery</p><p className='text-[11px] sm:text-xs text-stone-500 mt-0.5'>Pay at your door</p></div>
          <div><p className='font-serif text-sm sm:text-lg font-semibold text-stone-900'>Pan-India Delivery</p><p className='text-[11px] sm:text-xs text-stone-500 mt-0.5'>Carefully packed</p></div><div><p className='font-serif text-sm sm:text-lg font-semibold text-stone-900'>Personal Help</p><p className='text-[11px] sm:text-xs text-stone-500 mt-0.5'>Guidance on WhatsApp</p></div>
        </div>
      </div>

      <div className='container mx-auto px-4 mt-8 mb-1 text-center'>
        <p className='text-[11px] font-semibold tracking-[0.28em] uppercase text-amber-700'>Curated for every occasion</p>
        <h2 className='font-serif font-semibold text-stone-900 text-2xl sm:text-3xl mt-1'>Shop by Category</h2>
        <div className='mx-auto mt-3 h-px w-24 bg-gradient-to-r from-transparent via-amber-400 to-transparent'></div>
      </div>

      <div className='container mx-auto px-4 mt-5 mb-6 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4'>
        {loadingCategory ? (
          new Array(6).fill(null).map((_, index) => (
            <div key={index + 'loadingcategory'} className='bg-white rounded-2xl p-3 grid gap-2 shadow animate-pulse'>
              <div className='bg-rose-100 aspect-square rounded-xl'></div>
              <div className='bg-rose-100 h-4 rounded w-3/4 mx-auto'></div>
            </div>
          ))
        ) : (
<>
            {visibleCategories.slice(0, 5).map((cat) => (
              <button type='button'
                key={cat._id + 'displayCategory'}
                className='cursor-pointer flex flex-col items-center gap-2 group text-left'
                onClick={() => handleRedirectProductListpage(cat._id, cat.name)}
              >
                <div className='w-full aspect-[3/4] bg-[#f7f8ec] rounded-[1.5rem] overflow-hidden flex items-center justify-center border border-amber-100 shadow-sm group-hover:shadow-xl group-hover:shadow-rose-100 group-hover:-translate-y-1 transition-all duration-300'>
                  <img
                    src={cat.image}
                    className='w-full h-full object-cover'
                    alt={cat.name}
                  />
                </div>
                <p className='text-center text-xs sm:text-sm font-medium text-stone-800 leading-tight line-clamp-2 w-full'>
                  {cat.name}
                </p>
              </button>
            ))}
            <Link
              to='/categories'
              className='cursor-pointer flex flex-col items-center gap-2 group'
            >
              {/* 2×2 collage tile */}
              <div className='w-full aspect-[3/4] rounded-[1.5rem] overflow-hidden relative border border-amber-100 shadow-sm group-hover:-translate-y-1 group-hover:shadow-xl group-hover:shadow-rose-100 transition-all duration-300'>
                {/* 4 mini category images */}
                <div className='w-full h-full grid grid-cols-2 grid-rows-2'>
                  {visibleCategories.slice(0, 4).map((cat, i) => (
                    <div key={i} className='overflow-hidden'>
                      <img src={cat.image} alt={cat.name} className='w-full h-full object-cover' />
                    </div>
                  ))}
                </div>
                {/* Gradient overlay */}
                <div className='absolute inset-0' style={{ background: 'linear-gradient(160deg, rgba(47,66,48,0.78) 0%, rgba(79,107,78,0.72) 100%)' }} />
                {/* Centered text */}
                <div className='absolute inset-0 flex flex-col items-center justify-center gap-1'>
                  <div className='w-8 h-8 rounded-full bg-white/25 flex items-center justify-center mb-0.5'>
                    <svg xmlns='http://www.w3.org/2000/svg' width='15' height='15' fill='none' viewBox='0 0 24 24' stroke='white' strokeWidth={2.5}>
                      <path strokeLinecap='round' strokeLinejoin='round' d='M4 6h16M4 12h16M4 18h16' />
                    </svg>
                  </div>
                  <span className='text-white font-bold text-[11px] sm:text-xs leading-tight text-center px-1'>View All</span>
                  <span className='text-white/80 text-[9px] sm:text-[10px] leading-tight text-center px-1'>Categories</span>
                </div>
              </div>
              <p className='text-center text-xs sm:text-sm font-bold leading-tight w-full' style={{ color: '#4f6b4e' }}>
                View All
              </p>
            </Link>
          </>
        )}
      </div>

      <section className='container mx-auto px-4 mt-10 mb-4'>
        <div className='overflow-hidden rounded-[2rem] bg-stone-950 text-white shadow-2xl shadow-rose-100'>
          <div className='grid lg:grid-cols-[1.05fr_.95fr]'>
            <div className='p-7 sm:p-10 lg:p-12'>
              <p className='ak-eyebrow text-amber-200'>Easy, honest ordering</p>
              <h2 className='font-serif text-3xl sm:text-4xl font-semibold leading-tight mt-3'>Choose the saree.<br />Choose how to pay.</h2>
              <p className='text-stone-300 leading-relaxed mt-4 max-w-xl'>Pay fully online, or pay the full amount in cash when your saree arrives.</p>
              <div className='flex flex-wrap gap-3 mt-7'>
                <Link to='/categories' className='rounded-full bg-white text-stone-950 font-bold text-sm px-6 py-3 hover:bg-amber-50 transition'>Shop the Collection</Link>
                <Link to='/page/shipping-policy' className='rounded-full border border-white/25 text-white font-semibold text-sm px-6 py-3 hover:bg-white/10 transition'>Delivery & COD</Link>
              </div>
            </div>
            <div className='grid sm:grid-cols-3 lg:grid-cols-1 gap-px bg-white/10'>
              {[['01','Pick your drape','Explore festive, occasion and everyday edits.'],['02','Confirm payment','Online payment or full Cash on Delivery.'],['03','We quality-check','Your piece is checked and carefully packed before dispatch.']].map(([num,title,copy]) => (
                <div key={num} className='bg-stone-950/95 p-6 lg:p-7'>
                  <p className='text-amber-300 font-serif text-xl'>{num}</p>
                  <h3 className='font-serif text-xl font-semibold mt-2'>{title}</h3>
                  <p className='text-sm text-stone-400 leading-relaxed mt-1'>{copy}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {visibleCategories.map((c, index) => (
        <React.Fragment key={c._id + 'CategorywiseProduct'}>
          <CategoryWiseProductDisplay id={c._id} name={c.name} />
          {/* Insert a section banner after every 2nd category */}
          {(index + 1) % 2 === 0 && index < visibleCategories.length - 1 && (
            <div className='container mx-auto px-4'>
              <SectionBanner placement={`section-${Math.min(Math.floor((index + 1) / 2), 3)}`} />
            </div>
          )}
        </React.Fragment>
      ))}

      <section className='container mx-auto px-4 mt-12'>
        <div className='grid lg:grid-cols-[.85fr_1.15fr] gap-6 items-stretch'>
          <div className='rounded-[2rem] bg-gradient-to-br from-rose-950 to-stone-950 text-white p-7 sm:p-10'>
            <p className='ak-eyebrow text-amber-200'>The Akshara assurance</p>
            <h2 className='font-serif text-3xl sm:text-4xl font-semibold leading-tight mt-3'>A saree should feel special before it reaches you.</h2>
            <p className='text-stone-300 leading-relaxed mt-4'>We focus on graceful festive and occasion edits, clear prices, personal help on WhatsApp and careful packing for pan-India delivery.</p>
            <Link to='/page/about-us' className='inline-flex mt-7 rounded-full bg-white text-stone-950 font-bold text-sm px-6 py-3'>Know Akshara Collection</Link>
          </div>
          <div className='ak-card p-6 sm:p-8'>
            <p className='ak-eyebrow'>Before you order</p>
            <h2 className='font-serif text-3xl font-semibold text-stone-950 mt-2'>Quick answers</h2>
            <div className='divide-y divide-amber-100 mt-5'>
              {[['Is Cash on Delivery available?','Yes. You can choose full Cash on Delivery at checkout.'],['How do I order?','Choose your saree, add it to your bag, then complete checkout with online payment or Cash on Delivery.'],['Can I ask about fabric or blouse piece?','Yes. Use the WhatsApp button on the product page for close-ups and personal help before ordering.'],['Do you deliver across India?','Yes, Akshara Collection delivers pan-India. Delivery timing and charges are confirmed at checkout.']].map(([q,a]) => (
                <details key={q} className='group py-4'>
                  <summary className='cursor-pointer list-none flex items-center justify-between gap-4 font-semibold text-stone-900'>{q}<span className='text-rose-800 text-xl group-open:rotate-45 transition'>+</span></summary>
                  <p className='text-sm text-stone-600 leading-relaxed mt-2 pr-8'>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

    </section>
  )
}

export default Home
