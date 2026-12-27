import React, { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useSelector } from 'react-redux'
import { FaHouse, FaLayerGroup, FaBagShopping, FaUser } from 'react-icons/fa6'
import { useGlobalContext } from '../provider/GlobalProvider'
import DisplayCartItem from './DisplayCartItem'

// Mobile bottom navigation (Home / Categories / Bag / Account), like the
// chosen layout. Hidden on desktop, checkout, product pages (they have
// their own sticky buy bar) and dashboard/admin screens.
const MobileBottomNav = () => {
  const location = useLocation()
  const user = useSelector(state => state.user)
  const { totalQty } = useGlobalContext()
  const [openCart, setOpenCart] = useState(false)

  const path = location.pathname
  if (
    path === '/checkout' ||
    path.startsWith('/dashboard') ||
    path.includes('/product/')
  ) return null

  const items = [
    { label: 'Home', to: '/', icon: FaHouse, active: path === '/' },
    { label: 'Categories', to: '/categories', icon: FaLayerGroup, active: path.startsWith('/categories') },
    { label: 'Bag', icon: FaBagShopping, active: false, badge: totalQty, onClick: () => setOpenCart(true) },
    { label: 'Account', to: user?._id ? '/user' : '/login', icon: FaUser, active: path === '/user' || path === '/login' },
  ]

  const itemClass = (active) =>
    'relative flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1.5 text-[11px] font-semibold leading-none transition ' +
    (active ? 'text-[#2f4230]' : 'text-[#5f7f5e]')

  return (
    <>
      <nav
        aria-label='Mobile navigation'
        className='fixed inset-x-0 bottom-0 z-40 border-t border-[#789575]/25 bg-[#f7f8ec]/95 shadow-[0_-8px_28px_rgba(47,66,48,0.12)] backdrop-blur-xl lg:hidden'
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className='mx-auto flex max-w-md items-stretch gap-1 px-2 py-1.5'>
          {items.map((item) => {
            const Icon = item.icon
            const inner = (
              <>
                <span className='relative'>
                  <Icon size={20} aria-hidden='true' />
                  {item.badge > 0 && (
                    <span className='absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#789575] px-1 text-[10px] font-bold text-white'>
                      {item.badge}
                    </span>
                  )}
                </span>
                {item.label}
                {item.active && <span aria-hidden='true' className='h-1 w-1 rounded-full bg-[#789575]' />}
              </>
            )
            return item.to ? (
              <Link key={item.label} to={item.to} className={itemClass(item.active)} aria-current={item.active ? 'page' : undefined}>
                {inner}
              </Link>
            ) : (
              <button key={item.label} type='button' onClick={item.onClick} className={itemClass(item.active)} aria-label='Open bag'>
                {inner}
              </button>
            )
          })}
        </div>
      </nav>

      {openCart && <DisplayCartItem close={() => setOpenCart(false)} />}
    </>
  )
}

export default MobileBottomNav
