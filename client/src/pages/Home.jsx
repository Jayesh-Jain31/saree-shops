import React, { useEffect, useState, useCallback } from 'react'
import { useSelector } from 'react-redux'
import { useDispatch } from 'react-redux'
import { setAllCategory } from '../store/productSlice'
import { Link, useNavigate } from 'react-router-dom'
import CategoryWiseProductDisplay from '../components/CategoryWiseProductDisplay'
import CardProduct from '../components/CardProduct'
import FlashSaleCountdown from '../components/FlashSaleCountdown'
import SectionBanner from '../components/SectionBanner'
import BannerMedia from '../components/BannerMedia'
import SareeRailHero from '../components/SareeRailHero'
import InstagramFeed from '../components/InstagramFeed'
import { FestiveEditBanner, CustomerReviews } from '../components/FestiveEditReviews'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import bannerFallback from '../assets/banner.jpg'
import bannerMobileFallback from '../assets/banner-mobile.jpg'
import sageEditBanner from '../assets/sage-edit-banner.webp'

// First hero slide: Sage Edit banner. The artwork already carries
// "THE SAGE EDIT / Draped in Calm Elegance", a Shop Now button and
// the WELCOME10 — 10% OFF offer, so title stays empty to avoid a
// duplicate text overlay. Tapping anywhere opens the collection.
const SAGE_EDIT_SLIDE = {
  mediaType: 'image',
  image: sageEditBanner,
  imageMobile: sageEditBanner,
  video: '',
  videoMobile: '',
  poster: '',
  title: '',
  link: '/categories',
  ariaLabel: 'The Sage Edit — Draped in Calm Elegance. Use code WELCOME10 for 10% off. Shop now',
}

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
            setSlides([SAGE_EDIT_SLIDE, ...allSlides])
          } else {
            setSlides([SAGE_EDIT_SLIDE, { image: bannerFallback, imageMobile: bannerMobileFallback, title: '', link: '' }])
          }
        } else {
          setSlides([SAGE_EDIT_SLIDE, { image: bannerFallback, imageMobile: bannerMobileFallback, title: '', link: '' }])
        }
      } catch {
        setSlides([SAGE_EDIT_SLIDE, { image: bannerFallback, imageMobile: bannerMobileFallback, title: '', link: '' }])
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
  const mediaFrameClass = 'group relative aspect-[16/10] w-full overflow-hidden rounded-[1.75rem] border border-[#789575]/20 bg-[#E5E8CE] shadow-[0_14px_36px_rgba(47,66,48,0.13)] sm:aspect-[16/7] lg:aspect-[21/9]'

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
          className='inline-flex min-h-[48px] max-w-full items-center justify-center text-center leading-tight rounded-full bg-[#2f4230] px-6 sm:px-7 py-3 text-sm font-bold text-[#f7f8ec] shadow-lg shadow-[#789575]/25 transition hover:bg-[#1e2d20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575] focus-visible:ring-offset-2 focus-visible:ring-offset-[#f7f8ec]'
        >
          Explore Collection
        </Link>
        <a
          href='#shop-by-category'
          className='inline-flex min-h-[48px] max-w-full items-center justify-center text-center leading-tight px-2 py-3 text-sm font-bold text-[#2f4230] underline decoration-[#b7a06a] decoration-2 underline-offset-4 transition hover:text-[#5f7f5e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
        >
          Shop Categories
        </a>
      </div>
      <ul aria-label='Shopping benefits' className='mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] font-semibold tracking-wide text-[#43543f] sm:text-xs'>
        {['Quality checked', 'Secure checkout', 'Pan-India delivery'].map((item, index) => (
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
              aria-label={slide.ariaLabel || slide.title || 'Open banner link'}
            >
              <BannerMedia slide={slide} variant='hero' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
            </Link>
          ) : (
            <BannerMedia slide={slide} variant='hero' loop={slides.length === 1} onEnded={slides.length > 1 ? next : undefined} />
          )}
        </div>

        <div aria-hidden='true' className='pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/25' />
        <div aria-hidden='true' className='pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#1e2d20]/45 via-[#1e2d20]/10 to-transparent' />
        {slide.title && (
          <div className='pointer-events-none absolute bottom-10 left-4 right-4 z-[5] sm:bottom-12 sm:left-6'>
            <p className='font-serif text-xl font-semibold leading-snug text-[#f7f8ec] drop-shadow sm:text-2xl'>{slide.title}</p>
            {slide.link && <span className='mt-2 inline-flex rounded-full bg-[#f7f8ec]/95 px-4 py-1.5 text-xs font-bold text-[#2f4230] shadow'>Shop now</span>}
          </div>
        )}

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

const buildHomepageFallback = (products = []) => {
  const sorted = [...products].sort((a, b) =>
    new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
  )
  const sections = new Map()
  for (const product of sorted) {
    for (const category of product.category || []) {
      const categoryId = String(category?._id || category || '')
      if (!categoryId) continue
      if (!sections.has(categoryId)) {
        sections.set(categoryId, {
          category: typeof category === 'object' ? category : { _id: categoryId, name: 'Sarees' },
          total: 0,
          newestAt: product.createdAt,
          products: [],
        })
      }
      const section = sections.get(categoryId)
      section.total += 1
      if (section.products.length < 10) section.products.push(product)
    }
  }
  return {
    newArrivals: sorted.slice(0, 8),
    categorySections: [...sections.values()].sort((a, b) =>
      new Date(b.newestAt || 0) - new Date(a.newestAt || 0) ||
      String(a.category?.name || '').localeCompare(String(b.category?.name || ''))
    ),
  }
}

const Home = () => {
  const loadingCategory = useSelector(state => state.product.loadingCategory)
  const categoryData = useSelector(state => state.product.allCategory)
  const navigate = useNavigate()
  const dispatch = useDispatch()
  const [categoryFetchLoading, setCategoryFetchLoading] = useState(true)
  const [homepageProducts, setHomepageProducts] = useState({ newArrivals: [], categorySections: [] })
  const [productsLoading, setProductsLoading] = useState(true)
  const [productsError, setProductsError] = useState(false)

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
  }, [dispatch])

  // One request for New Arrivals + every non-empty category section.
  // Deliberately no showOnHome filter: a published saree's category must
  // never disappear from the homepage because of a stale admin toggle.
  useEffect(() => {
    let cancelled = false
    const fetchHomepageProducts = async () => {
      try {
        setProductsLoading(true)
        setProductsError(false)
        const res = await Axios({ ...SummaryApi.getHomepageProducts })
        if (!res.data.success) throw new Error('Homepage products unavailable')
        if (!cancelled) {
          setHomepageProducts({
            newArrivals: res.data.data?.newArrivals || [],
            categorySections: res.data.data?.categorySections || [],
          })
        }
      } catch {
        // Keeps the homepage working while frontend/backend deploy separately.
        try {
          const fallback = await Axios({
            ...SummaryApi.getProduct,
            params: { page: 1, limit: 100 },
          })
          if (!fallback.data.success) throw new Error('Products unavailable')
          if (!cancelled) setHomepageProducts(buildHomepageFallback(fallback.data.data || []))
        } catch {
          if (!cancelled) setProductsError(true)
        }
      } finally {
        if (!cancelled) setProductsLoading(false)
      }
    }
    fetchHomepageProducts()
    return () => { cancelled = true }
  }, [])

  const partyWearCategory = (categoryData || []).find(c => /party/i.test(c?.name || ''))
  const partyWearSection = homepageProducts.categorySections.find(
    section => /party/i.test(section.category?.name || '')
  )
  const festiveImage =
    partyWearSection?.products?.find(product => product?.image?.[0])?.image?.[0] ||
    homepageProducts.newArrivals.find(product => product?.image?.[0])?.image?.[0] ||
    ''

  // Cotton sits right under the hero banner, before every other
  // category section. Products/image come only from real catalogue data.
  const cottonCategory = (categoryData || []).find(c => /cotton/i.test(c?.name || ''))
  const cottonSection = homepageProducts.categorySections.find(
    section => /cotton/i.test(section.category?.name || '')
  )
  const cottonProducts = (() => {
    const fromSection = cottonSection?.products || []
    if (fromSection.length > 0) return fromSection
    const seen = new Set()
    return [
      ...homepageProducts.newArrivals,
      ...homepageProducts.categorySections.flatMap(section => section.products || []),
    ].filter(product => {
      const id = String(product?._id || '')
      if (!id || seen.has(id) || !/cotton/i.test(product?.name || '')) return false
      seen.add(id)
      return true
    })
  })()
  const cottonImage =
    cottonProducts.find(product => product?.image?.[0])?.image?.[0] ||
    cottonCategory?.image ||
    cottonSection?.category?.image ||
    ''
  const cottonCategoryId = cottonCategory?._id || cottonSection?.category?._id
  const cottonUrl = cottonCategoryId
    ? `/categories?category=${encodeURIComponent(cottonCategoryId)}`
    : '/categories'
  const otherCategorySections = homepageProducts.categorySections.filter(
    section => !/cotton/i.test(section.category?.name || '')
  )

  const handleRedirectProductListpage = (id) => {
    navigate(id ? `/categories?category=${encodeURIComponent(id)}` : '/categories')
  }

  return (
    <section className='bg-gradient-to-b from-[#f7f8ec] via-white to-[#E5E8CE]/50 pb-10'>
      {/* Flash Sale Countdown Strip — appears above banner when active */}
      <FlashSaleCountdown />

      <div className='container mx-auto px-4'>
        <BannerCarousel />
      </div>

      {/* Cotton saree section — right under the hero banner */}
      {(productsLoading || cottonProducts.length > 0 || cottonCategory) && !productsError && (
        <section aria-label='Cotton saree' className='container mx-auto px-4 mt-2'>
          <Link
            to={cottonUrl}
            className='group relative block overflow-hidden rounded-[1.75rem] border border-[#789575]/25 bg-gradient-to-br from-[#E5E8CE] via-[#eef0da] to-[#d3dab8] shadow-[0_14px_36px_rgba(47,66,48,0.13)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
          >
            <div className='relative aspect-[16/10] w-full sm:aspect-[16/7] lg:aspect-[21/9]'>
              {cottonImage ? (
                <img
                  src={cottonImage}
                  alt={cottonProducts[0]?.name || 'Cotton saree'}
                  loading='lazy'
                  className='absolute inset-0 h-full w-full object-cover object-top transition duration-500 group-hover:scale-[1.02]'
                />
              ) : (
                <div aria-hidden='true' className='absolute inset-0 animate-pulse bg-gradient-to-br from-[#E5E8CE] via-[#d3dab8] to-[#b7c69c]' />
              )}
              <div aria-hidden='true' className='absolute inset-0 bg-gradient-to-t from-[#1e2d20]/70 via-[#1e2d20]/20 to-transparent sm:bg-gradient-to-r sm:from-[#1e2d20]/65 sm:via-[#1e2d20]/25 sm:to-transparent' />
              <div className='absolute inset-x-0 bottom-0 p-5 sm:inset-y-0 sm:right-auto sm:flex sm:max-w-md sm:flex-col sm:justify-center sm:p-8 lg:p-10'>
                <p className='text-[10px] font-bold uppercase tracking-[0.3em] text-[#E5E8CE] sm:text-[11px]'>
                  The Cotton Edit
                </p>
                <h2 className='mt-2 font-serif text-3xl font-semibold leading-tight text-[#f7f8ec] drop-shadow sm:text-4xl lg:text-[2.75rem]'>
                  Cotton Saree
                </h2>
                <p className='mt-2 max-w-sm text-sm leading-relaxed text-[#eef0da] sm:text-base'>
                  Explore cotton sarees from Akshara Collection, with clear prices on every piece.
                </p>
                <span className='mt-4 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#f7f8ec] px-6 py-3 text-sm font-bold text-[#2f4230] shadow-lg transition group-hover:bg-white'>
                  Shop Cotton Sarees <span aria-hidden='true'>→</span>
                </span>
              </div>
            </div>
          </Link>

          {productsLoading ? (
            <div className='mt-5 grid grid-cols-2 gap-3.5 pb-2 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4' aria-busy='true'>
              {new Array(4).fill(null).map((_, index) => (
                <div key={index} className='h-72 animate-pulse rounded-[1.75rem] bg-[#E5E8CE]/70' />
              ))}
            </div>
          ) : cottonProducts.length > 0 && (
            <div className='mt-5 grid grid-cols-2 gap-3.5 pb-2 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4'>
              {cottonProducts.slice(0, 8).map(product => (
                <CardProduct data={product} key={product._id + 'CottonUnderBanner'} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Trust strip under the banner, like the chosen mobile layout */}
      <div className='container mx-auto px-4'>
        <ul aria-label='Shopping benefits' className='grid grid-cols-3 gap-2 rounded-[1.75rem] border border-[#789575]/20 bg-[#E5E8CE]/60 px-3 py-3.5 shadow-[0_6px_20px_rgba(47,66,48,0.06)] text-center sm:gap-4 sm:px-6'>
          {[
            ['Pan-India Delivery', 'COD available'],
            ['Premium Quality', 'Quality checked'],
            ['Easy 7-Day Returns', 'Simple process'],
          ].map(([title, sub]) => (
            <li key={title} className='min-w-0'>
              <p className='text-[12px] font-bold leading-tight text-[#2f4230] sm:text-sm'>{title}</p>
              <p className='mt-0.5 text-[11px] leading-tight text-[#5f7f5e] sm:text-xs'>{sub}</p>
            </li>
          ))}
        </ul>
      </div>

      <div id='shop-by-category' className='container mx-auto scroll-mt-28 px-4 mt-8 mb-1 text-center'>
        <p className='text-[11px] font-semibold tracking-[0.28em] uppercase text-[#5f7f5e]'>Curated for every occasion</p>
        <h2 className='font-serif font-semibold text-[#1e2d20] text-2xl sm:text-3xl mt-1.5'>Shop by Category</h2>
        <div className='mx-auto mt-3 h-px w-24 bg-gradient-to-r from-transparent via-[#789575] to-transparent'></div>
      </div>

      {/* Luxury rail design lives only in the category section, with every category */}
      <SareeRailHero
        categories={categoryData}
        loading={loadingCategory || categoryFetchLoading}
        onSelectCategory={handleRedirectProductListpage}
      />

      {productsLoading ? (
        <div className='container mx-auto px-4 pt-10' aria-busy='true'>
          <p className='text-[10px] font-semibold tracking-[0.24em] uppercase text-[#5f7f5e]'>Just added</p>
          <h3 className='font-serif font-semibold text-2xl md:text-3xl text-[#1e2d20] mt-1.5'>New Arrivals</h3>
          <div className='mt-4 flex gap-4 overflow-hidden'>
            {new Array(4).fill(null).map((_, index) => (
              <div key={index} className='h-72 w-44 shrink-0 animate-pulse rounded-[1.75rem] bg-[#E5E8CE]/70 sm:w-52' />
            ))}
          </div>
        </div>
      ) : productsError ? (
        <div className='container mx-auto px-4 pt-10 text-center'>
          <p className='font-serif text-2xl font-semibold text-[#1e2d20]'>Sarees are taking a moment to load</p>
          <Link to='/categories' className='mt-3 inline-flex rounded-full bg-[#2f4230] px-6 py-3 text-sm font-bold text-[#f7f8ec]'>
            Explore all categories
          </Link>
        </div>
      ) : (
        <>
          <CategoryWiseProductDisplay
            name='New Arrivals'
            eyebrow='Just added'
            products={homepageProducts.newArrivals}
            viewAllUrl='/categories'
            viewAllLabel='View all sarees'
            layout='grid'
          />

          {otherCategorySections.map((section, index) => {
            const category = section.category || {}
            return (
              <React.Fragment key={category._id + 'CategorywiseProduct'}>
                <CategoryWiseProductDisplay
                  id={category._id}
                  name={category.name}
                  products={section.products}
                  viewAllUrl={`/categories?category=${encodeURIComponent(category._id)}`}
                  viewAllLabel='View all'
                />
                {(index + 1) % 2 === 0 && index < otherCategorySections.length - 1 && (
                  <div className='container mx-auto px-4'>
                    {/* First mid-page banner (circled above Bandhani in
                        Akshara's screenshot) is the Cotton Edit banner with
                        a real Cotton image; later slots keep admin banners. */}
                    {index === 1 && cottonImage ? (
                      <SectionBanner
                        placement='section-1'
                        overrideImage={cottonImage}
                        overrideTitle='Cotton Saree'
                        overrideEyebrow='The Cotton Edit'
                        overrideLink={cottonUrl}
                        overrideAlt={cottonProducts[0]?.name || 'Cotton saree'}
                      />
                    ) : (
                      <SectionBanner placement={`section-${Math.min(Math.floor((index + 1) / 2), 3)}`} />
                    )}
                  </div>
                )}
              </React.Fragment>
            )
          })}
        </>
      )}

      <FestiveEditBanner image={festiveImage} categoryId={partyWearCategory?._id} />

      <CustomerReviews />

      <InstagramFeed />

      <section className='container mx-auto px-4 mt-12'>
        <div className='grid lg:grid-cols-[.85fr_1.15fr] gap-6 items-stretch'>
          <div className='rounded-[2rem] bg-gradient-to-br from-[#2f4230] to-[#1e2d20] text-[#f7f8ec] p-7 sm:p-10'>
            <p className='ak-eyebrow text-[#c9d6b8]'>The Akshara assurance</p>
            <h2 className='font-serif text-3xl sm:text-4xl font-semibold leading-tight mt-3'>A saree should feel special before it reaches you.</h2>
            <p className='text-[#d8dfc8] leading-relaxed mt-4'>We focus on graceful festive and occasion edits, clear prices, personal help on WhatsApp and careful packing for pan-India delivery.</p>
            <Link to='/page/about-us' className='inline-flex mt-7 rounded-full bg-[#f7f8ec] text-[#1e2d20] font-bold text-sm px-6 py-3'>Know Akshara Collection</Link>
          </div>
          <div className='ak-card p-6 sm:p-8'>
            <p className='ak-eyebrow'>Before you order</p>
            <h2 className='font-serif text-3xl font-semibold text-[#1e2d20] mt-2'>Quick answers</h2>
            <div className='divide-y divide-[#789575]/20 mt-5'>
              {[['Is Cash on Delivery available?','Yes. Pay online in full, or choose Cash on Delivery and pay when your saree arrives (₹20 COD fee applies).'],['How do I order?','Choose your saree, add it to your bag, then pay online in full or choose Cash on Delivery at checkout.'],['Can I ask about fabric or blouse piece?','Yes. Use the WhatsApp button on the product page for close-ups and personal help before ordering.'],['Do you deliver across India?','Yes, Akshara Collection delivers pan-India. Delivery timing and charges are confirmed at checkout.']].map(([q,a]) => (
                <details key={q} className='group py-4'>
                  <summary className='cursor-pointer list-none flex items-center justify-between gap-4 font-semibold text-[#1e2d20]'>{q}<span className='text-[#5f7f5e] text-xl group-open:rotate-45 transition'>+</span></summary>
                  <p className='text-sm text-[#43543f] leading-relaxed mt-2 pr-8'>{a}</p>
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
