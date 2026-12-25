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

  const heroShellClass = 'relative my-4 sm:my-6'
  const mediaFrameClass = 'group relative aspect-[16/10] w-full overflow-hidden rounded-3xl border border-[#789575]/25 bg-[#E5E8CE] shadow-xl shadow-[#789575]/15 sm:aspect-[16/7] lg:aspect-[21/9]'

  const heroCopy = (
    <div className='mx-auto max-w-2xl px-2 pb-2 pt-6 text-center sm:pt-8'>
      <p className='flex items-center justify-center gap-3 text-[11px] font-bold uppercase tracking-[0.3em] text-[#5f7f5e]'>
        <span aria-hidden='true' className='h-px w-8 bg-[#b7a06a]/80' />
        Akshara Collection
        <span aria-hidden='true' className='h-px w-8 bg-[#b7a06a]/80' />
      </p>
      <h1 className='mt-3 font-serif text-3xl font-semibold leading-tight tracking-tight text-[#1e2d20] sm:text-4xl lg:text-[2.75rem]'>
        Timeless sarees, <span className='font-medium italic text-[#5f7f5e]'>crafted with grace</span>
      </h1>
      <div className='mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-3'>
        <Link
          to='/categories'
          className='inline-flex min-h-[48px] items-center justify-center whitespace-nowrap rounded-full bg-[#2f4230] px-7 py-3 text-sm font-bold text-[#f7f8ec] shadow-lg shadow-[#789575]/25 transition hover:bg-[#1e2d20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575] focus-visible:ring-offset-2 focus-visible:ring-offset-[#f7f8ec]'
        >
          Explore Collection
        </Link>
        <a
          href='#shop-by-category'
          className='inline-flex min-h-[48px] items-center justify-center whitespace-nowrap px-2 py-3 text-sm font-bold text-[#2f4230] underline decoration-[#b7a06a] decoration-2 underline-offset-4 transition hover:text-[#5f7f5e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
        >
          Shop Categories
        </a>
      </div>
      <ul aria-label='Shopping benefits' className='mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] font-semibold tracking-wide text-[#43543f] sm:text-xs'>
        {['Quality checked', 'COD available', 'Pan-India delivery'].map((item, index) => (
          <li key={item} className='inline-flex items-center gap-2'>
            {index > 0 && <span aria-hidden='true' className='h-1 w-1 rounded-full bg-[#b7a06a]' />}
            {item}
          </li>
        ))}
      </ul>
    </div>
  )

  if (loading) {
    return (
      <div className={heroShellClass} role='region' aria-label='Akshara Collection featured sarees' aria-busy='true'>
        <span className='sr-only' role='status'>Loading banner</span>
        <div className={mediaFrameClass}>
          <div className='absolute inset-0 flex animate-pulse flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#E5E8CE] via-[#d3dab8] to-[#b7c69c]'>
            <span aria-hidden='true' className='h-px w-10 bg-[#b7a06a]' />
            <p className='font-serif text-xl italic text-[#4f6b4e]'>Akshara Collection</p>
            <span aria-hidden='true' className='h-px w-10 bg-[#b7a06a]' />
          </div>
        </div>
        {heroCopy}
      </div>
    )
  }

  const slide = slides[current]

  return (
    <div className={heroShellClass} role='region' aria-roledescription='carousel' aria-label='Akshara Collection featured sarees'>
      <div className={mediaFrameClass}>
        <div
          key={current}
          className='absolute inset-0 [&_img]:h-full [&_img]:w-full [&_img]:object-cover [&_img]:object-center [&_img]:!max-h-none [&_img]:!min-h-0 [&_video]:!h-full [&_video]:w-full [&_video]:object-cover [&_video]:object-center [&_video]:!aspect-auto [&_div]:h-full [&_div]:w-full'
          style={{ animation: 'heroFadeIn 0.4s ease' }}
        >
          {slide.link ? (
            <Link
              to={slide.link}
              className='block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#789575]'
              aria-label={slide.title || 'Open banner link'}
            >
              <BannerMedia slide={slide} variant='hero' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
            </Link>
          ) : (
            <BannerMedia slide={slide} variant='hero' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
          )}
        </div>

        <div aria-hidden='true' className='pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/25' />

        {slides.length > 1 && (
          <>
            <div className='absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-full bg-[#1e2d20]/35 px-2.5 py-2 backdrop-blur-sm sm:bottom-4 sm:left-4'>
              {slides.map((_, i) => (
                <button
                  key={i}
                  type='button'
                  onClick={() => setCurrent(i)}
                  className={'h-2 rounded-full transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ' + (i === current ? 'w-6 bg-[#f7f8ec] shadow' : 'w-2 bg-white/60 hover:bg-white/85')}
                  aria-label={'Go to banner ' + (i + 1)}
                  aria-current={i === current ? 'true' : undefined}
                />
              ))}
            </div>
            <div className='absolute bottom-3 right-3 z-10 flex gap-2 sm:bottom-4 sm:right-4'>
              <button
                type='button'
                onClick={prev}
                className='flex h-10 w-10 items-center justify-center rounded-full border border-white/60 bg-[#f7f8ec]/90 text-xl leading-none text-[#2f4230] shadow-md backdrop-blur transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
                aria-label='Previous banner'
              >‹</button>
              <button
                type='button'
                onClick={next}
                className='flex h-10 w-10 items-center justify-center rounded-full border border-white/60 bg-[#f7f8ec]/90 text-xl leading-none text-[#2f4230] shadow-md backdrop-blur transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
                aria-label='Next banner'
              >›</button>
            </div>
          </>
        )}
      </div>
      {heroCopy}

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
  const [categoryFetchLoading, setCategoryFetchLoading] = useState(true)
  useEffect(() => {
  const fetchCategory = async () => {
    try {
      const res = await Axios({ ...SummaryApi.getCategory })
      if (res.data.success) {
        dispatch(setAllCategory(res.data.data))
      }
    } catch (error) {
      console.log(error)
    } finally {
      setCategoryFetchLoading(false)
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

      <div className='container mx-auto px-4'>
        <BannerCarousel />
      </div>

      <div id='shop-by-category' className='container mx-auto scroll-mt-28 px-4 mt-8 mb-1 text-center'>
        <p className='text-[11px] font-semibold tracking-[0.28em] uppercase text-amber-700'>Curated for every occasion</p>
        <h2 className='font-serif font-semibold text-stone-900 text-2xl sm:text-3xl mt-1'>Shop by Category</h2>
        <div className='mx-auto mt-3 h-px w-24 bg-gradient-to-r from-transparent via-amber-400 to-transparent'></div>
      </div>

      {/* Luxury rail design lives only in the category section, with every category */}
      <SareeRailHero
        categories={categoryData}
        loading={loadingCategory || categoryFetchLoading}
        onSelectCategory={handleRedirectProductListpage}
      />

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
