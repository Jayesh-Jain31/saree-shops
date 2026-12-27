import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { valideURLConvert } from '../utils/valideURLConvert'

// Wide sage banner card like the chosen mobile reference.
// Image + link come from real catalogue data passed by Home.
export const FestiveEditBanner = ({ image, categoryId }) => {
  const to = categoryId ? `/categories?category=${encodeURIComponent(categoryId)}` : '/categories'
  return (
    <section aria-label='The Festive Edit' className='container mx-auto px-4 mt-10'>
      <Link
        to={to}
        className='group relative block overflow-hidden rounded-[1.75rem] border border-[#789575]/25 bg-gradient-to-r from-[#E5E8CE] via-[#eef0da] to-[#d3dab8] shadow-[0_14px_36px_rgba(47,66,48,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
      >
        {image && (
          <img
            src={image}
            alt=''
            loading='lazy'
            className='absolute inset-y-0 right-0 h-full w-[46%] object-cover object-top [mask-image:linear-gradient(to_right,transparent,black_35%)] sm:w-[38%]'
          />
        )}
        <div className='relative max-w-[68%] px-5 py-6 sm:max-w-[60%] sm:px-8 sm:py-9'>
          <p className='text-[10px] font-bold uppercase tracking-[0.3em] text-[#5f7f5e] sm:text-[11px]'>
            Handwoven Heritage
          </p>
          <h2 className='mt-2 font-serif text-[26px] font-semibold leading-tight text-[#1e2d20] sm:text-4xl'>
            The Festive Edit
          </h2>
          <p className='mt-2 text-sm leading-relaxed text-[#43543f] sm:text-base'>
            Graceful sarees for celebrations, evenings and special days.
          </p>
          <span className='mt-4 inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-[#2f4230] underline decoration-[#789575] decoration-2 underline-offset-4 group-hover:text-[#5f7f5e]'>
            Explore Collection <span aria-hidden='true'>→</span>
          </span>
        </div>
      </Link>
    </section>
  )
}

const Stars = ({ rating }) => (
  <span aria-label={`${rating} out of 5 stars`} className='text-[#789575] tracking-[0.15em]'>
    {'★'.repeat(Math.max(0, Math.min(5, Math.round(rating || 0))))}
    <span className='text-[#789575]/35'>{'★'.repeat(5 - Math.max(0, Math.min(5, Math.round(rating || 0))))}</span>
  </span>
)

// Real customer reviews only, from /api/review/latest.
// No invented names, ratings or comments — honest empty state otherwise.
export const CustomerReviews = () => {
  const [reviews, setReviews] = useState(null)

  useEffect(() => {
    let cancelled = false
    Axios({ ...SummaryApi.getLatestReviews })
      .then(res => {
        if (!cancelled) setReviews(res.data.success ? (res.data.data || []) : [])
      })
      .catch(() => { if (!cancelled) setReviews([]) })
    return () => { cancelled = true }
  }, [])

  return (
    <section aria-label='Customer reviews' className='container mx-auto px-4 mt-12'>
      <div className='text-center'>
        <p className='text-[11px] font-semibold uppercase tracking-[0.28em] text-[#5f7f5e]'>Word of Love</p>
        <h2 className='mt-1.5 font-serif text-2xl font-semibold text-[#1e2d20] sm:text-3xl'>What Our Customers Say</h2>
        <div className='mx-auto mt-3 h-px w-24 bg-gradient-to-r from-transparent via-[#789575] to-transparent' />
      </div>

      {reviews === null ? (
        <div className='mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3' aria-busy='true'>
          {[0, 1, 2].map(i => (
            <div key={i} className='h-40 animate-pulse rounded-[1.75rem] bg-[#E5E8CE]/70' />
          ))}
        </div>
      ) : reviews.length === 0 ? (
        <div className='mx-auto mt-6 max-w-xl rounded-[1.75rem] border border-[#789575]/25 bg-[#E5E8CE]/50 px-6 py-8 text-center'>
          <p className='font-serif text-xl font-semibold text-[#1e2d20]'>Your review could be the first</p>
          <p className='mt-2 text-sm leading-relaxed text-[#43543f]'>
            Bought a saree from Akshara Collection? Share how it felt — your words will appear here and help the next customer choose with confidence.
          </p>
          <Link
            to='/categories'
            className='mt-5 inline-flex min-h-[48px] items-center rounded-full bg-[#2f4230] px-6 py-3 text-sm font-bold text-[#f7f8ec] transition hover:bg-[#1e2d20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
          >
            Shop sarees
          </Link>
        </div>
      ) : (
        <div className='relative mt-6 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]'>
          <style>{`@keyframes akshara-review-scroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}`}</style>
          <div
            className='flex w-max gap-4 pb-2 pr-4 hover:[animation-play-state:paused] active:[animation-play-state:paused] motion-reduce:animate-none'
            style={{ animation: `akshara-review-scroll ${Math.max(18, reviews.length * 7)}s linear infinite` }}
          >
          {[...reviews, ...reviews].map((review, idx) => {
            const product = review.productId || {}
            const productUrl = product._id && product.name
              ? `/product/${valideURLConvert(product.name)}-${product._id}`
              : null
            const card = (
              <>
                <Stars rating={review.rating} />
                {review.comment && (
                  <p className='mt-3 line-clamp-4 text-sm leading-relaxed text-[#2f4230]'>“{review.comment}”</p>
                )}
                <div className='mt-4 flex items-center gap-3'>
                  {product.image?.[0] && (
                    <img src={product.image[0]} alt='' loading='lazy' className='h-11 w-9 rounded-lg object-cover' />
                  )}
                  <div className='min-w-0'>
                    <p className='truncate text-sm font-bold text-[#1e2d20]'>{review.userId?.name || 'Akshara Collection customer'}</p>
                    {product.name && <p className='truncate text-xs text-[#5f7f5e]'>{product.name}</p>}
                  </div>
                </div>
              </>
            )
            const cls = 'block w-[78vw] max-w-[320px] shrink-0 rounded-[1.75rem] border border-[#789575]/25 bg-white/80 p-5 shadow-[0_8px_24px_rgba(47,66,48,0.07)] sm:w-[320px]'
            return productUrl ? (
              <Link key={`${review._id}-${idx}`} to={productUrl} aria-hidden={idx >= reviews.length} tabIndex={idx >= reviews.length ? -1 : undefined} className={`${cls} transition hover:shadow-[0_12px_30px_rgba(47,66,48,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]`}>
                {card}
              </Link>
            ) : (
              <article key={`${review._id}-${idx}`} aria-hidden={idx >= reviews.length} className={cls}>{card}</article>
            )
          })}
          </div>
        </div>
      )}
    </section>
  )
}
