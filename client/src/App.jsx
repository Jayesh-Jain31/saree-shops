import { Outlet, useLocation } from 'react-router-dom'
import './App.css'
import Header from './components/Header'
import Footer from './components/Footer'
import toast, { Toaster } from 'react-hot-toast';
import { useEffect, useState } from 'react';
import fetchUserDetails from './utils/fetchUserDetails';
import { setUserDetails, setAuthChecked } from './store/userSlice';
import { setAllCategory, setAllSubCategory, setLoadingCategory } from './store/productSlice';
import { useDispatch, useSelector } from 'react-redux';
import Axios from './utils/Axios';
import SummaryApi from './common/SummaryApi';
import { handleAddItemCart } from './store/cartProduct'
import GlobalProvider from './provider/GlobalProvider';
import { FaWhatsapp, FaTools } from "react-icons/fa";
import CartMobileLink from './components/CartMobile';
import MobileBottomNav from './components/MobileBottomNav';
import BagAnimation from './components/BagAnimation';
import ScrollToTop from './components/ScrollToTop';
import { applyTheme } from './utils/themeColors';
import { setSiteName, setLogoUrl, setAnnouncement, setAnnouncementEnabled, setSiteSettings } from './store/siteSlice';
import { initAnalytics, trackPageView } from './utils/analytics';

function App() {
  const dispatch = useDispatch()
  const location = useLocation()
  const user = useSelector(state => state.user)
  const [whatsappNumber, setWhatsappNumber] = useState('')
  const [whatsappEnabled, setWhatsappEnabled] = useState(false)
  const [maintenanceMode, setMaintenanceMode] = useState(false)
  const [maintenanceMessage, setMaintenanceMessage] = useState('We are currently under maintenance. Please check back soon.')
  const [settingsLoaded, setSettingsLoaded] = useState(false)

  const fetchUser = async () => {
    try {
      const userData = await fetchUserDetails()
      if (userData?.data) {
        dispatch(setUserDetails(userData.data))
        return
      }
    } catch { /* no session */ }
    dispatch(setAuthChecked())
  }

  const fetchCategory = async () => {
    try {
      dispatch(setLoadingCategory(true))
      const response = await Axios({ ...SummaryApi.getCategory })
      const { data: responseData } = response
      if (responseData.success) {
        dispatch(setAllCategory(responseData.data.sort((a, b) => a.name.localeCompare(b.name))))
      }
    } catch (error) {
    } finally {
      dispatch(setLoadingCategory(false))
    }
  }

  const fetchSubCategory = async () => {
    try {
      const response = await Axios({ ...SummaryApi.getSubCategory })
      const { data: responseData } = response
      if (responseData.success) {
        dispatch(setAllSubCategory(responseData.data.sort((a, b) => a.name.localeCompare(b.name))))
      }
    } catch (error) {}
  }

  const fetchSettings = async () => {
    try {
      const response = await Axios({ ...SummaryApi.getSettings })
      if (response.data.success) {
        const s = response.data.data
        setWhatsappNumber(s.whatsapp_number || '')
        setWhatsappEnabled(s.whatsapp_enabled !== 'false' && !!s.whatsapp_number)

        if (s.theme_color) {
          applyTheme('sage')
        }

        const storeName = (!s.store_name || s.store_name.trim().toLowerCase() === 'saree')
          ? 'Akshara Collection'
          : s.store_name
        dispatch(setSiteName(storeName))
        document.title = `${storeName} | Timeless Sarees, Crafted with Grace`

        if (s.store_logo) {
          dispatch(setLogoUrl(s.store_logo))
        }

        const announcementText = (!s.announcement_text || /happy holi/i.test(s.announcement_text))
          ? 'Pan-India delivery · Cash on delivery available'
          : s.announcement_text
        dispatch(setAnnouncement(announcementText))
        dispatch(setAnnouncementEnabled(s.announcement_enabled !== 'false'))

        const normalizedSettings = {
          ...s,
          store_name: storeName,
          announcement_text: announcementText,
          social_instagram: (!s.social_instagram || /beingsalmankhan/i.test(s.social_instagram))
            ? 'https://www.instagram.com/sareeofcollection'
            : s.social_instagram,
        }
        dispatch(setSiteSettings(normalizedSettings))

        setMaintenanceMode(s.maintenance_mode === 'true')
        setMaintenanceMessage(s.maintenance_message || 'We are currently under maintenance. Please check back soon.')
      }
    } catch (error) {
    } finally {
      setSettingsLoaded(true)
    }
  }

  useEffect(() => {
    fetchUser()
    fetchCategory()
    fetchSubCategory()
    fetchSettings()
    initAnalytics()
  }, [])

  // GA4 pageview on every route change (no-op until GA ID env is set)
  useEffect(() => {
    trackPageView(location.pathname + location.search)
  }, [location.pathname, location.search])

  const showWhatsApp = whatsappEnabled && whatsappNumber
  const isAdmin = user?.role === 'ADMIN'
  const showMaintenance = settingsLoaded && maintenanceMode && !isAdmin

  return (
    <GlobalProvider>
      <ScrollToTop />
      <Header />
      <main className='min-h-[78vh]'>
        <Outlet />
      </main>
      <Footer />
      {/* Spacer so footer content clears the mobile bottom nav */}
      <div aria-hidden='true' className='h-[calc(4.5rem+env(safe-area-inset-bottom))] lg:hidden' />
      <BagAnimation />
      <Toaster toastOptions={{ style: { background: '#E5E8CE', color: '#2f4230', border: '1px solid #789575' }, success: { iconTheme: { primary: '#789575', secondary: '#E5E8CE' } }, error: { iconTheme: { primary: '#4f6b4e', secondary: '#E5E8CE' } } }} />

      {/* Maintenance mode overlay */}
      {showMaintenance && (
        <div className='fixed inset-0 z-[9999] bg-white flex flex-col items-center justify-center p-8 text-center'>
          <div className='w-20 h-20 bg-orange-100 rounded-full flex items-center justify-center mb-6'>
            <FaTools className='text-orange-500' size={36} />
          </div>
          <h1 className='text-2xl font-bold text-gray-800 mb-3'>Under Maintenance</h1>
          <p className='text-gray-500 max-w-sm text-sm leading-relaxed'>{maintenanceMessage}</p>
          <p className='text-xs text-gray-400 mt-6'>We will be back shortly. Thank you for your patience.</p>
        </div>
      )}

      {/* WhatsApp floating button */}
      {showWhatsApp && !location.pathname.startsWith('/product/') && (
        <a
          href={`https://wa.me/${whatsappNumber}`}
          target='_blank'
          rel='noopener noreferrer'
          className='fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(10.5rem+env(safe-area-inset-bottom))] lg:bottom-[calc(6rem+env(safe-area-inset-bottom))] z-40 flex items-center justify-center w-14 h-14 text-white rounded-full shadow-lg hover:shadow-xl transition-all duration-200 hover:scale-110'
          style={{ backgroundColor: '#789575' }}
          aria-label='Chat on WhatsApp'
        >
          <FaWhatsapp size={30} />
        </a>
      )}

      {location.pathname !== '/checkout' && !location.pathname.startsWith('/product/') && <CartMobileLink />}
      <MobileBottomNav />
    </GlobalProvider>
  )
}

export default App
