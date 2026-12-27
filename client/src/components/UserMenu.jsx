import React from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Divider from './Divider'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { logout } from '../store/userSlice'
import toast from 'react-hot-toast'
import AxiosToastError from '../utils/AxiosToastError'
import { HiOutlineExternalLink } from "react-icons/hi"
import {
  MdDashboard, MdOutlineShoppingBag, MdOutlineCategory,
  MdOutlineUploadFile, MdOutlineInventory2, MdOutlineLocalOffer,
  MdOutlineDeliveryDining, MdOutlineImage, MdSettings
} from 'react-icons/md'
import { HiDocumentText } from 'react-icons/hi'
import { FiPackage, FiHeart, FiMapPin, FiLogOut, FiUser, FiRefreshCw } from 'react-icons/fi'
import { FaShieldAlt, FaBoxOpen, FaGift, FaRobot } from 'react-icons/fa'
import { MdAccountBalanceWallet } from 'react-icons/md'
import { GiDiamondTrophy } from 'react-icons/gi'
import isAdmin from '../utils/isAdmin'

const UserMenu = ({ close }) => {
  const user = useSelector((state) => state.user)
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const location = useLocation()

  const handleLogout = async () => {
    try {
      const response = await Axios({ ...SummaryApi.logout })
      if (response.data.success) {
        if (close) close()
        dispatch(logout())
        localStorage.clear()
        toast.success(response.data.message)
        navigate("/")
      }
    } catch (error) {
      AxiosToastError(error)
    }
  }

  const handleClose = () => { if (close) close() }

  const MenuItem = ({ to, icon: Icon, label, color = 'text-gray-600' }) => {
    const active = location.pathname === to ||
      (to === '/dashboard/customers' && location.pathname.startsWith('/dashboard/customer/'))
    return (
      <Link
        onClick={handleClose}
        to={to}
        aria-current={active ? 'page' : undefined}
        className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors group ${active ? 'bg-[#E5E8CE] text-[#2f4230] font-semibold' : 'hover:bg-[#f7f8ec] hover:text-[#2f4230]'}`}
      >
        <Icon size={16} className={active ? 'text-[#4f6b4e]' : `${color} group-hover:text-[#4f6b4e]`} />
        <span>{label}</span>
      </Link>
    )
  }

  return (
    <div className='min-w-[220px]'>
      {/* User info */}
      <div className='px-3 py-2'>
        <div className='font-bold text-gray-800'>My Account</div>
        <div className='text-sm flex items-center gap-2 mt-0.5'>
          <span className='max-w-52 text-ellipsis line-clamp-1 text-gray-500'>
            {user.name || user.mobile}
            {user.role === "ADMIN" && (
              <span className='ml-1 text-xs font-semibold text-[#4f6b4e] bg-[#E5E8CE] px-1.5 py-0.5 rounded-full'>Admin</span>
            )}
          </span>
          <Link onClick={handleClose} to={"/dashboard/profile"} className='text-gray-400 hover:text-gray-600'>
            <HiOutlineExternalLink size={15} />
          </Link>
        </div>
      </div>

      <Divider />

      {/* Admin Section */}
      {isAdmin(user.role) && (
        <>
          {[
            ['Catalog', [
              ['/dashboard/product', MdOutlineInventory2, 'Products', 'text-orange-400'],
              ['/dashboard/upload-product', MdOutlineUploadFile, 'Upload Product', 'text-orange-500'],
              ['/dashboard/category', MdOutlineCategory, 'Categories', 'text-green-500'],
              ['/dashboard/subcategory', MdOutlineCategory, 'Sub Categories', 'text-green-400'],
              ['/dashboard/banners', MdOutlineImage, 'Website Appearance', 'text-indigo-500'],
            ]],
            ['Orders', [
              ['/dashboard/admin-orders', MdOutlineShoppingBag, 'All Orders', 'text-blue-500'],
              ['/dashboard/admin-returns', FiRefreshCw, 'Returns', 'text-orange-500'],
              ['/dashboard/delivery-zones', MdOutlineDeliveryDining, 'Delivery Settings', 'text-teal-500'],
            ]],
            ['Growth', [
              ['/dashboard/admin-dashboard', MdDashboard, 'Analytics', 'text-purple-500'],
              ['/dashboard/customers', FiUser, 'Customers & Segments', 'text-[#789575]'],
              ['/dashboard/coupons', MdOutlineLocalOffer, 'Offers & Discounts', 'text-pink-500'],
              ['/dashboard/admin-bundles', FaBoxOpen, 'Upsell & Bundles', 'text-purple-500'],
              ['/dashboard/free-gifts', FaGift, 'Free Gifts', 'text-rose-500'],
              ['/dashboard/admin-loyalty', GiDiamondTrophy, 'Loyalty Points', 'text-yellow-500'],
            ]],
            ['Contact & Safety', [
              ['/dashboard/fraud-detection', FaShieldAlt, 'Fraud / RTO Protection', 'text-red-500'],
              ['/dashboard/audit-logs', HiDocumentText, 'Audit Log', 'text-[#789575]'],
              ['/dashboard/agent-router', FaRobot, 'AI Agent Hub', 'text-violet-500'],
            ]],
            ['Settings', [
              ['/dashboard/site-settings', MdSettings, 'Site Settings', 'text-gray-500'],
              ['/dashboard/policy-pages', HiDocumentText, 'Store Policies', 'text-indigo-400'],
            ]],
          ].map(([group, links]) => (
            <React.Fragment key={group}>
              <p className='px-3 pt-3 pb-1 text-[10px] font-bold text-[#789575] uppercase tracking-widest'>{group}</p>
              <div className='text-sm grid gap-0.5 px-1'>
                {links.map(([to, icon, label, color]) => (
                  <MenuItem key={to} to={to} icon={icon} label={label} color={color} />
                ))}
              </div>
            </React.Fragment>
          ))}
          <Divider />
        </>
      )}

      {/* Customer Section */}
      <p className='px-3 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-widest'>My Account</p>
      <div className='text-sm grid gap-0.5 px-1'>
        <MenuItem to="/dashboard/myorders" icon={FiPackage} label="My Orders" />
        <MenuItem to="/dashboard/my-returns" icon={FiRefreshCw} label="My Returns" color="text-orange-400" />
        <MenuItem to="/dashboard/bundles" icon={FaBoxOpen} label="Bundle Deals" color="text-purple-500" />
        <MenuItem to="/dashboard/wallet" icon={MdAccountBalanceWallet} label="My Wallet" color="text-green-500" />
        <MenuItem to="/dashboard/loyalty" icon={GiDiamondTrophy} label="Loyalty Points" color="text-yellow-500" />
        <MenuItem to="/dashboard/wishlist" icon={FiHeart} label="My Wishlist" color="text-red-400" />
        <MenuItem to="/dashboard/address" icon={FiMapPin} label="Saved Addresses" color="text-blue-400" />
        <button
          onClick={handleLogout}
          className='flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-red-50 hover:text-red-600 transition-colors text-left text-gray-600 w-full'
        >
          <FiLogOut size={16} className='text-red-400' />
          <span>Log Out</span>
        </button>
      </div>
    </div>
  )
}

export default UserMenu
