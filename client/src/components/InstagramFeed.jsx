import React, { useEffect, useState } from 'react'
import { FaInstagram } from 'react-icons/fa'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { pricewithDiscount } from '../utils/PriceWithDiscount'

const INSTAGRAM_URL = 'https://www.instagram.com/sareeofcollection'

// Instagram-style feed strip using real product photos from the catalogue.
// Every card opens the Instagram profile; prices stay visible.
const InstagramFeed = () => {
  const [products, setProducts] = useState([])

  useEffect(() => {
    let cancelled = false
    Axios({ ...SummaryApi.getProduct, params: { page: 1, limit: 12 } })
      .then(res => {
        if (cancelled || !res.data.success) return
        const withImages = (res.data.data || []).filter(p => p?.image?.[0] && p?.publish !== false)
        setProducts(withImages.slice(0, 6))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  if (!products.length) return null

  return (
    <section aria-label='Akshara Collection on Instagram' className='container mx-auto px-4 mt-12'>
      <div className='rounded-[2rem] border border-[#789575]/25 bg-[#E5E8CE]/60 p-6 sm:p-8'>
        <div className='flex flex-wrap items-end justify-between gap-3'>
          <div>
            <p className='flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.28em] text-[#5f7f5e]'>
              <FaInstagram size={14} aria-hidden='true' /> Follow our drapes
            </p>
            <h2 className='mt-1 font-serif text-2xl font-semibold text-[#1e2d20] sm:text-3xl'>
              @sareeofcollection on Instagram
            </h2>
            <p className='mt-1 text-sm text-[#43543f]'>New sarees, styling reels and close-ups — tap any photo to open Instagram.</p>
          </div>
          <a
            href={INSTAGRAM_URL}
            target='_blank'
            rel='noreferrer'
            className='inline-flex min-h-[44px] items-center rounded-full bg-[#2f4230] px-5 py-2.5 text-sm font-bold text-[#f7f8ec] transition hover:bg-[#1e2d20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
          >
            Follow Us
          </a>
        </div>

        <div className='mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6'>
          {products.map(product => {
            const price = pricewithDiscount(product.price, product.discount)
            return (
              <a
                key={product._id}
                href={INSTAGRAM_URL}
                target='_blank'
                rel='noreferrer'
                className='group overflow-hidden rounded-2xl border border-[#789575]/20 bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#789575]'
                aria-label={`${product.name} on Instagram`}
              >
                <span className='block aspect-[3/4] overflow-hidden bg-[#f7f8ec]'>
                  <img
                    src={String(product.image[0]).replace(/^http:\/\//i, 'https://')}
                    alt={product.name}
                    loading='lazy'
                    className='h-full w-full object-cover transition duration-300 group-hover:scale-105'
                  />
                </span>
                <span className='block px-3 py-2.5'>
                  <span className='block truncate text-xs font-semibold text-[#2f4230]'>{product.name}</span>
                  <span className='mt-0.5 block text-sm font-bold text-[#1e2d20]'>{DisplayPriceInRupees(price)}</span>
                </span>
              </a>
            )
          })}
        </div>
      </div>
    </section>
  )
}

export default InstagramFeed
