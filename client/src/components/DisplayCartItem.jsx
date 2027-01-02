import React, { useState, useEffect } from 'react'
import { IoClose } from 'react-icons/io5'
import { Link, useNavigate } from 'react-router-dom'
import { useGlobalContext } from '../provider/GlobalProvider'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { FaShoppingBag, FaTag, FaShoppingCart, FaGift, FaWallet } from 'react-icons/fa'
import { useSelector } from 'react-redux'
import AddToCartButton from './AddToCartButton'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import imageEmpty from '../assets/empty_cart.webp'
import toast from 'react-hot-toast'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { COD_FEE, useDeliveryQuote, useMagicCheckout } from '../hooks/useMagicCheckout'
import AddAddress from './AddAddress'

const DisplayCartItem = ({ close }) => {
  const { notDiscountTotalPrice, totalPrice, totalQty, bundleDiscount = 0, bundleOffers = [] } = useGlobalContext()
  const cartItem   = useSelector(state => state.cartItem.cart)
  const user       = useSelector(state => state.user)
  const navigate   = useNavigate()
  const { openMagicCheckout, opening } = useMagicCheckout()

  const [giftProgress, setGiftProgress]   = useState(null)
  const [suggestions, setSuggestions]     = useState([])
  const [walletBalance, setWalletBalance] = useState(0)
  const [useWallet, setUseWallet]         = useState(true)
  const [bagPincode, setBagPincode]       = useState('')
  const [showAddressForm, setShowAddressForm] = useState(false)
  const [addressRefresh, setAddressRefresh]   = useState(0)
  const [coupons, setCoupons]                 = useState([])
  const [couponsLoading, setCouponsLoading]   = useState(false)
  const [selectedCoupon, setSelectedCoupon]   = useState(null)
  const [manualCouponCode, setManualCouponCode] = useState('')
  const [couponError, setCouponError]         = useState('')

  const productSavings = Math.max(0, notDiscountTotalPrice - totalPrice - bundleDiscount)
  const savings = productSavings + bundleDiscount + (selectedCoupon && !useWallet ? Math.max(0, Number(selectedCoupon.discount) || 0) : 0)

  const { deliveryCharge, deliveryKnown, pincode, hasSavedAddress } = useDeliveryQuote(totalPrice, { pincodeOverride: bagPincode, refreshKey: addressRefresh })
  // Coupon selected in the bag (all coupons listed below). Discount is
  // quoted server-side for this bag; checkout re-quotes it before
  // creating the Razorpay order. Coupon and wallet never combine:
  // applying a coupon turns wallet off, turning wallet on removes it.
  const couponDiscount = selectedCoupon && !useWallet ? Math.max(0, Number(selectedCoupon.discount) || 0) : 0
  const payableAmount = Math.max(0, Math.max(0, totalPrice) - couponDiscount) + (deliveryKnown ? deliveryCharge : 0)
  // Wallet adjusts against the full payable amount (items + delivery).
  // It needs a saved address so delivery is known; the server re-quotes
  // the real balance at checkout, this is only the bag display/cap.
  const walletApplied = useWallet && deliveryKnown ? Math.min(walletBalance, payableAmount) : 0
  const remainderAmount = Math.max(0, payableAmount - walletApplied)
  const walletCoversFull = deliveryKnown && payableAmount > 0 && walletApplied >= payableAmount
  const codBalance = remainderAmount + COD_FEE

  useEffect(() => {
    let cancelled = false
    if (!user?._id) { setWalletBalance(0); return }
    Axios({ ...SummaryApi.getWallet })
      .then(res => { if (!cancelled && res.data.success) setWalletBalance(Math.max(0, Number(res.data.data?.balance) || 0)) })
      .catch(() => { if (!cancelled) setWalletBalance(0) })
    return () => { cancelled = true }
  }, [user?._id])

  // Fetch free gift progress whenever cart total changes
  useEffect(() => {
    const fetchProgress = async () => {
      try {
        const res = await Axios({ ...SummaryApi.getFreeGiftProgress, params: { cartAmount: totalPrice } })
        setGiftProgress(res.data.data || null)
      } catch { setGiftProgress(null) }
    }
    fetchProgress()
  }, [totalPrice])

  // Upsell / cross-sell: sarees not already in the bag
  useEffect(() => {
    let cancelled = false
    Axios({ ...SummaryApi.getProduct, params: { page: 1, limit: 12 } })
      .then(res => {
        if (cancelled || !res.data.success) return
        const inBag = new Set(cartItem.map(i => String(i?.productId?._id || i?.productId || '')))
        setSuggestions((res.data.data || [])
          .filter(p => p?.image?.[0] && !inBag.has(String(p._id)) && Number(p.stock) !== 0)
          .slice(0, 3))
      })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartItem.length])

  const cartSignature = cartItem.map(i => `${i?.productId?._id || i?.productId}:${i?.variant?.name || ''}:${i?.quantity || 1}`).join('|')
  const checkoutItems = cartItem.map(i => ({ productId: i?.productId?._id || i?.productId, variant: { name: i?.variant?.name || '' }, quantity: i?.quantity || 1 }))

  // All coupons, always visible in the bag (mobile-first) — the
  // customer never has to depend on the Razorpay popup coupon section.
  useEffect(() => {
    let cancelled = false
    if (!cartItem.length) { setCoupons([]); return }
    setCouponsLoading(true)
    const request = user?._id
      ? Axios({ ...SummaryApi.getBagCoupons, data: { list_items: checkoutItems, pincode: pincode || (bagPincode.length === 6 ? bagPincode : '') } })
      : Axios({ ...SummaryApi.getActiveCoupons })
    request
      .then(res => {
        if (cancelled || !res.data.success) return
        const list = (res.data.data || []).map(coupon => user?._id ? coupon : {
          ...coupon,
          summary: coupon.discountType === 'free_shipping' ? 'Free shipping'
            : coupon.discountType === 'flat' ? `${DisplayPriceInRupees(coupon.discountValue)} off`
            : `${coupon.discountValue}% off${coupon.discountType === 'first_order' ? ' your first order' : ''}`,
          terms: [
            ...(coupon.discountType === 'first_order' ? ['First order only'] : []),
            ...(coupon.minOrderAmount > 0 ? [`Minimum order ${DisplayPriceInRupees(coupon.minOrderAmount)}`] : []),
            ...(coupon.maxDiscount > 0 ? [`Up to ${DisplayPriceInRupees(coupon.maxDiscount)} off`] : []),
          ],
          eligible: false, discount: 0, reason: 'Login to apply this coupon',
        })
        setCoupons(list)
      })
      .catch(() => { if (!cancelled) setCoupons([]) })
      .finally(() => { if (!cancelled) setCouponsLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id, cartSignature, pincode, bagPincode.length === 6 ? bagPincode : ''])

  // Keep the applied coupon honest when the bag/PIN changes: refresh
  // its discount, or remove it with the reason if it no longer applies.
  useEffect(() => {
    if (!selectedCoupon || !coupons.length) return
    const fresh = coupons.find(coupon => coupon.code === selectedCoupon.code)
    if (!fresh) return
    if (!fresh.eligible) {
      setSelectedCoupon(null)
      setCouponError(`${fresh.code} removed: ${fresh.reason || 'not applicable to this order'}`)
    } else if (fresh.discount !== selectedCoupon.discount) {
      setSelectedCoupon(fresh)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupons])

  const applyCoupon = (coupon) => {
    if (!user?._id) { toast('Please Login to apply a coupon'); navigate('/login?return=/cart'); return }
    if (!coupon?.eligible) { setCouponError(coupon?.reason || 'This coupon is not applicable to this order'); return }
    // One tap: wallet off + coupon on (they cannot combine).
    setUseWallet(false)
    setSelectedCoupon(coupon)
    setCouponError('')
    setManualCouponCode('')
    toast.success(coupon.discount > 0
      ? `${coupon.code} applied — ${DisplayPriceInRupees(coupon.discount)} off`
      : `${coupon.code} applied`)
  }

  const applyManualCoupon = async () => {
    const code = manualCouponCode.trim().toUpperCase()
    if (!code) { setCouponError('Enter a coupon code'); return }
    const listed = coupons.find(coupon => coupon.code === code)
    if (listed) { applyCoupon(listed); return }
    if (!user?._id) { toast('Please Login to apply a coupon'); navigate('/login?return=/cart'); return }
    try {
      const res = await Axios({ ...SummaryApi.validateCoupon, data: { code, list_items: checkoutItems, pincode: pincode || (bagPincode.length === 6 ? bagPincode : '') } })
      if (res.data.success && res.data.data) {
        setCoupons(prev => [res.data.data, ...prev.filter(coupon => coupon.code !== res.data.data.code)])
        applyCoupon(res.data.data)
      } else setCouponError(res.data.message || 'Invalid coupon code')
    } catch (error) {
      setCouponError(error?.response?.data?.message || 'Invalid coupon code')
    }
  }

  const handleCheckout = async () => {
    if (!user?._id) { toast('Please Login'); navigate('/login?return=/cart'); return }
    // Wallet covers everything but there is no saved address yet:
    // collect the full delivery address right here in the bag, then
    // the customer taps Place Order again — wallet selection stays.
    if (walletCoversFull && !hasSavedAddress) {
      setShowAddressForm(true)
      toast('Wallet covers your full order. Add your delivery address to place it.')
      return
    }
    await openMagicCheckout({
      onBeforeOpen: close,
      useWallet: !selectedCoupon && useWallet && deliveryKnown && walletBalance > 0,
      walletAmount: walletApplied,
      walletCoversFull,
      couponCode: selectedCoupon?.code || '',
      pincode: hasSavedAddress ? '' : bagPincode,
    })
  }

  return (
    <section className='fixed inset-0 bg-black/60 z-50 backdrop-blur-sm' onClick={close}>
      <div className='bg-[#f7f8ec] w-full max-w-md h-dvh max-h-dvh ml-auto flex flex-col shadow-2xl border-l border-amber-100' onClick={e => e.stopPropagation()}>

        {/* ── Header ── */}
        <div className='flex items-center justify-between px-5 py-4 border-b flex-shrink-0'>
          <div className='flex items-center gap-2.5'>
            <div className='w-11 h-11 rounded-full bg-rose-950 flex items-center justify-center'>
              <FaShoppingBag className='text-amber-100' size={17} />
            </div>
            <div>
              <h2 className='font-serif font-semibold text-stone-950 text-2xl leading-tight'>Your Bag</h2>
              {cartItem.length > 0 && <p className='text-xs text-gray-500'>{totalQty} item{totalQty !== 1 ? 's' : ''}</p>}
            </div>
          </div>
          <button onClick={close} aria-label='Close bag' className='w-11 h-11 shrink-0 flex items-center justify-center rounded-full hover:bg-gray-100 transition'>
            <IoClose size={20} className='text-gray-500' />
          </button>
        </div>

        {/* ── Body ── */}
        <div className='flex-1 overflow-y-auto'>
          {cartItem.length > 0 ? (
            <div className='p-4 space-y-3'>

              {/* Free Gift Progress Bar */}
              {giftProgress && (
                <div className={`rounded-xl overflow-hidden border ${giftProgress.isQualified ? 'border-rose-200 bg-gradient-to-r from-rose-50 to-pink-50' : 'border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50'}`}>
                  {giftProgress.isQualified ? (
                    /* Unlocked state */
                    <div className='p-3'>
                      <div className='flex items-center gap-2 mb-2'>
                        <FaGift className='text-rose-500 flex-shrink-0' size={14} />
                        <p className='text-xs font-bold text-rose-700 leading-tight'>🎉 Free Gift Unlocked!</p>
                      </div>
                      <div className='flex items-center gap-2.5'>
                        {giftProgress.productId?.image?.[0] && (
                          <div className='w-10 h-10 rounded-lg bg-white border border-rose-100 overflow-hidden flex-shrink-0'>
                            <img src={giftProgress.productId.image[0]} alt={giftProgress.productId.name} className='w-full h-full object-contain p-0.5' />
                          </div>
                        )}
                        <div className='flex-1 min-w-0'>
                          <p className='text-xs font-semibold text-gray-800 line-clamp-1'>{giftProgress.productId?.name}</p>
                          <p className='text-[10px] text-rose-500 font-medium mt-0.5'>Added to your order for free!</p>
                        </div>
                        <span className='flex-shrink-0 text-sm font-bold text-rose-600 bg-white border border-rose-200 px-2 py-0.5 rounded-lg'>FREE</span>
                      </div>
                      {/* Full progress bar */}
                      <div className='mt-2.5 h-1.5 bg-rose-100 rounded-full overflow-hidden'>
                        <div className='h-full bg-rose-500 rounded-full w-full transition-all duration-500' />
                      </div>
                    </div>
                  ) : (
                    /* Not yet unlocked — show progress toward threshold */
                    <div className='p-3'>
                      <div className='flex items-center gap-2 mb-2'>
                        <FaGift className='text-orange-400 flex-shrink-0' size={13} />
                        <p className='text-xs font-semibold text-orange-700 leading-tight'>
                          Add <span className='font-bold text-orange-800'>{DisplayPriceInRupees(giftProgress.shortfall)}</span> more to get a free gift!
                        </p>
                      </div>
                      {/* Progress bar track */}
                      <div className='h-2 bg-orange-100 rounded-full overflow-hidden'>
                        <div
                          className='h-full bg-gradient-to-r from-orange-400 to-rose-500 rounded-full transition-all duration-500'
                          style={{ width: `${giftProgress.progress}%` }}
                        />
                      </div>
                      <div className='flex items-center gap-2 mt-2'>
                        {giftProgress.productId?.image?.[0] && (
                          <div className='w-8 h-8 rounded-lg bg-white border border-orange-100 overflow-hidden flex-shrink-0 opacity-60'>
                            <img src={giftProgress.productId.image[0]} alt={giftProgress.productId.name} className='w-full h-full object-contain p-0.5' />
                          </div>
                        )}
                        <p className='text-[10px] text-orange-600 line-clamp-1 flex-1'>
                          {giftProgress.productId?.name} · <span className='font-semibold'>₹0 after ₹{(giftProgress.minOrderAmount || 0).toLocaleString('en-IN')}</span>
                        </p>
                        <span className='flex-shrink-0 text-[10px] font-bold text-orange-500'>{giftProgress.progress}%</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Savings Banner */}
              {savings > 0 && (
                <div className='flex items-center justify-between bg-green-50 border border-green-200 rounded-xl px-4 py-2.5'>
                  <div className='flex items-center gap-2'>
                    <FaTag className='text-green-600' size={13} />
                    <p className='text-sm font-semibold text-green-700'>Your Savings</p>
                  </div>
                  <p className='text-sm font-bold text-green-700'>{DisplayPriceInRupees(savings)}</p>
                </div>
              )}

              {/* Cart Items */}
              <div className='bg-white border border-amber-100 rounded-[1.5rem] overflow-hidden divide-y divide-amber-50 shadow-sm'>
                {cartItem.map((item) => {
                  const basePrice = item?.variant?.price ?? item?.productId?.price ?? 0
                  const discountedPrice = pricewithDiscount(basePrice, item?.productId?.discount)
                  const variantName = item?.variant?.name || ''
                  return (
                    <div key={item?._id + 'cartItem'} className='flex items-center gap-3 p-3'>
                      <div className='w-16 h-16 min-w-16 rounded-xl overflow-hidden bg-gray-50 border flex-shrink-0'>
                        <img src={item?.variant?.image || item?.productId?.image?.[0]} alt={item?.productId?.name} className='w-full h-full object-contain p-1' />
                      </div>
                      <div className='flex-1 min-w-0'>
                        <p className='text-sm font-medium text-gray-800 line-clamp-2 leading-tight'>
                          {item?.productId?.name}
                          {variantName && (
                            <span className="text-[10px] text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-full font-medium ml-1">{variantName}</span>
                          )}
                          {item?.bundleName && (
                            <span className="text-[10px] text-[#2f4230] bg-[#E5E8CE] px-1.5 py-0.5 rounded-full font-semibold ml-1">
                              Combo · {item.bundleName}
                            </span>
                          )}
                        </p>
                        {item?.productId?.unit && !variantName && <p className='text-xs text-gray-400 mt-0.5'>{item?.productId?.unit}</p>}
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

              {/* Upsell / cross-sell suggestions */}
              {suggestions.length > 0 && (
                <div className='bg-white border border-[#E5E8CE] rounded-[1.5rem] p-4 shadow-sm'>
                  <p className='font-serif font-semibold text-[#2f4230]'>Complete your look</p>
                  <p className='text-xs text-gray-500 mb-3'>Customers also add these sarees</p>
                  <div className='space-y-3'>
                    {suggestions.map(product => (
                      <div key={product._id} className='flex items-center gap-3'>
                        <div className='w-14 h-[4.5rem] min-w-14 overflow-hidden rounded-xl border border-[#E5E8CE] bg-[#f7f8ec]'>
                          <img src={String(product.image[0]).replace(/^http:\/\//i, 'https://')} alt={product.name} className='h-full w-full object-cover' />
                        </div>
                        <div className='flex-1 min-w-0'>
                          <p className='text-sm font-medium text-gray-800 line-clamp-2 leading-tight'>{product.name}</p>
                          <p className='text-sm font-bold text-[#2f4230] mt-0.5'>{DisplayPriceInRupees(pricewithDiscount(product.price, product.discount))}</p>
                        </div>
                        <div className='w-20 sm:w-24 shrink-0'>
                          <AddToCartButton data={product} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Wallet */}
              {walletBalance > 0 && (
                <div className='bg-white border border-[#E5E8CE] rounded-[1.5rem] p-4 shadow-sm'>
                  <label className='flex items-center justify-between gap-3 cursor-pointer'>
                    <span className='flex items-center gap-2 text-sm font-semibold text-[#2f4230]'>
                      <FaWallet className='text-[#789575]' size={14} />
                      Use wallet balance
                    </span>
                    <span className='flex items-center gap-2'>
                      <span className='text-sm font-bold text-[#2f4230]'>{DisplayPriceInRupees(walletBalance)}</span>
                      <input
                        type='checkbox'
                        checked={useWallet}
                        onChange={e => {
                          setUseWallet(e.target.checked)
                          if (e.target.checked && selectedCoupon) {
                            setSelectedCoupon(null)
                            toast('Coupon removed — wallet and coupon cannot be used together')
                          }
                        }}
                        className='w-5 h-5 accent-[#789575]'
                        aria-label='Use wallet balance'
                      />
                    </span>
                  </label>
                  <p className='text-xs text-gray-500 mt-1.5'>
                    {!deliveryKnown
                      ? 'Enter your delivery pincode to use wallet balance.'
                      : walletCoversFull
                        ? hasSavedAddress
                          ? 'Wallet covers the full amount — order will be placed without online payment.'
                          : 'Wallet covers the full amount. Add your delivery address below to place the order — no online payment needed.'
                        : useWallet
                          ? `${DisplayPriceInRupees(walletApplied)} will be adjusted from wallet. Pay the remaining ${DisplayPriceInRupees(remainderAmount)} online or Cash on Delivery.`
                          : 'Wallet will not be used for this order.'}
                  </p>
                  {useWallet && walletBalance > 0 && (
                    <p className='text-xs text-gray-400 mt-1'>Coupon and wallet cannot be used together. Tap Apply on a coupon below and wallet will turn off automatically.</p>
                  )}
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
                        placeholder='e.g. 342005'
                        className='mt-1 w-full border border-[#789575]/40 bg-[#f7f8ec] rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#789575]'
                      />
                      {bagPincode.length === 6 && deliveryKnown && (
                        <p className='text-xs text-[#4f6b4e] mt-1.5'>Delivery to {pincode}: {deliveryCharge === 0 ? 'Free' : DisplayPriceInRupees(deliveryCharge)}</p>
                      )}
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
                          toast.success('Address saved. Tap Place Order to confirm.')
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Coupons — all coupons, always visible in the bag so
                  mobile customers never depend on the Razorpay popup
                  coupon section. Ineligible coupons stay visible,
                  greyed, with the reason. */}
              <div className='bg-white border border-[#E5E8CE] rounded-[1.5rem] p-4 shadow-sm'>
                <div className='flex items-center gap-2'>
                  <FaTag className='text-[#789575]' size={14} />
                  <p className='font-serif font-semibold text-[#2f4230]'>Coupons</p>
                  {selectedCoupon && (
                    <span className='text-[10px] font-bold text-[#2f4230] bg-[#E5E8CE] px-2 py-0.5 rounded-full'>{selectedCoupon.code} applied</span>
                  )}
                </div>
                {useWallet && walletBalance > 0 && !selectedCoupon && (
                  <p className='text-xs text-gray-500 mt-1.5'>Wallet is on. Tap Apply on a coupon and wallet will turn off — coupon and wallet cannot be used together.</p>
                )}
                <div className='flex gap-2 mt-3'>
                  <input
                    type='text'
                    value={manualCouponCode}
                    onChange={e => { setManualCouponCode(e.target.value.toUpperCase()); setCouponError('') }}
                    onKeyDown={e => { if (e.key === 'Enter') applyManualCoupon() }}
                    placeholder='Enter coupon code'
                    autoCapitalize='characters'
                    autoCorrect='off'
                    className='flex-1 min-w-0 min-h-11 border border-[#789575]/40 bg-[#f7f8ec] rounded-xl px-3 py-2.5 text-sm uppercase outline-none focus:border-[#789575]'
                    aria-label='Enter coupon code'
                  />
                  <button
                    type='button'
                    onClick={applyManualCoupon}
                    className='shrink-0 min-h-11 px-5 rounded-xl bg-[#789575] text-white text-sm font-bold active:scale-[0.98]'
                  >
                    Apply
                  </button>
                </div>
                {couponError && <p className='text-xs text-red-600 mt-2'>{couponError}</p>}
                <div className='space-y-2.5 mt-3'>
                  {couponsLoading && coupons.length === 0 && (
                    <p className='text-xs text-gray-500'>Loading coupons...</p>
                  )}
                  {!couponsLoading && coupons.length === 0 && (
                    <p className='text-xs text-gray-500'>No coupons available right now. Enter a code above if you have one.</p>
                  )}
                  {coupons.map(coupon => {
                    const isApplied = selectedCoupon?.code === coupon.code
                    return (
                      <div
                        key={coupon.code}
                        className={`rounded-xl border p-3 ${isApplied ? 'border-[#789575] bg-[#E5E8CE]/60' : 'border-[#E5E8CE] bg-[#f7f8ec]'} ${!coupon.eligible && !isApplied ? 'opacity-60' : ''}`}
                      >
                        <div className='flex items-start justify-between gap-3'>
                          <div className='min-w-0'>
                            <p className='text-sm font-bold tracking-wide text-[#2f4230]'>{coupon.code}</p>
                            <p className='text-sm font-semibold text-gray-800 mt-0.5'>{coupon.summary}</p>
                            {coupon.terms?.length > 0 && (
                              <p className='text-[11px] text-gray-500 mt-1 leading-relaxed'>{coupon.terms.join(' · ')}</p>
                            )}
                            {coupon.eligible && coupon.discount > 0 && (
                              <p className='text-xs font-bold text-green-700 mt-1'>You save {DisplayPriceInRupees(coupon.discount)}</p>
                            )}
                            {coupon.eligible && coupon.freeShipping && coupon.discount <= 0 && (
                              <p className='text-xs font-bold text-green-700 mt-1'>Free shipping will apply at checkout</p>
                            )}
                            {!coupon.eligible && coupon.reason && (
                              <p className='text-xs font-medium text-gray-500 mt-1'>{coupon.reason}</p>
                            )}
                          </div>
                          {isApplied ? (
                            <button
                              type='button'
                              onClick={() => { setSelectedCoupon(null); setCouponError('') }}
                              className='shrink-0 min-h-11 px-4 rounded-xl border border-[#789575] text-[#2f4230] text-sm font-bold bg-white active:scale-[0.98]'
                            >
                              Remove
                            </button>
                          ) : (
                            <button
                              type='button'
                              disabled={!coupon.eligible && Boolean(user?._id)}
                              onClick={() => applyCoupon(coupon)}
                              className='shrink-0 min-h-11 px-4 rounded-xl bg-[#789575] text-white text-sm font-bold active:scale-[0.98] disabled:bg-gray-300 disabled:text-gray-500'
                            >
                              Apply
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* ── Bill Summary ── */}
              <div className='bg-white border border-amber-100 rounded-[1.5rem] p-5 space-y-2.5 shadow-sm'>
                <p className='font-bold text-gray-800 text-sm'>Bill Summary</p>
                <div className='space-y-2 text-sm'>
                  <div className='flex justify-between text-gray-600'>
                    <span>Items ({totalQty})</span>
                    <span>{DisplayPriceInRupees(notDiscountTotalPrice)}</span>
                  </div>
                  {productSavings > 0 && (
                    <div className='flex justify-between text-green-600'>
                      <span>Product Discount</span>
                      <span>- {DisplayPriceInRupees(productSavings)}</span>
                    </div>
                  )}
                  {bundleDiscount > 0 && (
                    <div className='flex justify-between text-green-700 font-medium'>
                      <span>
                        Combo savings{bundleOffers.length ? ` (${bundleOffers.map(offer => offer.name).filter(Boolean).join(', ')})` : ''}
                      </span>
                      <span>- {DisplayPriceInRupees(bundleDiscount)}</span>
                    </div>
                  )}
                  {selectedCoupon && couponDiscount > 0 && (
                    <div className='flex justify-between text-green-700 font-medium'>
                      <span>Coupon ({selectedCoupon.code})</span>
                      <span>- {DisplayPriceInRupees(couponDiscount)}</span>
                    </div>
                  )}
                  <div className='flex justify-between text-gray-600'>
                    <span>Delivery{pincode ? ` (${pincode})` : ''}</span>
                    <span className='text-green-600 font-medium'>{deliveryKnown ? (deliveryCharge === 0 ? 'Free' : DisplayPriceInRupees(deliveryCharge)) : 'Calculated at checkout'}</span>
                  </div>
                  <div className='border-t border-gray-200 pt-2 flex justify-between font-bold text-gray-900'>
                    <span>{deliveryKnown ? 'Order Total' : 'Items Total'}</span>
                    <span>{DisplayPriceInRupees(payableAmount)}</span>
                  </div>
                  {walletApplied > 0 && (
                    <>
                      <div className='flex justify-between text-[#4f6b4e] font-medium'>
                        <span>Wallet used</span>
                        <span>- {DisplayPriceInRupees(walletApplied)}</span>
                      </div>
                      <div className='flex justify-between font-bold text-gray-900'>
                        <span>{walletCoversFull ? 'Paid by Wallet' : 'Remaining to Pay'}</span>
                        <span>{DisplayPriceInRupees(walletCoversFull ? walletApplied : remainderAmount)}</span>
                      </div>
                    </>
                  )}
                  <div className='rounded-xl bg-[#E5E8CE] border border-[#789575]/30 px-3 py-2.5 text-[#2f4230]'>
                    {walletCoversFull ? (
                      <>
                        <p className='font-bold'>Paid fully by wallet</p>
                        <p>No online payment or COD needed. Tap Place Order to confirm.</p>
                      </>
                    ) : (
                      <>
                        <p className='font-bold'>{walletApplied > 0 ? 'Pay remaining online or Cash on Delivery' : 'Pay online or Cash on Delivery'}</p>
                        <p>Online: {DisplayPriceInRupees(remainderAmount)}{deliveryKnown ? '' : ' + delivery'}</p>
                        <p>COD: {DisplayPriceInRupees(codBalance)}{deliveryKnown ? '' : ' + delivery'} on delivery</p>
                        <p className='text-xs mt-1'>COD amount includes {DisplayPriceInRupees(COD_FEE)} COD fee{deliveryKnown ? (deliveryCharge ? ` and ${DisplayPriceInRupees(deliveryCharge)} delivery` : ' · Free delivery') : '. Delivery charge for your PIN, if applicable, is calculated at checkout'}.</p>
                      </>
                    )}
                  </div>
                </div>
              </div>

            </div>
          ) : (
            <div className='flex flex-col items-center justify-center h-full py-16 px-6'>
              <img src={imageEmpty} alt='Empty cart' className='w-48 object-contain mb-4 opacity-80' />
              <p className='font-serif text-3xl font-semibold text-stone-950 mb-1'>Your bag is empty</p>
              <p className='text-stone-500 text-sm text-center mb-6'>Add a saree you love to get started.</p>
              <Link onClick={close} to='/' className='ak-btn-primary px-7 py-3 font-semibold text-sm'>Shop Now</Link>
            </div>
          )}
        </div>

        {/* ── Footer: Checkout Button ── */}
        {cartItem.length > 0 && (
          <div className='px-3 sm:px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t bg-white flex-shrink-0'>
            <button
              onClick={handleCheckout}
              disabled={opening}
              className='w-full min-w-0 ak-btn-primary py-4 font-bold text-base flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 sm:px-6 active:scale-[0.98] disabled:opacity-70'
            >
              <div className='min-w-0 text-left'>
                <p className='text-base font-bold'>{DisplayPriceInRupees(walletCoversFull ? walletApplied : remainderAmount)}{deliveryKnown ? '' : ' + delivery'}</p>
                <p className='text-xs opacity-80'>{walletCoversFull ? 'Paid by Wallet' : selectedCoupon ? `Coupon ${selectedCoupon.code} · Online or COD` : walletApplied > 0 ? 'Wallet + Online or COD' : 'Online or COD'} · {totalQty} item{totalQty !== 1 ? 's' : ''}</p>
              </div>
              <div className='flex min-w-0 items-center gap-2'>
                <FaShoppingCart className='shrink-0' size={15} />
                <span className='text-left leading-tight'>{opening ? (walletCoversFull ? 'Placing order...' : 'Opening Razorpay...') : walletCoversFull ? 'Place Order' : 'Checkout'}</span>
              </div>
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

export default DisplayCartItem
