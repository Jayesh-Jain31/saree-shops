import React, { useEffect } from 'react'
import UserMenu from '../components/UserMenu'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import AdminAIAgent from '../components/AdminAIAgent'
import isAdmin from '../utils/isAdmin'

const CUSTOMER_LINKS = [
  ['Profile', '/dashboard/profile'],
  ['Orders', '/dashboard/myorders'],
  ['Wishlist', '/dashboard/wishlist'],
  ['Wallet', '/dashboard/wallet'],
  ['Returns', '/dashboard/my-returns'],
]

const ADMIN_LINKS = [
  ['Analytics', '/dashboard/admin-dashboard'],
  ['Orders', '/dashboard/admin-orders'],
  ['Customers', '/dashboard/customers'],
  ['Products', '/dashboard/product'],
  ['Upload', '/dashboard/upload-product'],
  ['Categories', '/dashboard/category'],
  ['Sub Categories', '/dashboard/subcategory'],
  ['Coupons', '/dashboard/coupons'],
  ['Returns', '/dashboard/admin-returns'],
  ['Banners', '/dashboard/banners'],
  ['Delivery Zones', '/dashboard/delivery-zones'],
  ['Loyalty', '/dashboard/admin-loyalty'],
  ['Bundles', '/dashboard/admin-bundles'],
  ['Free Gifts', '/dashboard/free-gifts'],
  ['Fraud', '/dashboard/fraud-detection'],
  ['Audit Log', '/dashboard/audit-logs'],
  ['Policy Pages', '/dashboard/policy-pages'],
  ['Site Settings', '/dashboard/site-settings'],
  ['AI Agent Hub', '/dashboard/agent-router'],
]

const Dashboard = () => {
  const user = useSelector(state => state.user)
  const location = useLocation()
  const navigate = useNavigate()

  // Real auth state: wait until the session check has actually finished
  // (App sets authChecked) instead of guessing with a fixed timer.
  const authChecked = user?.authChecked || !!user?._id

  useEffect(() => {
    if (authChecked && !user?._id) {
      navigate(`/login?return=${encodeURIComponent(location.pathname)}`, { replace: true })
    }
  }, [authChecked, user?._id, location.pathname, navigate])

  if (!authChecked || !user?._id) {
    return (
      <section className='min-h-[60vh] flex flex-col items-center justify-center gap-3 px-4 bg-[#f7f8ec]'>
        <div className='w-10 h-10 border-4 border-[#E5E8CE] border-t-[#789575] rounded-full animate-spin' />
        <p className='text-sm text-[#4f6b4e] font-medium'>Loading your account…</p>
      </section>
    )
  }

  const admin = isAdmin(user.role)
  const mobileLinks = admin ? ADMIN_LINKS : CUSTOMER_LINKS
  const isActive = (href) =>
    location.pathname === href ||
    (href === '/dashboard/customers' && location.pathname.startsWith('/dashboard/customer/'))

  return (
    <section className='bg-white'>
        <div className='container mx-auto min-w-0 p-2 sm:p-3 grid lg:grid-cols-[250px,minmax(0,1fr)]'>
                <div className='py-4 sticky top-24 max-h-[calc(100vh-96px)] overflow-y-auto hidden lg:block border-r border-[#E5E8CE]'>
                    <UserMenu/>
                </div>
                <div className='bg-white min-h-[75vh] min-w-0 max-w-full overflow-x-clip'>
                    <nav aria-label={admin ? 'Admin' : 'Account'} className='lg:hidden -mx-1 px-1 flex gap-2 overflow-x-auto pb-3 mb-2 scrollbar-none'>
                      {mobileLinks.map(([label, href]) => (
                        <Link
                          key={href}
                          to={href}
                          aria-current={isActive(href) ? 'page' : undefined}
                          className={`flex min-h-11 flex-shrink-0 items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${isActive(href) ? 'bg-[#4f6b4e] text-white border-[#4f6b4e]' : 'bg-[#f7f8ec] text-[#2f4230] border-[#E5E8CE] hover:border-[#789575]'}`}
                        >
                          {label}
                        </Link>
                      ))}
                      {admin && CUSTOMER_LINKS.slice(0, 1).map(([label, href]) => (
                        <Link
                          key={href}
                          to={href}
                          className={`flex min-h-11 flex-shrink-0 items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${isActive(href) ? 'bg-[#4f6b4e] text-white border-[#4f6b4e]' : 'bg-white text-stone-600 border-stone-200'}`}
                        >
                          My {label}
                        </Link>
                      ))}
                    </nav>
                    <Outlet/>
                </div>
        </div>
        <AdminAIAgent />
    </section>
  )
}

export default Dashboard
