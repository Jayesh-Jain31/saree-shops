import React, { useEffect, useState } from 'react'
import UserMenu from '../components/UserMenu'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import AdminAIAgent from '../components/AdminAIAgent'

const Dashboard = () => {
  const user = useSelector(state => state.user)
  const location = useLocation()
  const navigate = useNavigate()
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setChecked(true), 1200)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (checked && !user?._id) {
      navigate(`/login?return=${encodeURIComponent(location.pathname)}`, { replace: true })
    }
  }, [checked, user?._id, location.pathname, navigate])

  if (!user?._id) {
    return <section className='ak-page min-h-[60vh] flex items-center justify-center px-4'><p className='text-sm text-stone-600'>Loading your account…</p></section>
  }

  const mobileLinks = [
    ['Profile', '/dashboard/profile'],
    ['Orders', '/dashboard/myorders'],
    ['Wishlist', '/dashboard/wishlist'],
    ['Wallet', '/dashboard/wallet'],
    ['Returns', '/dashboard/my-returns'],
  ]

  return (
    <section className='bg-white'>
        <div className='container mx-auto p-3 grid lg:grid-cols-[250px,1fr]'>
                <div className='py-4 sticky top-24 max-h-[calc(100vh-96px)] overflow-y-auto hidden lg:block border-r'>
                    <UserMenu/>
                </div>
                <div className='bg-white min-h-[75vh]'>
                    <nav aria-label='Account' className='lg:hidden flex gap-2 overflow-x-auto pb-3 mb-2'>
                      {mobileLinks.map(([label, href]) => (
                        <Link key={href} to={href} className={`flex-shrink-0 rounded-full border px-4 py-2 text-xs font-semibold ${location.pathname === href ? 'bg-rose-700 text-white border-rose-700' : 'bg-[#f7f8ec] text-stone-800 border-amber-100'}`}>{label}</Link>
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
