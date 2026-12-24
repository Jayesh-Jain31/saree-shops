import React, { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import Loading from '../components/Loading'

const STATIC_PAGE_META = {
  'privacy-policy':  { key: 'page_privacy',  title: 'Privacy Policy' },
  'refund-policy':   { key: 'page_refund',   title: 'Refund Policy' },
  'terms':           { key: 'page_terms',    title: 'Terms of Service' },
  'shipping-policy': { key: 'page_shipping', title: 'Shipping Policy' },
  'about-us':        { key: 'page_about',    title: 'About Us' },
  'return-policy':   { key: 'page_return',   title: 'Return Policy' },
  'contact-us':      { key: 'page_contact',  title: 'Contact Us' },
}

const PolicyPage = () => {
  const { slug } = useParams()
  const [content, setContent] = useState('')
  const [title, setTitle] = useState('')
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    window.scrollTo(0, 0)
    setLoading(true)
    setNotFound(false)

    const fetchContent = async () => {
      try {
        const res = await Axios({ ...SummaryApi.getSettings })
        if (!res.data.success) { setNotFound(true); setLoading(false); return }

        const s = res.data.data

        const staticMeta = STATIC_PAGE_META[slug]
        if (staticMeta) {
          setTitle(s[`${staticMeta.key}_label`] || staticMeta.title)
          setContent(s[staticMeta.key] || '')
          setLoading(false)
          return
        }

        if (s.custom_policy_pages) {
          try {
            const customPages = JSON.parse(s.custom_policy_pages)
            const match = customPages.find(p => p.slug === slug)
            if (match) {
              setTitle(s[`${match.key}_label`] || match.label)
              setContent(s[match.key] || '')
              setLoading(false)
              return
            }
          } catch {}
        }

        setNotFound(true)
      } catch {}
      finally { setLoading(false) }
    }

    fetchContent()
  }, [slug])

  if (loading) {
    return (
      <div className='ak-page min-h-[60vh] flex items-center justify-center'>
        <Loading />
      </div>
    )
  }

  if (notFound) {
    return (
      <div className='ak-page min-h-[60vh] flex flex-col items-center justify-center gap-3 px-4 text-center'>
        <p className='font-serif text-4xl font-semibold text-stone-950'>Page not found</p>
        <Link to='/' className='ak-btn-primary px-6 py-3 text-sm'>Go Home</Link>
      </div>
    )
  }

  return (
    <div className='ak-page min-h-[70vh]'>
      <div className='bg-stone-950 py-12 px-4 border-b border-amber-900/40'>
        <div className='max-w-3xl mx-auto'>
          <p className='ak-eyebrow text-amber-200'>Akshara Collection</p><h1 className='font-serif text-4xl lg:text-5xl font-semibold text-white mt-2'>{title}</h1>
          <p className='text-sm text-stone-400 mt-3'>Clear information for shopping with confidence.</p>
        </div>
      </div>

      <div className='max-w-3xl mx-auto px-4 py-8 sm:py-12'><div className='ak-card p-6 sm:p-10'>
        {content ? (
          <div
            className='prose prose-stone max-w-none text-stone-700 leading-8 whitespace-pre-wrap'
            dangerouslySetInnerHTML={{ __html: content.replace(/\n/g, '<br/>') }}
          />
        ) : (
          <div className='text-center py-16 text-gray-400'>
            <p className='font-serif text-3xl font-semibold text-stone-950'>Content coming soon</p>
            <p className='text-sm mt-2'>Please contact us on WhatsApp if you need help with this topic.</p>
          </div>
        )}
        </div>
      </div>
    </div>
  )
}

export default PolicyPage
