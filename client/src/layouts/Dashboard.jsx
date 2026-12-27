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

// Admin navigation organised like SmartBiz: Catalog / Orders / Growth /
// Contact & Safety / Settings. All existing routes unchanged.
const ADMIN_GROUPS = [
  ['Catalog', [
    ['Products', '/dashboard/product'],
    ['Upload', '/dashboard/upload-product'],
    ['Categories', '/dashboard/category'],
    ['Sub Categories', '/dashboard/subcategory'],
    ['Banners', '/dashboard/banners'],
  ]],
  ['Orders', [
    ['Orders', '/dashboard/admin-orders'],
    ['Returns', '/dashboard/admin-returns'],
    ['Delivery Zones', '/dashboard/delivery-zones'],
  ]],
  ['Growth', [
    ['Analytics', '/dashboard/admin-dashboard'],
    ['Customers', '/dashboard/customers'],
    ['Coupons', '/dashboard/coupons'],
    ['Bundles', '/dashboard/admin-bundles'],
    ['Free Gifts', '/dashboard/free-gifts'],
    ['Loyalty', '/dashboard/admin-loyalty'],
  ]],
  ['Contact & Safety', [
    ['Fraud', '/dashboard/fraud-detection'],
    ['Audit Log', '/dashboard/audit-logs'],
    ['AI Agent Hub', '/dashboard/agent-router'],
  ]],
  ['Settings', [
    ['Site Settings', '/dashboard/site-settings'],
    ['Policy Pages', '/dashboard/policy-pages'],
  ]],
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
                    {admin ? (
                      <nav aria-label='Admin' className='lg:hidden mb-2 space-y-2'>
                        {ADMIN_GROUPS.map(([group, links]) => (
                          <div key={group}>
                            <p className='px-1 pb-1 text-[10px] font-bold uppercase tracking-widest text-[#789575]'>{group}</p>
                            <div className='-mx-1 px-1 flex gap-2 overflow-x-auto pb-1 scrollbar-none'>
                              {links.map(([label, href]) => (
                                <Link
                                  key={href}
                                  to={href}
                                  aria-current={isActive(href) ? 'page' : undefined}
                                  className={`flex min-h-11 flex-shrink-0 items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${isActive(href) ? 'bg-[#4f6b4e] text-white border-[#4f6b4e]' : 'bg-[#f7f8ec] text-[#2f4230] border-[#E5E8CE] hover:border-[#789575]'}`}
                                >
                                  {label}
                                </Link>
                              ))}
                            </div>
                          </div>
                        ))}
                        <div className='-mx-1 px-1 flex gap-2 overflow-x-auto pb-1 scrollbar-none'>
                          <Link to='/dashboard/profile' className='flex min-h-11 flex-shrink-0 items-center rounded-full border px-4 py-2 text-xs font-semibold bg-white text-stone-600 border-stone-200'>
                            My Profile
                          </Link>
                        </div>
                      </nav>
                    ) : (
                      <nav aria-label='Account' className='lg:hidden -mx-1 px-1 flex gap-2 overflow-x-auto pb-3 mb-2 scrollbar-none'>
                        {CUSTOMER_LINKS.map(([label, href]) => (
                          <Link
                            key={href}
                            to={href}
                            aria-current={isActive(href) ? 'page' : undefined}
                            className={`flex min-h-11 flex-shrink-0 items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${isActive(href) ? 'bg-[#4f6b4e] text-white border-[#4f6b4e]' : 'bg-[#f7f8ec] text-[#2f4230] border-[#E5E8CE] hover:border-[#789575]'}`}
                          >
                            {label}
                          </Link>
                        ))}
                      </nav>
                    )}
                    <Outlet/>
                </div>
        </div>
        <AdminAIAgent />
    </section>
  )
}

export default Dashboard
