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
  const [loadError, setLoadError] = useState(false)
  const [settings, setSettings] = useState({})

  useEffect(() => {
    window.scrollTo(0, 0)
    setLoading(true)
    setNotFound(false)
    setLoadError(false)

    const fetchContent = async () => {
      try {
        const res = await Axios({ ...SummaryApi.getSettings })
        if (!res.data.success) { setNotFound(true); setLoading(false); return }

        const s = res.data.data
        setSettings(s)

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
      } catch { setLoadError(true) }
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

  if (loadError) {
    return (
      <div className='ak-page min-h-[60vh] flex flex-col items-center justify-center gap-3 px-4 text-center'>
        <p className='font-serif text-4xl font-semibold text-stone-950'>Information unavailable</p>
        <p className='text-sm text-stone-600'>Please refresh the page or contact us on WhatsApp.</p>
        <button onClick={() => window.location.reload()} className='ak-btn-primary px-6 py-3 text-sm'>Try again</button>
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
            className='prose prose-stone max-w-none text-stone-700 leading-8'
            dangerouslySetInnerHTML={{ __html: content.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '').replace(/\son\w+='[^']*'/gi, '') }}
          />
        ) : (
          <div className='text-center py-16 text-gray-400'>
            <p className='font-serif text-3xl font-semibold text-stone-950'>Content coming soon</p>
            <p className='text-sm mt-2'>Please contact Akshara Collection if you need help with this topic.</p>
            <div className='mt-5 flex flex-wrap justify-center gap-3'>
              {settings.whatsapp_number && <a className='ak-btn-primary px-5 py-2.5 text-sm' href={`https://wa.me/${String(settings.whatsapp_number).replace(/\D/g, '')}`} target='_blank' rel='noopener noreferrer'>Chat on WhatsApp</a>}
              {settings.contact_email && <a className='rounded-full border border-amber-200 bg-white px-5 py-2.5 text-sm font-bold text-stone-800' href={`mailto:${settings.contact_email}`}>Email us</a>}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  )
}

export default PolicyPage
