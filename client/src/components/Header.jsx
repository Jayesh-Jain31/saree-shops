import React, { useEffect, useState } from 'react'
import Search from './Search'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FaRegCircleUser, FaBagShopping, FaHeart, FaBars, FaXmark } from "react-icons/fa6"
import useMobile from '../hooks/useMobile'
import { BsCart4 } from "react-icons/bs"
import { useSelector } from 'react-redux'
import { GoTriangleDown, GoTriangleUp } from "react-icons/go"
import UserMenu from './UserMenu'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { useGlobalContext } from '../provider/GlobalProvider'
import DisplayCartItem from './DisplayCartItem'
import NotificationBell from './NotificationBell'

const Header = () => {
    const [isMobile] = useMobile()
    const location = useLocation()
    const isSearchPage = location.pathname === "/search"
    const navigate = useNavigate()
    const user = useSelector((state) => state?.user)
    const [openUserMenu, setOpenUserMenu] = useState(false)
    const cartItem = useSelector(state => state.cartItem.cart)
    const { totalPrice, totalQty } = useGlobalContext()
    const [openCartSection, setOpenCartSection] = useState(false)
    const [openCategoryMenu, setOpenCategoryMenu] = useState(false)
    const logoUrl = useSelector(state => state.site.logoUrl)
    const siteName = useSelector(state => state.site.name)
    const announcement = useSelector(state => state.site.announcement)
    const announcementEnabled = useSelector(state => state.site.announcementEnabled)
    const allCategory = useSelector(state => state.product.allCategory)

    const displaySiteName = siteName || 'Akshara Collection'
    const showLogo = !!logoUrl
    const showTextName = !logoUrl && !!displaySiteName

    const handleMobileUser = () => {
        if (!user._id) { navigate("/login"); return }
        navigate("/user")
    }

    const annText = announcement || 'Pan-India delivery · Cash on delivery available'
    const categories = allCategory || []
    const categoryUrl = (cat) => `/categories?category=${encodeURIComponent(cat._id)}`

    useEffect(() => {
        setOpenCategoryMenu(false)
        setOpenUserMenu(false)
    }, [location.pathname, location.search])

    return (
        <header className='sticky top-0 z-40 flex flex-col bg-[#f7f8ec]/95 backdrop-blur-xl border-b border-[#789575]/20 shadow-[0_8px_30px_rgba(47,66,48,0.08)]'>

            {announcementEnabled && annText && (
                <div className='bg-gradient-to-r from-[#1e2d20] via-[#2f4230] to-[#1e2d20] text-[#E5E8CE] text-center px-4 py-1.5'>
                    <p className='text-[10px] sm:text-[11px] font-semibold tracking-[0.18em] uppercase'>{annText}</p>
                </div>
            )}

            {/* ════════════ MOBILE HEADER ════════════ */}
            <div className='lg:hidden'>
                {/* Row 1: Logo + Icons */}
                {!isSearchPage && (
                    <div className='flex items-center justify-between px-4 pt-3 pb-1.5 w-full'>
                        {/* Logo — flex-shrink so it yields space to right icons */}
                        <Link to="/" className='flex items-center gap-2 min-w-0 flex-1 overflow-hidden mr-2'>
                            {showLogo && (
                                <img
                                    src={logoUrl}
                                    alt={displaySiteName}
                                    className='object-contain flex-shrink-0'
                                    style={{ height: '36px', width: 'auto', maxWidth: '120px' }}
                                />
                            )}
                            {showTextName && (
                                <span className='min-w-0'><span className='block font-serif font-semibold text-[20px] leading-none tracking-tight text-[#1e2d20] truncate'>{displaySiteName}</span><span className='block text-[9px] font-semibold tracking-[0.26em] uppercase text-[#5f7f5e] mt-1'>Timeless sarees</span></span>
                            )}
                        </Link>
                        {/* Right icons — never shrink, always visible */}
                        <div className='flex items-center gap-1.5 flex-shrink-0'>
                            {user?._id && <NotificationBell />}
                            <button onClick={() => navigate('/wishlist')} aria-label='Wishlist' className='w-[42px] h-[42px] shrink-0 rounded-full bg-white/80 border border-[#789575]/25 flex items-center justify-center text-[#2f4230] shadow-[0_4px_14px_rgba(47,66,48,0.08)] active:scale-95 transition'>
                                <FaHeart size={16} />
                            </button>
                            <button onClick={() => setOpenCartSection(true)} aria-label='Shopping bag' className='relative w-[42px] h-[42px] shrink-0 rounded-full bg-[#2f4230] flex items-center justify-center text-[#f7f8ec] shadow-[0_6px_16px_rgba(47,66,48,0.25)] active:scale-95 transition'>
                                <FaBagShopping size={16} />
                                {totalQty > 0 && <span className='absolute -right-1 -top-1 min-w-5 h-5 px-1 rounded-full bg-[#789575] border-2 border-[#f7f8ec] text-[10px] font-bold flex items-center justify-center'>{totalQty}</span>}
                            </button>
                            <button
                                onClick={handleMobileUser}
                                aria-label='Account'
                                className='w-[42px] h-[42px] shrink-0 rounded-full bg-white/80 border border-[#789575]/25 flex items-center justify-center text-[#2f4230] shadow-[0_4px_14px_rgba(47,66,48,0.08)] active:scale-95 transition'
                            >
                                <FaRegCircleUser size={19} />
                            </button>
                        </div>
                    </div>
                )}
                {/* Row 2: Search bar + all-categories menu */}
                <div className='flex items-center gap-2 px-4 pb-3 pt-1'>
                    <div className='min-w-0 flex-1'>
                        <Search />
                    </div>
                    <button
                        type='button'
                        onClick={() => setOpenCategoryMenu(prev => !prev)}
                        aria-expanded={openCategoryMenu}
                        aria-controls='mobile-category-menu'
                        aria-label={openCategoryMenu ? 'Close categories menu' : 'Open categories menu'}
                        className='flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border border-[#789575]/25 bg-white/80 text-[#2f4230] shadow-[0_4px_14px_rgba(47,66,48,0.08)] active:scale-95 transition'
                    >
                        {openCategoryMenu ? <FaXmark size={18} /> : <FaBars size={17} />}
                    </button>
                </div>

                {openCategoryMenu && (
                    <nav
                        id='mobile-category-menu'
                        aria-label='All saree categories'
                        className='border-t border-[#789575]/20 bg-[#f7f8ec] px-3 py-3'
                    >
                        <p className='px-1 pb-2 text-[10px] font-bold uppercase tracking-[0.24em] text-[#5f7f5e]'>Shop by category</p>
                        <div className='grid grid-cols-2 gap-2'>
                            <Link
                                to='/categories'
                                className='flex min-h-11 min-w-0 items-center rounded-2xl bg-[#2f4230] px-3 py-3 text-sm font-bold leading-snug text-[#f7f8ec] [overflow-wrap:anywhere]'
                            >
                                All Categories
                            </Link>
                            {categories.map(cat => (
                                <Link
                                    key={cat._id}
                                    to={categoryUrl(cat)}
                                    className='flex min-h-11 min-w-0 items-center rounded-2xl border border-[#789575]/25 bg-white px-3 py-3 text-sm font-semibold leading-snug text-[#2f4230] [overflow-wrap:anywhere]'
                                >
                                    {cat.name}
                                </Link>
                            ))}
                            <Link to='/page/about-us' className='flex min-h-11 min-w-0 items-center rounded-2xl border border-[#789575]/25 bg-white px-3 py-3 text-sm font-semibold leading-snug text-[#2f4230]'>Our Story</Link>
                            <Link to='/page/contact-us' className='flex min-h-11 min-w-0 items-center rounded-2xl border border-[#789575]/25 bg-white px-3 py-3 text-sm font-semibold leading-snug text-[#2f4230]'>Contact</Link>
                        </div>
                    </nav>
                )}
            </div>

            {/* ════════════ DESKTOP HEADER ════════════ */}
            <div className='hidden lg:flex items-center min-h-[76px] container mx-auto px-4 gap-7'>
                {/* Logo */}
                <Link to="/" className='flex-shrink-0 flex items-center gap-2'>
                    {showLogo && (
                        <img
                            src={logoUrl}
                            alt={displaySiteName}
                            className='object-contain'
                            style={{ height: '48px', width: 'auto', maxWidth: '170px' }}
                        />
                    )}
                    {showTextName && (
                        <span><span className='block font-serif font-semibold text-[27px] leading-none tracking-tight text-[#1e2d20]'>{displaySiteName}</span><span className='block text-[9px] font-semibold tracking-[0.28em] uppercase text-[#5f7f5e] mt-1'>Timeless sarees, crafted with grace</span></span>
                    )}
                </Link>

                {/* Search — takes remaining space */}
                <div className='flex-1 max-w-xl'>
                    <Search />
                </div>

                {/* Right actions */}
                <div className='flex items-center gap-6 flex-shrink-0'>
                    {user?._id && <NotificationBell />}
                    {user?._id ? (
                        <div className='relative'>
                            <button type='button' aria-expanded={openUserMenu}
                                onClick={() => setOpenUserMenu(prev => !prev)}
                                className='flex select-none items-center gap-1 cursor-pointer'
                            >
                                <p>Account</p>
                                {openUserMenu ? <GoTriangleUp size={22} /> : <GoTriangleDown size={22} />}
                            </button>
                            {openUserMenu && (
                                <div className='absolute right-0 top-12 z-50'>
                                    <div className='bg-white rounded-xl p-4 min-w-52 shadow-xl border'>
                                        <UserMenu close={() => setOpenUserMenu(false)} />
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <button
                            onClick={() => navigate("/login")}
                            className='text-base font-medium px-3 py-1.5 rounded-lg hover:bg-gray-100 transition-colors'
                        >
                            Login
                        </button>
                    )}
                    <button
                        onClick={() => setOpenCartSection(true)}
                        className='ak-btn-primary flex items-center gap-2.5 px-5 py-2.5'
                    >
                        <FaBagShopping size={19} />
                        <div className='font-semibold text-sm leading-tight'>
                            {cartItem[0] ? (
                                <>
                                    <p>{totalQty} Items</p>
                                    <p>{DisplayPriceInRupees(totalPrice)}</p>
                                </>
                            ) : (
                                <p>My Bag</p>
                            )}
                        </div>
                    </button>
                </div>
            </div>

            <nav
                aria-label='Saree categories'
                className='hidden lg:flex container mx-auto px-4 pb-3 items-center gap-6 overflow-x-auto whitespace-nowrap scrollbar-none text-[13px] font-semibold text-stone-600'
            >
                <Link to='/' className='shrink-0 hover:text-[#5f7f5e] transition'>Home</Link>
                <Link to='/categories' className='shrink-0 hover:text-[#5f7f5e] transition'>All Categories</Link>
                {categories.map(cat => (
                    <Link
                        key={cat._id}
                        to={categoryUrl(cat)}
                        className='shrink-0 hover:text-[#5f7f5e] transition'
                    >
                        {cat.name}
                    </Link>
                ))}
                <Link to='/page/about-us' className='shrink-0 hover:text-[#5f7f5e] transition'>Our Story</Link>
                <Link to='/page/contact-us' className='shrink-0 hover:text-[#5f7f5e] transition'>Contact</Link>
            </nav>

            {openCartSection && (
                <DisplayCartItem close={() => setOpenCartSection(false)} />
            )}
        </header>
    )
}

export default Header
