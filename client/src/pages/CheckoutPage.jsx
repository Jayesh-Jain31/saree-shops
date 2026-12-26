import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSelector } from 'react-redux'
import { PARTIAL_COD_ADVANCE, PARTIAL_COD_FEE, useDeliveryQuote, useMagicCheckout } from '../hooks/useMagicCheckout'
import { useGlobalContext } from '../provider/GlobalProvider'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'

const CheckoutPage = () => {
  const user = useSelector(state => state.user)
  const cartItems = useSelector(state => state.cartItem.cart)
  const { openMagicCheckout, opening } = useMagicCheckout()
  const { totalPrice = 0 } = useGlobalContext()
  const { deliveryCharge, deliveryKnown } = useDeliveryQuote(totalPrice)
  const orderTotal = totalPrice + (deliveryKnown ? deliveryCharge : 0)
  const codBalance = Math.max(0, orderTotal - PARTIAL_COD_ADVANCE + PARTIAL_COD_FEE)
  const startedRef = useRef(false)
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    const hasToken = (() => { try { return !!localStorage.getItem('accesstoken') } catch { return false } })()
    if (!user?._id && hasToken) {
      const timer = setTimeout(() => setChecked(true), 3500)
      return () => clearTimeout(timer)
    }
    setChecked(true)
  }, [user?._id])

  useEffect(() => {
    if (!checked || !user?._id || startedRef.current) return
    startedRef.current = true
    openMagicCheckout()
  }, [checked, openMagicCheckout, user?._id])

  if (checked && !user?._id) {
    return (
      <section className='ak-page min-h-[70vh] flex items-center justify-center px-4 py-16'>
        <div className='ak-card max-w-xl w-full text-center px-6 py-12 sm:px-10'>
          <p className='ak-eyebrow'>Akshara Collection</p>
          <h1 className='font-serif text-4xl font-semibold text-stone-950 mt-3'>Please login to checkout</h1>
          <p className='text-sm sm:text-base text-stone-600 leading-relaxed mt-4'>Login or create an account, then Partial COD checkout will open. Pay ₹199 now and the remaining balance on delivery.</p>
          <div className='flex flex-wrap justify-center gap-3 mt-7'>
            <Link to='/login' className='ak-btn-primary px-6 py-3 text-sm'>Login</Link>
            <Link to='/register' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Create Account</Link>
            <Link to='/categories' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Continue Shopping</Link>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className='ak-page min-h-[70vh] flex items-center justify-center px-4 py-16'>
      <div className='ak-card max-w-xl w-full text-center px-6 py-12 sm:px-10'>
        <p className='ak-eyebrow'>Akshara Collection</p>
        <h1 className='font-serif text-4xl font-semibold text-stone-950 mt-3'>Partial COD Checkout</h1>
        <p className='text-sm sm:text-base text-stone-600 leading-relaxed mt-4'>
          {cartItems.length === 0 && checked
            ? 'Your bag is empty. Add a saree first, then Partial COD checkout will open directly in Razorpay.'
            : deliveryKnown
              ? `Partial COD only: pay ${DisplayPriceInRupees(PARTIAL_COD_ADVANCE)} advance now and ${DisplayPriceInRupees(codBalance)} on delivery (including ${DisplayPriceInRupees(PARTIAL_COD_FEE)} COD fee${deliveryCharge ? ` and ${DisplayPriceInRupees(deliveryCharge)} delivery` : ' · Free delivery'}). Order total ${DisplayPriceInRupees(orderTotal)} excluding COD fee. Full COD is not available.`
              : `Partial COD only: pay ${DisplayPriceInRupees(PARTIAL_COD_ADVANCE)} advance now and ${DisplayPriceInRupees(codBalance)} plus any delivery charge for your PIN on delivery (including ${DisplayPriceInRupees(PARTIAL_COD_FEE)} COD fee). Items total ${DisplayPriceInRupees(totalPrice)} excluding delivery and COD fee. Full COD is not available.`}
        </p>
        <div className='flex flex-wrap justify-center gap-3 mt-7'>
          {cartItems.length > 0 ? (
            <button onClick={() => openMagicCheckout()} disabled={opening} className='ak-btn-primary px-6 py-3 text-sm disabled:opacity-70'>
              {opening ? 'Opening Razorpay...' : `Pay ${DisplayPriceInRupees(PARTIAL_COD_ADVANCE)} Advance`}
            </button>
          ) : (
            <Link to='/categories' className='ak-btn-primary px-6 py-3 text-sm'>Shop Sarees</Link>
          )}
          <Link to='/' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Go Home</Link>
        </div>
      </div>
    </section>
  )
}

export default CheckoutPage
