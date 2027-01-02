import React, { useState, useEffect, useMemo } from 'react'
import { IoClose } from 'react-icons/io5'
import { Link, useNavigate } from 'react-router-dom'
import { useGlobalContext } from '../provider/GlobalProvider'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { FaShoppingBag, FaWallet } from 'react-icons/fa'
import { useSelector } from 'react-redux'
import AddToCartButton from './AddToCartButton'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import imageEmpty from '../assets/empty_cart.webp'
import toast from 'react-hot-toast'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { useDeliveryQuote, useMagicCheckout } from '../hooks/useMagicCheckout'
import AddAddress from './AddAddress'
import { valideURLConvert } from '../utils/valideURLConvert'

// Simple bag: items, wallet, bill, one Checkout button.
// Coupons are shown and applied only inside Razorpay checkout
// (all coupons, partial wallet ke saath bhi) — nothing coupon-
// related is shown here.
const DisplayCartItem = ({ close }) => {
  const { notDiscountTotalPrice, totalPrice, totalQty, bundleDiscount = 0, fetchCartItem } = useGlobalContext()
  const cartItem   = useSelector(state => state.cartItem.cart)
  const user       = useSelector(state => state.user)
  const navigate   = useNavigate()
  const { openMagicCheckout, opening } = useMagicCheckout()

  const [walletBalance, setWalletBalance] = useState(0)
  const [useWallet, setUseWallet]         = useState(true)
  const [bagPincode, setBagPincode]       = useState('')
  const [showAddressForm, setShowAddressForm] = useState(false)
  const [addressRefresh, setAddressRefresh]   = useState(0)
  const [suggestionPool, setSuggestionPool]   = useState([])
  const [addingId, setAddingId]               = useState(null)
  const [addedIds, setAddedIds]               = useState(() => new Set())

  const productSavings = Math.max(0, notDiscountTotalPrice - totalPrice - bundleDiscount)

  const { deliveryCharge, deliveryKnown, pincode, hasSavedAddress } = useDeliveryQuote(totalPrice, { pincodeOverride: bagPincode, refreshKey: addressRefresh })
  const payableAmount = Math.max(0, totalPrice) + (deliveryKnown ? deliveryCharge : 0)
  // Wallet adjusts against the full payable amount (items + delivery).
  // It needs a saved address so delivery is known; the server re-quotes
  // the real balance at checkout, this is only the bag display/cap.
  const walletApplied = useWallet && deliveryKnown ? Math.min(walletBalance, payableAmount) : 0
  const remainderAmount = Math.max(0, payableAmount - walletApplied)
  const walletCoversFull = deliveryKnown && payableAmount > 0 && walletApplied >= payableAmount

  useEffect(() => {
    let cancelled = false
    if (!user?._id) { setWalletBalance(0); return }
    Axios({ ...SummaryApi.getWallet })
      .then(res => { if (!cancelled && res.data.success) setWalletBalance(Math.max(0, Number(res.data.data?.balance) || 0)) })
      .catch(() => { if (!cancelled) setWalletBalance(0) })
    return () => { cancelled = true }
  }, [user?._id])

  // Suggested products: fetched once, filtered against the live bag so
  // anything already added disappears from the rail automatically.
  useEffect(() => {
    let cancelled = false
    Axios({ ...SummaryApi.getProduct, params: { page: 1, limit: 50 } })
      .then(res => { if (!cancelled && res.data.success) setSuggestionPool(res.data.data || []) })
      .catch(() => { if (!cancelled) setSuggestionPool([]) })
    return () => { cancelled = true }
  }, [])

  const cartProductIds = useMemo(
    () => new Set(cartItem.map(item => String(item?.productId?._id || ''))),
    [cartItem]
  )

  // "Added ✓" must follow the live bag: if the customer removes a
  // just-added suggestion, forget it so the card shows Add again.
  useEffect(() => {
    setAddedIds(prev => {
      const next = new Set([...prev].filter(id => cartProductIds.has(String(id))))
      return next.size === prev.size ? prev : next
    })
  }, [cartProductIds])

  const suggestions = useMemo(() => {
    const cartIds = cartProductIds
    const cartCategoryIds = new Set(
      cartItem.flatMap(item => (item?.productId?.category || []).map(c => String(c?._id || c)))
    )
    const inStock = (p) => {
      const variants = Array.isArray(p?.variants) ? p.variants : []
      if (variants.length > 0) return variants.some(v => (v?.stock ?? p?.stock ?? 0) > 0)
      return (p?.stock ?? 0) > 0
    }
    return suggestionPool
      .filter(p => p?._id && p.publish !== false && !cartIds.has(String(p._id)) && inStock(p))
      // Hide test-price products (e.g. the ₹5 Cotton) from suggestions.
      .filter(p => pricewithDiscount(p.price, p.discount) >= 99)
      .sort((a, b) => {
        const sameCat = (p) => (p.category || []).some(c => cartCategoryIds.has(String(c?._id || c))) ? 1 : 0
        return sameCat(b) - sameCat(a)
          || (b.reviewCount || 0) - (a.reviewCount || 0)
          || (b.avgRating || 0) - (a.avgRating || 0)
          || new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
      })
      .slice(0, 10)
  }, [suggestionPool, cartItem, cartProductIds])

  const handleAddSuggestion = async (product) => {
    const variants = Array.isArray(product?.variants) ? product.variants : []
    // Colour/size choice needed: open the product page, never guess a variant.
    if (variants.length > 1) {
      close()
      navigate(`/product/${valideURLConvert(product.name)}-${product._id}`)
      return
    }
    if (!user?._id) {
      toast('Please login to add items to cart')
      close()
      navigate('/login?return=/cart')
      return
    }
    try {
      setAddingId(product._id)
      const payload = { productId: product._id }
      const onlyVariant = variants[0]
      if (onlyVariant?.name) {
        payload.variant = { name: onlyVariant.name, price: onlyVariant.price ?? null, image: onlyVariant.image || '' }
      }
      const response = await Axios({ ...SummaryApi.addTocart, data: payload })
      if (response.data.success) {
        setAddedIds(prev => new Set(prev).add(product._id))
        toast.success('Added to bag')
        if (fetchCartItem) fetchCartItem()
      }
    } catch {
      toast.error('Could not add. Please try again.')
    } finally {
      setAddingId(null)
    }
  }

  const handleCheckout = async () => {
    if (!user?._id) { toast('Please Login'); navigate('/login?return=/cart'); return }
    // Wallet covers everything but there is no saved address yet:
    // collect the delivery address right here, then tap again.
    if (walletCoversFull && !hasSavedAddress) {
      setShowAddressForm(true)
      toast('Add your delivery address.')
      return
    }
    await openMagicCheckout({
      onBeforeOpen: close,
      useWallet: useWallet && deliveryKnown && walletBalance > 0,
      walletAmount: walletApplied,
      walletCoversFull,
      pincode: hasSavedAddress ? '' : bagPincode,
    })
  }

  return (
    <section className='fixed inset-0 bg-black/60 z-[90] backdrop-blur-sm' onClick={close}>
      <div className='bg-[#f7f8ec] w-full max-w-md h-dvh max-h-dvh ml-auto flex flex-col shadow-2xl border-l border-[#E5E8CE]' onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className='flex items-center justify-between px-5 py-4 border-b flex-shrink-0'>
          <div className='flex items-center gap-2.5'>
            <div className='w-11 h-11 rounded-full bg-[#2f4230] flex items-center justify-center'>
              <FaShoppingBag className='text-[#E5E8CE]' size={17} />
            </div>
            <div>
              <h2 className='font-serif font-semibold text-[#2f4230] text-2xl leading-tight'>Your Bag</h2>
              {cartItem.length > 0 && <p className='text-xs text-gray-500'>{totalQty} item{totalQty !== 1 ? 's' : ''}</p>}
            </div>
          </div>
          <button onClick={close} aria-label='Close bag' className='w-11 h-11 shrink-0 flex items-center justify-center rounded-full hover:bg-[#E5E8CE]/60 transition'>
            <IoClose size={20} className='text-gray-500' />
          </button>
        </div>

        {/* Body */}
        <div className='flex-1 min-h-0 overflow-y-auto overscroll-contain'>
          {cartItem.length > 0 ? (
            <div className='p-4 pb-6 space-y-3'>

              {/* Cart Items */}
              <div className='bg-white border border-[#E5E8CE] rounded-[1.5rem] overflow-hidden divide-y divide-[#E5E8CE]/60 shadow-sm'>
                {cartItem.map((item) => {
                  const basePrice = item?.variant?.price ?? item?.productId?.price ?? 0
                  const discountedPrice = pricewithDiscount(basePrice, item?.productId?.discount)
                  const variantName = item?.variant?.name || ''
                  return (
                    <div key={item?._id + 'cartItem'} className='flex items-center gap-3 p-3'>
                      <div className='w-16 h-16 min-w-16 rounded-xl overflow-hidden bg-[#f7f8ec] border border-[#E5E8CE] flex-shrink-0'>
                        <img src={item?.variant?.image || item?.productId?.image?.[0]} alt={item?.productId?.name} className='w-full h-full object-contain p-1' />
                      </div>
                      <div className='flex-1 min-w-0'>
                        <p className='text-sm font-medium text-gray-800 line-clamp-2 leading-tight'>
                          {item?.productId?.name}
                          {variantName && (
                            <span className="text-[10px] text-[#2f4230] bg-[#E5E8CE] px-1.5 py-0.5 rounded-full font-medium ml-1">{variantName}</span>
                          )}
                        </p>
                        <div className='flex items-center gap-1.5 mt-1'>
                          <p className='text-sm font-bold text-gray-900'>{DisplayPriceInRupees(discountedPrice)}</p>
                          {item?.productId?.discount > 0 && <p className='text-xs text-gray-400 line-through'>{DisplayPriceInRupees(basePrice)}</p>}
                        </div>
                      </div>
                      <div className='w-20 sm:w-24 shrink-0'>
                        <AddToCartButton data={{ ...item?.productId, variant: item?.variant, price: basePrice, stock: item?.productId?.stock }} />
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Suggested products — one tap to add, bag stays open */}
              {suggestions.length > 0 && (
                <div>
                  <p className='font-serif font-semibold text-[#2f4230] text-lg px-1 mb-2'>You may also like</p>
                  <div className='flex gap-3 overflow-x-auto pb-1 -mx-4 px-4 snap-x' style={{ scrollbarWidth: 'none' }}>
                    {suggestions.map(product => {
                      const variants = Array.isArray(product.variants) ? product.variants : []
                      const needsChoice = variants.length > 1
                      const basePrice = variants.length === 1 ? (variants[0].price ?? product.price) : product.price
                      const discountedPrice = pricewithDiscount(basePrice, product.discount)
                      const isAdded = addedIds.has(product._id) && cartProductIds.has(String(product._id))
                      return (
                        <div key={product._id} className='snap-start shrink-0 w-36 bg-white border border-[#E5E8CE] rounded-[1.25rem] overflow-hidden shadow-sm'>
                          <Link
                            to={`/product/${valideURLConvert(product.name)}-${product._id}`}
                            onClick={close}
                            className='block'
                          >
                            <div className='w-full h-36 bg-[#f7f8ec] overflow-hidden'>
                              <img src={product.image?.[0]} alt={product.name} loading='lazy' className='w-full h-full object-cover' />
                            </div>
                            <div className='px-2.5 pt-2'>
                              <p className='text-xs font-medium text-gray-800 line-clamp-2 leading-tight min-h-8'>{product.name}</p>
                              <div className='flex items-center gap-1.5 mt-1'>
                                <p className='text-sm font-bold text-gray-900'>{DisplayPriceInRupees(discountedPrice)}</p>
                                {product.discount > 0 && <p className='text-[11px] text-gray-400 line-through'>{DisplayPriceInRupees(basePrice)}</p>}
                              </div>
                            </div>
                          </Link>
                          <div className='p-2.5 pt-2'>
                            <button
                              onClick={() => handleAddSuggestion(product)}
                              disabled={addingId === product._id || isAdded}
                              className='w-full min-h-11 rounded-full bg-[#2f4230] text-[#E5E8CE] text-sm font-semibold active:scale-[0.97] transition disabled:opacity-70'
                            >
                              {isAdded ? 'Added ✓' : addingId === product._id ? 'Adding...' : needsChoice ? 'View' : 'Add'}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Wallet */}
              {walletBalance > 0 && (
                <div className='bg-white border border-[#E5E8CE] rounded-[1.5rem] p-4 shadow-sm'>
                  <label className='flex items-center justify-between gap-3 cursor-pointer min-h-11'>
                    <span className='flex items-center gap-2 text-sm font-semibold text-[#2f4230]'>
                      <FaWallet className='text-[#789575]' size={14} />
                      Use wallet balance
                    </span>
                    <span className='flex items-center gap-2'>
                      <span className='text-sm font-bold text-[#2f4230]'>{DisplayPriceInRupees(walletBalance)}</span>
                      <input
                        type='checkbox'
                        checked={useWallet}
                        onChange={e => setUseWallet(e.target.checked)}
                        className='w-5 h-5 accent-[#789575]'
                        aria-label='Use wallet balance'
                      />
                    </span>
                  </label>
                  {!hasSavedAddress && useWallet && (
                    <div className='mt-3'>
                      <label htmlFor='bag-pincode' className='text-xs font-medium text-gray-600'>Delivery pincode</label>
                      <input
                        id='bag-pincode'
                        type='text'
                        inputMode='numeric'
                        autoComplete='postal-code'
                        maxLength={6}
                        value={bagPincode}
                        onChange={e => setBagPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder='342005'
                        className='mt-1 w-full min-h-11 border border-[#789575]/40 bg-[#f7f8ec] rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#789575]'
                      />
                    </div>
                  )}
                  {showAddressForm && !hasSavedAddress && (
                    <div className='mt-3 border-t border-[#E5E8CE] pt-3'>
                      <p className='text-sm font-semibold text-[#2f4230] mb-2'>Delivery address</p>
                      <AddAddress
                        inline
                        defaultPincode={bagPincode}
                        close={() => {
                          setShowAddressForm(false)
                          setAddressRefresh(k => k + 1)
                          toast.success('Address saved.')
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Bill */}
              <div className='bg-white border border-[#E5E8CE] rounded-[1.5rem] p-5 space-y-2.5 shadow-sm'>
                <p className='font-bold text-gray-800 text-sm'>Bill Summary</p>
                <div className='space-y-2 text-sm'>
                  <div className='flex justify-between text-gray-600'>
                    <span>Items ({totalQty})</span>
                    <span>{DisplayPriceInRupees(notDiscountTotalPrice)}</span>
                  </div>
                  {productSavings > 0 && (
                    <div className='flex justify-between text-green-600'>
                      <span>Discount</span>
                      <span>- {DisplayPriceInRupees(productSavings)}</span>
                    </div>
                  )}
                  {bundleDiscount > 0 && (
                    <div className='flex justify-between text-green-700 font-medium'>
                      <span>Combo savings</span>
                      <span>- {DisplayPriceInRupees(bundleDiscount)}</span>
                    </div>
                  )}
                  <div className='flex justify-between text-gray-600'>
                    <span>Delivery{pincode ? ` (${pincode})` : ''}</span>
                    <span className='text-green-600 font-medium'>{deliveryKnown ? (deliveryCharge === 0 ? 'Free' : DisplayPriceInRupees(deliveryCharge)) : '—'}</span>
                  </div>
                  <div className='border-t border-gray-200 pt-2 flex justify-between font-bold text-gray-900'>
                    <span>Total</span>
                    <span>{DisplayPriceInRupees(payableAmount)}</span>
                  </div>
                  {walletApplied > 0 && (
                    <>
                      <div className='flex justify-between text-[#4f6b4e] font-medium'>
                        <span>Wallet used</span>
                        <span>- {DisplayPriceInRupees(walletApplied)}</span>
                      </div>
                      <div className='flex justify-between font-bold text-gray-900'>
                        <span>{walletCoversFull ? 'Paid by Wallet' : 'Remaining'}</span>
                        <span>{DisplayPriceInRupees(walletCoversFull ? walletApplied : remainderAmount)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

            </div>
          ) : (
            <div className='flex flex-col items-center justify-center h-full py-16 px-6'>
              <img src={imageEmpty} alt='Empty cart' className='w-48 object-contain mb-4 opacity-80' />
              <p className='font-serif text-3xl font-semibold text-[#2f4230] mb-1'>Your bag is empty</p>
              <Link onClick={close} to='/' className='ak-btn-primary px-7 py-3 font-semibold text-sm mt-4'>Shop Now</Link>
            </div>
          )}
        </div>

        {/* Footer */}
        {cartItem.length > 0 && (
          <div className='relative z-10 px-3 sm:px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-[#E5E8CE] bg-white flex-shrink-0 flex items-center gap-3'>
            <div className='shrink-0 min-w-0'>
              <p className='text-xs text-gray-500 leading-tight'>{walletApplied > 0 && !walletCoversFull ? 'Remaining' : 'Total'}</p>
              <p className='text-lg font-bold text-gray-900 leading-tight'>{DisplayPriceInRupees(walletApplied > 0 && !walletCoversFull ? remainderAmount : payableAmount)}</p>
            </div>
            <button
              onClick={handleCheckout}
              disabled={opening}
              className='flex-1 min-w-0 min-h-14 ak-btn-primary py-4 font-bold text-base flex items-center justify-center px-5 sm:px-6 active:scale-[0.98] disabled:opacity-70'
            >
              {opening ? 'Please wait...' : walletCoversFull ? 'Place Order' : 'Checkout'}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

export default DisplayCartItem
