import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FaFacebook, FaInstagram, FaLinkedin, FaYoutube, FaWhatsapp, FaEnvelope, FaPhoneAlt, FaMapMarkerAlt, FaShieldAlt } from 'react-icons/fa'
import { useSelector } from 'react-redux'

const STATIC_POLICY_PAGES = [
  { key: 'page_about',    defaultLabel: 'About Us',         to: '/page/about-us'        },
  { key: 'page_privacy',  defaultLabel: 'Privacy Policy',   to: '/page/privacy-policy'  },
  { key: 'page_refund',   defaultLabel: 'Refund Policy',    to: '/page/refund-policy'   },
  { key: 'page_terms',    defaultLabel: 'Terms of Service', to: '/page/terms'           },
  { key: 'page_shipping', defaultLabel: 'Shipping Policy',  to: '/page/shipping-policy' },
  { key: 'page_return',   defaultLabel: 'Return Policy',    to: '/page/return-policy'   },
  { key: 'page_contact',  defaultLabel: 'Contact Us',       to: '/page/contact-us'      },
]

const Footer = () => {
  const siteName = useSelector(state => state.site.name) || 'Akshara Collection'
  const logoUrl = useSelector(state => state.site.logoUrl)
  const allCategory = useSelector(state => state.product.allCategory)
  const siteSettings = useSelector(state => state.site.settings)
  const social = {
    facebook:  siteSettings?.social_facebook  || '',
    instagram: siteSettings?.social_instagram || 'https://www.instagram.com/sareeofcollection',
    linkedin:  siteSettings?.social_linkedin  || '',
    youtube:   siteSettings?.social_youtube   || '',
  }

  const policyLinks = React.useMemo(() => {
    const staticLinks = STATIC_POLICY_PAGES
      .map(p => ({
        label: siteSettings?.[`${p.key}_label`] || p.defaultLabel,
        to: p.to,
      }))

    const customLinks = (() => {
      if (!siteSettings?.custom_policy_pages) return []
      try {
        const pages = JSON.parse(siteSettings.custom_policy_pages)
        return pages.map(p => ({
          label: siteSettings?.[`${p.key}_label`] || p.label,
          to: `/page/${p.slug}`,
        }))
      } catch { return [] }
    })()

    const seen = new Set()
    return [...staticLinks, ...customLinks].filter(link => !seen.has(link.to) && seen.add(link.to))
  }, [siteSettings])

  const navigate = useNavigate()

  const handleCategoryClick = (cat) => {
    navigate(cat?._id ? `/categories?category=${cat._id}` : `/search?q=${encodeURIComponent(cat?.name || '')}`)
  }

  const displayCategories = allCategory?.slice(0, 8) || []
  const whatsappNumber = String(siteSettings?.whatsapp_number || '').replace(/\D/g, '')
  const contactEmail = siteSettings?.contact_email || siteSettings?.store_email || ''
  const contactPhone = siteSettings?.contact_phone || siteSettings?.store_phone || (whatsappNumber ? `+${whatsappNumber}` : '')
  const contactAddress = siteSettings?.store_address || siteSettings?.contact_address || ''

  return (
    <footer className='bg-stone-950 text-stone-200 border-t border-amber-900/40 mt-12'>
      <div className='container mx-auto min-w-0 px-4 pt-12 pb-[max(3rem,env(safe-area-inset-bottom))]'>
        {/*
          Mobile:  Brand full-width | then 2-col (Categories | Quick Links) | Follow Us full-width
          Desktop: 4 equal columns side by side
        */}
        <div className='grid min-w-0 grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-8 sm:gap-6'>

          {/* Column 1 — Brand (full-width on mobile) */}
          <div className='col-span-2 lg:col-span-1'>
            {logoUrl ? (
              <img src={logoUrl} alt={siteName} className='h-10 w-auto object-contain mb-2' />
            ) : (
              <><h2 className='font-serif font-semibold text-3xl text-white mb-2'>{siteName}</h2><p className='text-[10px] font-semibold tracking-[0.28em] uppercase text-amber-200 mb-4'>Timeless sarees, crafted with grace</p></>
            )}
            <p className='text-sm text-stone-400 leading-relaxed'>
              Premium festive and occasion sarees, quality-checked before dispatch, with pan-India delivery, online payment and Cash on Delivery.
            </p>
            <div className='mt-5 space-y-2 text-sm text-stone-300'>
              {contactPhone && <a href={`tel:${contactPhone.replace(/[^+\d]/g, '')}`} className='flex items-center gap-2 hover:text-amber-200'><FaPhoneAlt className='text-amber-300' /> {contactPhone}</a>}
              {contactEmail && <a href={`mailto:${contactEmail}`} className='flex items-center gap-2 hover:text-amber-200 break-all'><FaEnvelope className='text-amber-300' /> {contactEmail}</a>}
              {contactAddress && <p className='flex items-start gap-2'><FaMapMarkerAlt className='text-amber-300 mt-1' /> {contactAddress}</p>}
              {whatsappNumber && <a href={`https://wa.me/${whatsappNumber}`} target='_blank' rel='noopener noreferrer' className='inline-flex items-center gap-2 mt-2 rounded-full bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-600 transition'><FaWhatsapp /> Chat on WhatsApp</a>}
            </div>
          </div>

          {/* Column 2 — Quick Links */}
          <div>
            <h3 className='font-serif font-semibold text-lg text-white mb-4'>Quick Links</h3>
            <ul className='space-y-2'>
              <li>
                <Link to='/track-order' className='text-sm font-semibold text-amber-100 hover:text-amber-200 transition-colors'>
                  Track Your Order
                </Link>
              </li>
              {policyLinks.map(link => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    className='text-sm text-stone-400 hover:text-amber-200 transition-colors'
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3 — Shop Categories */}
          <div>
            <h3 className='font-serif font-semibold text-lg text-white mb-4'>Shop Categories</h3>
            <ul className='space-y-2'>
              {displayCategories.length > 0 ? (
                displayCategories.map(cat => (
                  <li key={cat._id}>
                    <button
                      onClick={() => handleCategoryClick(cat)}
                      className='text-sm text-stone-400 hover:text-amber-200 transition-colors text-left'
                    >
                      {cat.name}
                    </button>
                  </li>
                ))
              ) : (
                <li className='text-xs text-stone-500'>Categories coming soon</li>
              )}
            </ul>
          </div>

          {/* Column 4 — Social + copyright (full-width on mobile) */}
          <div className='col-span-2 lg:col-span-1'>
            <h3 className='font-serif font-semibold text-lg text-white mb-4'>Follow Us</h3>
            <div className='flex items-center gap-3 mb-5'>
              {[
                ['Instagram', social.instagram, FaInstagram],
                ['Facebook', social.facebook, FaFacebook],
                ['YouTube', social.youtube, FaYoutube],
                ['LinkedIn', social.linkedin, FaLinkedin],
              ].filter(([, href]) => href).map(([label, href, Icon]) => (
                <a key={label} href={href} target='_blank' rel='noopener noreferrer' aria-label={label} className='w-11 h-11 rounded-full border border-stone-700 bg-white/5 flex items-center justify-center text-xl text-amber-100 hover:bg-rose-900 hover:border-rose-700 transition'><Icon /></a>
              ))}
            </div>
            <div className='rounded-2xl border border-stone-800 bg-white/5 p-4 mb-5'>
              <p className='flex items-center gap-2 font-semibold text-white text-sm'><FaShieldAlt className='text-amber-300' /> Shop with confidence</p>
              <p className='text-xs text-stone-400 leading-relaxed mt-2'>Pay online in full, or choose Cash on Delivery.</p>
            </div>
            <p className='text-xs text-stone-500'>© {new Date().getFullYear()} {siteName}. All rights reserved.</p>
          </div>

        </div>
      </div>

    </footer>
  )
}

export default Footer
