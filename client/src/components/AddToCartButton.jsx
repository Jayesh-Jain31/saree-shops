import React, { useEffect, useState } from 'react'
import { useGlobalContext } from '../provider/GlobalProvider'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import toast from 'react-hot-toast'
import AxiosToastError from '../utils/AxiosToastError'
import Loading from './Loading'
import { useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import { FaMinus, FaPlus } from 'react-icons/fa6'

const AddToCartButton = ({ data, compact = false, premium = false }) => {
  const { fetchCartItem, updateCartItem, deleteCartItem } = useGlobalContext()
  const [loading, setLoading] = useState(false)
  const cartItem = useSelector(state => state.cartItem.cart)
  const user = useSelector(state => state.user)
  const [isAvailableCart, setIsAvailableCart] = useState(false)
  const [qty, setQty] = useState(0)
  const [cartItemDetails, setCartItemsDetails] = useState()
  const [bounce, setBounce] = useState(false)
  const navigate = useNavigate()

  const maxStock = data?.stock ?? Infinity
  const atMaxStock = qty >= maxStock

  // Build a consistent variant key for matching cart items
  const variantName = data?.variant?.name || ''

  const handleADDTocart = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!user?._id) {
      toast('Please login to add items to cart', {
        icon: '🔒',
        style: { borderRadius: '10px', background: '#2f4230', color: '#f7f8ec' },
      })
      navigate(`/login?return=${encodeURIComponent(window.location.pathname)}`)
      return
    }
    try {
      setLoading(true)
      const payload = { productId: data?._id }
      if (variantName) {
        payload.variant = {
          name: variantName,
          price: data.variant?.price ?? null,
          image: data.variant?.image || ''
        }
      }
      const response = await Axios({
        ...SummaryApi.addTocart,
        data: payload
      })
      const { data: responseData } = response
      if (responseData.success) {
        const productImage = data?.variantImage || data?.variant?.image || (Array.isArray(data?.image) ? data.image[0] : data?.image)
        window.dispatchEvent(new CustomEvent('akshara:add-to-bag', {
          detail: { name: data?.name || 'Saree', image: productImage || '' }
        }))
        if (fetchCartItem) fetchCartItem()
      }
    } catch (error) {
      AxiosToastError(error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Match by productId AND variant name (or lack of variant)
    const checkingitem = cartItem.some(item => {
      const sameProduct = item.productId?._id === data._id
      const itemVariantName = item.variant?.name || ''
      const sameVariant = itemVariantName === variantName
      return sameProduct && sameVariant
    })
    setIsAvailableCart(checkingitem)
    const product = cartItem.find(item => {
      const sameProduct = item.productId?._id === data._id
      const itemVariantName = item.variant?.name || ''
      const sameVariant = itemVariantName === variantName
      return sameProduct && sameVariant
    })
    setQty(product?.quantity ?? 0)
    setCartItemsDetails(product)
  }, [data, cartItem])

  const triggerBounce = () => {
    setBounce(true)
    setTimeout(() => setBounce(false), 300)
  }

  const increaseQty = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (atMaxStock) {
      toast.error(`Only ${maxStock} in stock`, { icon: '⚠️' })
      return
    }
    triggerBounce()
    const response = await updateCartItem(cartItemDetails?._id, qty + 1)
    if (response.success) toast.success('Added')
  }

  const decreaseQty = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    triggerBounce()
    if (qty === 1) {
      deleteCartItem(cartItemDetails?._id)
    } else {
      const response = await updateCartItem(cartItemDetails?._id, qty - 1)
      if (response.success) toast.success('Removed')
    }
  }

  if (compact) {
    return (
      <div className="w-full" onClick={e => e.preventDefault()}>
        {isAvailableCart ? (
          <div className="flex items-center justify-between w-full border-2 border-primary rounded-xl overflow-hidden">
            <button
              onClick={decreaseQty}
              className="btn-primary w-8 h-8 flex items-center justify-center flex-shrink-0 active:scale-90 transition-transform"
            >
              <FaMinus size={10} />
            </button>
            <span
              key={qty}
              className={`flex-1 text-center font-bold text-primary text-sm select-none ${bounce ? 'scale-125' : 'scale-100'}`}
              style={{ transition: 'transform 0.15s ease' }}
            >
              {qty}
            </span>
            <button
              onClick={increaseQty}
              disabled={atMaxStock}
              className={`w-8 h-8 flex items-center justify-center flex-shrink-0 transition-all ${
                atMaxStock ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : 'btn-primary active:scale-90'
              }`}
            >
              <FaPlus size={10} />
            </button>
          </div>
        ) : (
          <button
            onClick={handleADDTocart}
            className="text-white bg-stone-900 w-full h-9 font-semibold rounded-full text-xs tracking-[0.08em] uppercase shadow-md hover:bg-rose-950 active:scale-95 transition-all duration-150"
          >
            {loading ? <Loading /> : 'Add'}
          </button>
        )}
      </div>
    )
  }

  if (premium) {
    return (
      <div className="w-full" onClick={e => e.preventDefault()}>
        {isAvailableCart ? (
          <div className="flex items-center justify-between w-full rounded-full border border-amber-200 bg-[#f7f8ec] p-1.5 shadow-sm">
            <button
              onClick={decreaseQty}
              className="w-11 h-11 rounded-full bg-white border border-amber-100 flex items-center justify-center flex-shrink-0 shadow-sm active:scale-90 transition-transform"
              aria-label="Decrease quantity"
            >
              <FaMinus size={12} />
            </button>
            <span className="min-w-0 flex-1 px-1 text-center text-sm sm:text-base font-semibold leading-tight text-stone-900 select-none">
              {qty} in your bag
            </span>
            <button
              onClick={increaseQty}
              disabled={atMaxStock}
              className={`w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0 shadow-sm active:scale-90 transition-all ${atMaxStock ? 'bg-stone-200 text-stone-400 cursor-not-allowed' : 'bg-stone-900 text-white'}`}
              aria-label="Increase quantity"
            >
              <FaPlus size={12} />
            </button>
          </div>
        ) : (
          <button
            onClick={handleADDTocart}
            className="w-full min-h-14 px-2 rounded-full bg-[#f7f8ec] text-[#2f4230] font-semibold tracking-[0.04em] text-sm leading-tight shadow-sm border border-[#789575]/60 hover:bg-[#E5E8CE] active:scale-[0.98] transition-all duration-200"
          >
            {loading ? <Loading /> : 'Add to Bag'}
          </button>
        )}
        {atMaxStock && isAvailableCart && (
          <p className="text-[11px] text-center text-amber-800 font-medium mt-2">Limited piece — maximum available quantity selected</p>
        )}
      </div>
    )
  }

  return (
    <div className="w-full" onClick={e => e.preventDefault()}>
      {isAvailableCart ? (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between w-full gap-1">
            <button
              onClick={decreaseQty}
              className="btn-primary w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 shadow active:scale-75 transition-transform duration-150"
            >
              <FaMinus size={11} />
            </button>
            <span
              key={qty}
              className={`flex-1 text-center font-bold text-primary text-base select-none transition-all ${bounce ? 'scale-125' : 'scale-100'}`}
              style={{ transition: 'transform 0.15s ease' }}
            >
              {qty}
            </span>
            <button
              onClick={increaseQty}
              disabled={atMaxStock}
              className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 shadow transition-all duration-150 ${
                atMaxStock ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : 'btn-primary active:scale-75'
              }`}
            >
              <FaPlus size={11} />
            </button>
          </div>
          {atMaxStock && (
            <p className="text-[9px] text-center text-red-500 font-bold uppercase tracking-wide leading-tight">
              Max stock reached
            </p>
          )}
        </div>
      ) : (
        <button
          onClick={handleADDTocart}
          className="border-2 border-amber-500 text-white bg-amber-500 w-full h-9 font-bold rounded-xl text-sm tracking-wide hover:bg-amber-600 hover:border-amber-600 active:scale-95 transition-all duration-150"
        >
          {loading ? <Loading /> : 'ADD'}
        </button>
      )}
    </div>
  )
}

export default AddToCartButton