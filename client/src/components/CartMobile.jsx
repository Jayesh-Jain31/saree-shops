import React, { useState } from 'react'
import { useGlobalContext } from '../provider/GlobalProvider'
import { FaCartShopping } from 'react-icons/fa6'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { FaCaretRight } from 'react-icons/fa'
import { useSelector } from 'react-redux'
import DisplayCartItem from './DisplayCartItem'

const CartMobileLink = () => {
  const { totalPrice, totalQty } = useGlobalContext()
  const cartItem = useSelector(state => state.cartItem.cart)
  const [openCart, setOpenCart] = useState(false)

  if (!cartItem[0]) return null

  return (
    <>
      {/* Spacer so page content isn't hidden behind the fixed bar */}
      <div className="h-[calc(5.5rem+env(safe-area-inset-bottom))] lg:hidden" />

      {/* Fixed floating cart bar — mobile only */}
      <div
        className="fixed bottom-0 left-0 right-0 z-50 px-3 pb-3 lg:hidden"
        style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
      >
        <button
          onClick={() => setOpenCart(true)}
          className="flex min-h-14 min-w-0 items-center justify-between gap-3 w-full bg-stone-950 text-white px-4 py-3 rounded-full border border-amber-200/50 shadow-2xl"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="p-2 rounded-xl" style={{ backgroundColor: '#4f6b4e' }}>
              <FaCartShopping size={16} />
            </div>
            <div className="text-xs leading-tight text-left">
              <p className="font-bold text-sm">{totalQty} {totalQty === 1 ? 'item' : 'items'}</p>
              <p className="opacity-90">{DisplayPriceInRupees(totalPrice)}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 font-bold text-sm">
            <span>View Bag</span>
            <FaCaretRight size={14} />
          </div>
        </button>
      </div>

      {openCart && <DisplayCartItem close={() => setOpenCart(false)} />}
    </>
  )
}

export default CartMobileLink
