import React, { useState, useEffect, useRef } from 'react'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { Link } from 'react-router-dom'
import { valideURLConvert } from '../utils/valideURLConvert'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import AddToCartButton from './AddToCartButton'
import { FaStar, FaRegStar } from 'react-icons/fa'

const CardProduct = ({ data, grid = false }) => {
  const url = `/product/${valideURLConvert(data.name)}-${data._id}`
  const images = data.image || []
  const [imgIdx, setImgIdx] = useState(0)
  const timerRef = useRef(null)

  useEffect(() => {
    if (images.length <= 1) return
    timerRef.current = setInterval(() => {
      setImgIdx(prev => (prev + 1) % images.length)
    }, 3000)
    return () => clearInterval(timerRef.current)
  }, [images.length])

  const discountedPrice = pricewithDiscount(data.price, data.discount)
  const hasTrustworthyPrice = Number(discountedPrice) >= 199
  const showDiscount = Boolean(data.discount) && data.discount <= 70 && hasTrustworthyPrice
  const displayUnit = data.unit && !/^\d+$/.test(String(data.unit).trim()) ? data.unit : 'Premium saree edit'

  /* ── Blinkit-style compact card for grid (2-per-row) layout ── */
  if (grid) {
    return (
      <Link
        to={url}
        className='w-full border border-amber-100 rounded-[1.5rem] bg-white flex flex-col overflow-hidden cursor-pointer shadow-sm hover:shadow-xl hover:shadow-rose-100 hover:-translate-y-0.5 transition-all duration-300'
      >
        {/* Square image with badges */}
        <div className='w-full aspect-[3/4] bg-[#fffaf3] overflow-hidden relative'>
          <img
            key={imgIdx}
            src={images[imgIdx] || images[0]}
            alt={data.name}
            className='w-full h-full object-cover'
            loading='lazy'
            style={{ animation: 'fadeSlideIn 0.4s ease' }}
          />

          {showDiscount && (
            <div className='absolute top-2 right-2 bg-white/90 backdrop-blur text-rose-800 text-[9px] font-semibold px-2 py-1 rounded-full shadow-sm border border-rose-100'>
              Save {data.discount}%
            </div>
          )}

          {data.stock > 0 && data.stock <= 5 && (
            <div className='absolute top-2 left-2 bg-stone-900/80 backdrop-blur text-white text-[9px] font-semibold px-2 py-1 rounded-full shadow-sm'>
              Limited piece
            </div>
          )}

          {data.stock === 0 && (
            <div className='absolute inset-0 bg-black/40 flex items-center justify-center'>
              <div className='bg-white/95 text-stone-900 font-semibold text-[10px] px-3 py-1.5 rounded-full shadow-lg tracking-[0.16em] uppercase'>
                Out of Stock
              </div>
            </div>
          )}
        </div>

        {/* Content */}
        <div className='flex flex-col flex-1 px-2 pt-1.5 pb-2 gap-1'>
          {/* Unit */}
          <p className='text-[9px] tracking-[0.14em] uppercase text-amber-700 leading-none'>{displayUnit}</p>

          {/* Name */}
          <p className='font-serif text-sm font-semibold leading-tight line-clamp-2 text-stone-900 flex-1'>
            {data.name}
          </p>

          {/* Stars */}
          {data.avgRating > 0 && (
            <div className='flex items-center gap-0.5'>
              {[1,2,3,4,5].map(s => (
                s <= Math.round(data.avgRating)
                  ? <FaStar key={s} size={8} className='text-yellow-400' />
                  : <FaRegStar key={s} size={8} className='text-gray-300' />
              ))}
            </div>
          )}

          {/* Price */}
          <div className='flex items-baseline gap-1.5'>
            <p className='font-semibold text-sm text-stone-900'>
              {hasTrustworthyPrice ? DisplayPriceInRupees(discountedPrice) : 'Price on request'}
            </p>
            {showDiscount && (
              <p className='text-[9px] text-gray-400 line-through'>
                {DisplayPriceInRupees(data.price)}
              </p>
            )}
          </div>

          {/* ADD button */}
          {data.stock === 0 ? (
            <div className='bg-stone-100 border border-stone-200 text-stone-600 text-[9px] font-semibold text-center py-1.5 rounded-full tracking-[0.14em] uppercase'>
              Sold Out
            </div>
          ) : (
            <div onClick={e => e.preventDefault()}>
              <AddToCartButton data={data} compact />
            </div>
          )}
        </div>
      </Link>
    )
  }

  /* ── Original tall portrait card for horizontal scroll rows ── */
  return (
    <Link
      to={url}
      className='w-44 sm:w-52 lg:w-60 flex-shrink-0 border border-amber-100 rounded-[1.75rem] bg-white flex flex-col overflow-hidden cursor-pointer shadow-sm hover:shadow-2xl hover:shadow-rose-100 hover:-translate-y-1 transition-all duration-300'
    >
      <div className='w-full aspect-[3/4] bg-[#fffaf3] overflow-hidden relative'>
        <img
          key={imgIdx}
          src={images[imgIdx] || images[0]}
          alt={data.name}
          className='w-full h-full object-cover'
          loading='lazy'
          style={{ animation: 'fadeSlideIn 0.4s ease' }}
        />

        {images.length > 1 && (
          <div className='absolute bottom-1.5 left-0 right-0 flex justify-center gap-1'>
            {images.map((_, i) => (
              <span
                key={i}
                className={`rounded-full transition-all duration-300 ${
                  i === imgIdx ? 'w-3 h-1.5 bg-white' : 'w-1.5 h-1.5 bg-white/60'
                }`}
              />
            ))}
          </div>
        )}

        {showDiscount && (
          <div className='absolute top-3 right-3 bg-white/90 backdrop-blur text-rose-800 text-[10px] font-semibold px-2.5 py-1 rounded-full shadow-sm border border-rose-100'>
            Save {data.discount}%
          </div>
        )}

        {data.stock > 0 && data.stock <= 5 && (
          <div className='absolute top-3 left-3 bg-stone-900/80 backdrop-blur text-white text-[10px] font-semibold px-2.5 py-1 rounded-full shadow-sm'>
            Limited piece
          </div>
        )}

        {data.stock === 0 && (
          <div className='absolute inset-0 bg-black/40 flex flex-col items-center justify-center'>
            <div className='bg-white/95 text-stone-900 font-semibold text-xs px-4 py-2 rounded-full shadow-lg tracking-[0.16em] uppercase'>
              Out of Stock
            </div>
          </div>
        )}
      </div>

      <div className='flex flex-col flex-1 px-4 pt-3 pb-4 gap-1.5'>
        <p className='font-serif font-semibold text-base lg:text-lg leading-snug line-clamp-2 text-stone-900 flex-1'>
          {data.name}
        </p>

        <p className='text-[10px] tracking-[0.14em] uppercase text-amber-700'>{displayUnit}</p>

        {data.avgRating > 0 && (
          <div className='flex items-center gap-1'>
            <div className='flex gap-0.5'>
              {[1,2,3,4,5].map(s => (
                s <= Math.round(data.avgRating)
                  ? <FaStar key={s} size={10} className='text-yellow-400' />
                  : <FaRegStar key={s} size={10} className='text-gray-300' />
              ))}
            </div>
            <span className='text-[10px] text-gray-500 font-medium'>{data.avgRating} ({data.reviewCount})</span>
          </div>
        )}

        <div className='flex items-center justify-between gap-2 mt-1'>
          <div>
            <p className='font-semibold text-sm lg:text-base text-stone-900'>
              {hasTrustworthyPrice ? DisplayPriceInRupees(discountedPrice) : 'Price on request'}
            </p>
            {showDiscount && (
              <p className='text-[10px] text-gray-400 line-through leading-none'>
                {DisplayPriceInRupees(data.price)}
              </p>
            )}
          </div>
          <div className='w-20 flex-shrink-0'>
            {data.stock === 0 ? (
              <div className='bg-stone-100 border border-stone-200 text-stone-600 text-[10px] font-semibold text-center py-2 rounded-full tracking-[0.14em] uppercase'>
                Sold Out
              </div>
            ) : (
              <AddToCartButton data={data} />
            )}
          </div>
        </div>
      </div>
    </Link>
  )
}

export default CardProduct