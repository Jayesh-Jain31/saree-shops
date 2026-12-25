import React from 'react'
import { Link } from 'react-router-dom'

const NotFoundPage = () => (
  <section className='ak-page min-h-[70vh] flex items-center justify-center px-4 py-16'>
    <div className='ak-card max-w-xl w-full text-center px-6 py-12 sm:px-10'>
      <p className='ak-eyebrow'>Akshara Collection</p>
      <h1 className='font-serif text-5xl font-semibold text-stone-950 mt-3'>Page not found</h1>
      <p className='text-sm sm:text-base text-stone-600 leading-relaxed mt-4'>This page may have moved, or the link may be incorrect. Explore the collection to find your saree.</p>
      <div className='flex flex-wrap justify-center gap-3 mt-7'>
        <Link to='/categories' className='ak-btn-primary px-6 py-3 text-sm'>Explore Categories</Link>
        <Link to='/' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Go Home</Link>
      </div>
    </div>
  </section>
)

export default NotFoundPage
