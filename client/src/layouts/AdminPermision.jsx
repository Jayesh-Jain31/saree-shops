import React from 'react'
import { Link } from 'react-router-dom'
import { useSelector } from 'react-redux'
import isAdmin from '../utils/isAdmin'

const AdminPermision = ({ children }) => {
  const user = useSelector(state => state.user)
  const authChecked = user?.authChecked || !!user?._id

  if (!authChecked) {
    return (
      <div className='min-h-[50vh] flex flex-col items-center justify-center gap-3 px-4'>
        <div className='w-10 h-10 border-4 border-[#E5E8CE] border-t-[#789575] rounded-full animate-spin' />
        <p className='text-sm text-[#4f6b4e] font-medium'>Checking your account…</p>
      </div>
    )
  }

  if (!isAdmin(user.role)) {
    return (
      <div className='min-h-[50vh] flex items-center justify-center px-4 py-10'>
        <div className='bg-[#f7f8ec] border border-[#E5E8CE] rounded-2xl p-6 max-w-sm w-full text-center space-y-3'>
          <p className='text-3xl' aria-hidden='true'>🌿</p>
          <h1 className='font-bold text-[#2f4230]'>Admin area</h1>
          <p className='text-sm text-stone-600 leading-relaxed'>
            This page is only for the Akshara Collection admin. Your account does not have admin access.
          </p>
          <div className='flex gap-2 pt-1'>
            <Link to='/dashboard/profile' className='flex-1 border border-[#789575] text-[#4f6b4e] py-2.5 rounded-xl text-sm font-semibold hover:bg-[#E5E8CE] transition'>
              My account
            </Link>
            <Link to='/' className='flex-1 bg-[#4f6b4e] hover:bg-[#2f4230] text-white py-2.5 rounded-xl text-sm font-semibold transition'>
              Go to shop
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return <>{children}</>
}

export default AdminPermision
