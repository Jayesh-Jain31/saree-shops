// Google Analytics (GA4) — loads only when VITE_GA_MEASUREMENT_ID is set
// in the hosting environment (Vercel). No ID in code, no tracking without it.
const GA_ID = import.meta.env.VITE_GA_MEASUREMENT_ID || ''
let loaded = false

export const initAnalytics = () => {
  if (loaded || !GA_ID || typeof window === 'undefined') return
  loaded = true
  window.dataLayer = window.dataLayer || []
  window.gtag = function gtag() { window.dataLayer.push(arguments) }
  window.gtag('js', new Date())
  window.gtag('config', GA_ID, { send_page_view: false })
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`
  document.head.appendChild(script)
}

export const trackPageView = (path) => {
  if (!GA_ID || typeof window === 'undefined' || !window.gtag) return
  window.gtag('event', 'page_view', {
    page_path: path,
    page_location: window.location.href,
    page_title: document.title,
  })
}

export const analyticsEnabled = Boolean(GA_ID)
