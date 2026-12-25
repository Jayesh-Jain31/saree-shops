import React, { useState, useRef, useEffect } from 'react'
import { useGlobalContext } from '../provider/GlobalProvider'
import BackButton from '../components/BackButton'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import AddAddress from '../components/AddAddress'
import { useSelector } from 'react-redux'
import AxiosToastError from '../utils/AxiosToastError'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import toast from 'react-hot-toast'
import { Link, useNavigate } from 'react-router-dom'
import {
  FaTag, FaTimes, FaCheckCircle, FaMapMarkerAlt,
  FaPlus, FaMobileAlt, FaHome, FaBuilding, FaGift, FaCreditCard, FaMoneyBillWave, FaShieldAlt, FaLock
} from 'react-icons/fa'
import { MdAccountBalanceWallet, MdDeliveryDining } from 'react-icons/md'
import { SiRazorpay } from 'react-icons/si'

const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    if (document.getElementById('razorpay-script')) { resolve(true); return }
    const script = document.createElement('script')
    script.id = 'razorpay-script'
    script.src = 'https://checkout.razorpay.com/v1/magic-checkout.js'
    script.onload = () => resolve(true)
    script.onerror = () => resolve(false)
    document.body.appendChild(script)
  })
}

const CheckoutPage = () => {
  const siteName = useSelector(state => state.site.name)
  const { notDiscountTotalPrice, totalPrice, totalQty, fetchCartItem, fetchOrder } = useGlobalContext()
  const [openAddress, setOpenAddress] = useState(false)
  const [showAddressPopup, setShowAddressPopup] = useState(false)
  const addressList = useSelector(state => state.addresses.addressList)
  const [selectAddress, setSelectAddress] = useState(0)
  const cartItemsList = useSelector(state => state.cartItem.cart)
  const navigate = useNavigate()
  const user = useSelector(state => state.user)

  const [deliveryInfo, setDeliveryInfo] = useState(null)
  const [deliveryLoading, setDeliveryLoading] = useState(false)
  const [couponCode, setCouponCode] = useState('')
  const [couponLoading, setCouponLoading] = useState(false)
  const [appliedCoupon, setAppliedCoupon] = useState(null)
  const [walletBalance, setWalletBalance] = useState(0)
  const [walletLoading, setWalletLoading] = useState(false)
  const [codLoading, setCodLoading] = useState(false)
  const [showOtpModal, setShowOtpModal] = useState(false)
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', ''])
  const [otpVerifyLoading, setOtpVerifyLoading] = useState(false)
  const [otpResendTimer, setOtpResendTimer] = useState(0)
  const [otpMobile, setOtpMobile] = useState('')
  const otpRefs = [useRef(), useRef(), useRef(), useRef(), useRef(), useRef()]
  const [activeCoupons, setActiveCoupons] = useState([])
  const [checkoutChecked, setCheckoutChecked] = useState(false)
  const hadCartItemsRef = useRef(false)
  const [showCoupons, setShowCoupons] = useState(false)
  const [freeGift, setFreeGift] = useState(null)
  const siteSettings = useSelector(state => state.site.settings)
  const codEnabled = siteSettings?.cod_enabled !== 'false'
  const [selectedPayment, setSelectedPayment] = useState(() => {
    try { return localStorage.getItem('preferredPaymentMethod') || 'partial_cod'; } catch { return 'partial_cod'; }
  })
  const choosePayment = (choice) => {
    setSelectedPayment(choice)
    try { localStorage.setItem('preferredPaymentMethod', choice) } catch {}
  }

  const deliveryCharge = (() => {
    if (!deliveryInfo || !deliveryInfo.available || !deliveryInfo.deliveryCharge) return 0
    if (deliveryInfo.freeDeliveryAbove > 0 && totalPrice >= deliveryInfo.freeDeliveryAbove) return 0
    return deliveryInfo.deliveryCharge
  })()
  const baseAmount = appliedCoupon ? appliedCoupon.finalAmount : totalPrice
  const finalAmount = baseAmount + deliveryCharge
  const couponDiscount = appliedCoupon ? appliedCoupon.discountAmount : 0
  const walletDeduction = Math.min(walletBalance, finalAmount)
  const loyaltyPointsUsed = 0
  const loyaltyDiscount = 0
  const payableAmount = Math.max(0, finalAmount - walletDeduction)
  const totalSavings = (notDiscountTotalPrice - totalPrice) + couponDiscount + walletDeduction

  const refreshWalletAndGetAmounts = async () => {
    setWalletLoading(true)
    try {
      const res = await Axios({ ...SummaryApi.getWallet })
      if (!res.data.success) throw new Error('Unable to refresh wallet balance')

      const latestWalletBalance = Number(res.data.data?.balance || 0)
      const latestWalletDeduction = Math.min(latestWalletBalance, finalAmount)
      const latestPayableAmount = Math.max(0, finalAmount - latestWalletDeduction)

      setWalletBalance(latestWalletBalance)

      return {
        latestWalletBalance,
        latestWalletDeduction,
        latestPayableAmount,
      }
    } finally {
      setWalletLoading(false)
    }
  }

  useEffect(() => {
    if (!user?._id) return
    refreshWalletAndGetAmounts().catch(() => {})
  }, [user?._id])

  useEffect(() => {
    if (cartItemsList.length > 0) hadCartItemsRef.current = true
  }, [cartItemsList.length])

  useEffect(() => {
    let cancelled = false
    const checkCheckout = async () => {
      const hasToken = (() => { try { return !!localStorage.getItem('accesstoken') } catch { return false } })()
      if (!user?._id && !hasToken) {
        if (!cancelled) setCheckoutChecked(true)
        return
      }
      if (user?._id) {
        try { await fetchCartItem() } catch {}
        if (!cancelled) setCheckoutChecked(true)
        return
      }
      // A token exists but user details are still loading in App.
      const timer = setTimeout(() => { if (!cancelled) setCheckoutChecked(true) }, 3500)
      return () => clearTimeout(timer)
    }
    const cleanup = checkCheckout()
    return () => { cancelled = true; if (typeof cleanup === 'function') cleanup() }
  }, [user?._id])

  useEffect(() => {
    const fetchActiveCoupons = async () => {
      try {
        const res = await Axios({ ...SummaryApi.getActiveCoupons })
        if (res.data.success) setActiveCoupons(res.data.data || [])
      } catch {}
    }
    fetchActiveCoupons()
  }, [])

  // Fetch free gift whenever cart total changes
  useEffect(() => {
    if (totalPrice <= 0) { setFreeGift(null); return }
    const fetchFreeGift = async () => {
      try {
        const res = await Axios({ ...SummaryApi.getActiveFreeGift, params: { cartAmount: totalPrice } })
        setFreeGift(res.data.data || null)
      } catch { setFreeGift(null) }
    }
    fetchFreeGift()
  }, [totalPrice])

  // Auto-apply best eligible coupon
  useEffect(() => {
    if (!activeCoupons.length || appliedCoupon || totalPrice <= 0) return
    const eligible = activeCoupons.filter(c => !c.minOrderAmount || c.minOrderAmount <= totalPrice)
    if (!eligible.length) return
    const computeDiscount = (c) => {
      if (c.discountType === 'flat') return c.discountValue || 0
      if (c.discountType === 'percentage' || c.discountType === 'first_order') {
        const raw = (c.discountValue / 100) * totalPrice
        return c.maxDiscount ? Math.min(raw, c.maxDiscount) : raw
      }
      return 0
    }
    eligible.sort((a, b) => computeDiscount(b) - computeDiscount(a))
    const best = eligible[0]
    if (computeDiscount(best) > 0) {
      handleQuickApply(best.code)
    }
  }, [activeCoupons])


  const checkDeliveryPincode = async (pincode) => {
    if (!pincode) return
    setDeliveryLoading(true)
    try {
      const response = await Axios({ ...SummaryApi.checkPincode, data: { pincode } })
      if (response.data.success) setDeliveryInfo(response.data.data)
    } catch { setDeliveryInfo(null) }
    finally { setDeliveryLoading(false) }
  }

  useEffect(() => {
    const selectedAddr = addressList[selectAddress]
    if (selectedAddr?.pincode) checkDeliveryPincode(selectedAddr.pincode)
    else setDeliveryInfo(null)
  }, [selectAddress, addressList])

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) { toast.error('Please enter a coupon code'); return }
    setCouponLoading(true)
    try {
      const response = await Axios({ ...SummaryApi.validateCoupon, data: { code: couponCode.trim(), orderAmount: totalPrice } })
      if (response.data.success) { setAppliedCoupon(response.data.data); toast.success(response.data.message) }
    } catch (error) { AxiosToastError(error) }
    finally { setCouponLoading(false) }
  }

  const handleRemoveCoupon = () => { setAppliedCoupon(null); setCouponCode('') }

  const handleQuickApply = async (code) => {
    setCouponCode(code)
    setShowCoupons(false)
    setCouponLoading(true)
    try {
      const response = await Axios({ ...SummaryApi.validateCoupon, data: { code, orderAmount: totalPrice } })
      if (response.data.success) { setAppliedCoupon(response.data.data); toast.success(response.data.message) }
    } catch (error) { AxiosToastError(error) }
    finally { setCouponLoading(false) }
  }

  const describeCoupon = (c) => {
    if (c.discountType === 'percentage' || c.discountType === 'first_order') {
      const cap = c.maxDiscount ? ` (max ₹${c.maxDiscount})` : ''
      return `${c.discountValue}% off${cap}`
    }
    if (c.discountType === 'flat') return `₹${c.discountValue} off`
    if (c.discountType === 'free_shipping') return 'Free shipping'
    return `${c.discountValue}% off`
  }

  const startOtpResendTimer = () => {
    setOtpResendTimer(30)
    const interval = setInterval(() => {
      setOtpResendTimer(prev => {
        if (prev <= 1) { clearInterval(interval); return 0 }
        return prev - 1
      })
    }, 1000)
  }

  const buildSuccessState = (serverOrder, fallbackAddr, itemsSnapshot, totalFallback, method) => {
    const snap = serverOrder?.delivery_address_snapshot
    const addr = (snap?.address_line || snap?.name) ? snap : fallbackAddr
    const status = serverOrder?.payment_status || ''
    const resolvedMethod = status === 'CASH ON DELIVERY' ? 'COD'
      : status === 'PAID' ? 'Razorpay'
      : status === 'WALLET' ? 'Wallet'
      : status === 'PARTIAL COD' ? 'Partial COD'
      : method
    return {
      text: 'Order',
      orderId: serverOrder?.orderId || '',
      address: addr,
      items: itemsSnapshot,
      totalAmount: serverOrder?.totalAmt ?? totalFallback,
      deliveryCharge: serverOrder?.deliveryCharge ?? deliveryCharge,
      subTotalAmt: serverOrder?.subTotalAmt ?? totalPrice,
      couponCode: serverOrder?.couponCode || '',
      couponDiscount: serverOrder?.couponDiscount || 0,
      walletDeduction: serverOrder?.walletDeduction || 0,
      paymentMethod: resolvedMethod,
      prepaidAmount: serverOrder?.prepaidAmount || 0,
      codAmount: serverOrder?.codAmount || 0,
      partialCodPercent: serverOrder?.partialCodPercent || 0,
      estimatedDelivery: deliveryInfo?.estimatedTime,
      orderDate: serverOrder?.createdAt || new Date().toISOString(),
    }
  }

  const placeCodOrder = async () => {
    const itemsSnapshot = [...cartItemsList]
    const selectedAddrSnapshot = addressList[selectAddress]
    const response = await Axios({
      ...SummaryApi.CashOnDeliveryOrder,
      data: { list_items: cartItemsList, addressId: addressList[selectAddress]?._id, subTotalAmt: totalPrice, deliveryCharge, totalAmt: payableAmount, discountAmt: couponDiscount, couponCode: appliedCoupon?.code || "", couponDiscount: couponDiscount, walletDeduction: walletDeduction, loyaltyPointsUsed: loyaltyPointsUsed, loyaltyDiscount: loyaltyDiscount }
    })
    if (response.data.success) {
      toast.success(response.data.message)
      if (fetchCartItem) fetchCartItem()
      if (fetchOrder) fetchOrder()
      navigate('/success', { state: buildSuccessState(response.data.data, selectedAddrSnapshot, itemsSnapshot, payableAmount, 'COD') })
    }
  }

  const handleCashOnDelivery = async () => {
    const selectedAddr = addressList[selectAddress]
    if (!selectedAddr?._id || !selectedAddr?.status) { setShowAddressPopup(true); return }
    const mobile = user?.mobile || selectedAddr?.mobile
    if (!mobile) {
      toast.error('Please add a mobile number to your profile to place a COD order.')
      return
    }
    setCodLoading(true)
    try {
      const res = await Axios({ ...SummaryApi.sendCodOtp, data: { mobile } })
      if (res.data.success) {
        setOtpMobile(mobile)
        setOtpDigits(['', '', '', '', '', ''])
        setShowOtpModal(true)
        startOtpResendTimer()
        toast.success(res.data.message)
      } else {
        toast.error(res.data.message || 'Failed to send OTP')
      }
    } catch (error) { AxiosToastError(error) }
    finally { setCodLoading(false) }
  }

  const handleOtpDigitChange = (index, value) => {
    if (!/^\d*$/.test(value)) return
    const updated = [...otpDigits]
    updated[index] = value.slice(-1)
    setOtpDigits(updated)
    if (value && index < 5) otpRefs[index + 1]?.current?.focus()
  }

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs[index - 1]?.current?.focus()
    }
  }

  const handleOtpVerify = async () => {
    const otp = otpDigits.join('')
    if (otp.length !== 6) { toast.error('Please enter the 6-digit OTP'); return }
    setOtpVerifyLoading(true)
    try {
      const res = await Axios({ ...SummaryApi.verifyCodOtp, data: { mobile: otpMobile, otp } })
      if (res.data.success) {
        setShowOtpModal(false)
        await placeCodOrder()
      } else {
        toast.error(res.data.message || 'Invalid OTP. Please try again.')
      }
    } catch (error) { AxiosToastError(error) }
    finally { setOtpVerifyLoading(false) }
  }

  const handleOtpResend = async () => {
    if (otpResendTimer > 0) return
    try {
      const res = await Axios({ ...SummaryApi.resendCodOtp, data: { mobile: otpMobile } })
      if (res.data.success) { toast.success('OTP resent!'); startOtpResendTimer() }
      else toast.error(res.data.message || 'Failed to resend OTP')
    } catch (error) { AxiosToastError(error) }
  }

  const handlePlaceFreeOrder = async (walletBalanceOverride = walletBalance, walletDeductionOverride = walletDeduction) => {
    const selectedAddr = addressList[selectAddress]
    if (!selectedAddr?._id || !selectedAddr?.status) { setShowAddressPopup(true); return }

    const effectiveWalletBalance = Number(walletBalanceOverride || 0)
    const effectiveWalletDeduction = Number(walletDeductionOverride ?? Math.min(effectiveWalletBalance, finalAmount))

    try {
      const response = await Axios({
        ...SummaryApi.CashOnDeliveryOrder,
        data: {
          list_items: cartItemsList,
          addressId: selectedAddr._id,
          subTotalAmt: totalPrice,
          deliveryCharge,
          totalAmt: 0,
          discountAmt: couponDiscount,
          couponCode: appliedCoupon?.code || '',
          couponDiscount,
          walletDeduction: effectiveWalletDeduction,
          walletOnly: true,
          paymentMethod: 'WALLET',
          loyaltyPointsUsed,
          loyaltyDiscount,
        }
      })
      if (response.data.success) {
        const itemsSnapshot = [...cartItemsList]
        toast.success('Order placed using wallet balance!')
        if (fetchCartItem) fetchCartItem()
        if (fetchOrder) fetchOrder()
        navigate('/success', { state: buildSuccessState(response.data.data, selectedAddr, itemsSnapshot, 0, 'Wallet') })
      }
    } catch (error) { AxiosToastError(error) }
  }

  const handleRazorpayPayment = async (payableAmountOverride = payableAmount, walletDeductionOverride = walletDeduction) => {
    // Never open Razorpay when wallet fully covers the calculated payable amount.
    // The wallet-only flow must first validate/select an address, then place the order directly.
    if (payableAmountOverride <= 0) {
      await handlePlaceFreeOrder(walletBalance, walletDeductionOverride)
      return
    }

    const selectedAddr = addressList[selectAddress]
    if (!selectedAddr?._id || !selectedAddr?.status) { setShowAddressPopup(true); return }
    try {
      const scriptLoaded = await loadRazorpayScript()
      if (!scriptLoaded) { toast.error('Failed to load Razorpay. Check your internet connection.'); return }
      const configRes = await Axios({ url: '/api/config/razorpay-key', method: 'get' })
      const razorpayKeyId = configRes.data?.keyId
      if (!razorpayKeyId) { toast.error('Razorpay is not configured. Please contact support.'); return }
      const toastId = toast.loading('Initializing payment...')
      const rzpOrderAmt = payableAmountOverride
      const response = await Axios({ ...SummaryApi.razorpayOrder, data: { totalAmt: rzpOrderAmt, list_items: cartItemsList } })
      toast.dismiss(toastId)
      if (!response.data.success) { toast.error('Failed to create payment order.'); return }
      const razorpayOrder = response.data.data
      const selectedAddr = addressList[selectAddress]
      const customerMobile = user?.mobile || selectedAddr?.mobile || ''
      const customerName   = user?.name   || selectedAddr?.name   || ''
      const customerEmail  = user?.email  || ''

      const options = {
        key: razorpayKeyId,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
        name: siteName,
        description: 'Order Payment',
        image: '/logo.png',
        order_id: razorpayOrder.id,

        // Magic Checkout — 1-click for returning Razorpay users
        one_click_checkout: true,
        show_coupons: true,

        // Pre-fill customer details
        prefill: {
          name:         customerName,
          email:        customerEmail,
          contact:      customerMobile ? `+91${String(customerMobile).replace(/\D/g, '').slice(-10)}` : '',
          coupon_code:  appliedCoupon?.code || '',
          // Magic Checkout promotional_tag — show FREE GIFT badge + ₹0 next to gift product
          // variant_id must match the prefixed gift_<id> used in line_items to avoid merging
          ...(response.data.freeGift && {
            promotional_tag: [{
              tag: 'free gift item',
              variant_id: response.data.freeGift.giftVariantId,
            }]
          }),
        },

        // Shipping address for Magic Checkout
        ...(selectedAddr && {
          customer_details: {
            name:    customerName,
            contact: customerMobile ? `+91${String(customerMobile).replace(/\D/g, '').slice(-10)}` : '',
            email:   customerEmail,
            shipping_address: {
              line1:   selectedAddr.address_line || '',
              line2:   selectedAddr.landmark     || '',
              city:    selectedAddr.city         || '',
              state:   selectedAddr.state        || '',
              zipcode: String(selectedAddr.pincode || ''),
              country: 'IN',
            }
          }
        }),

        // Show COD inside the Magic Checkout popup
        config: {
          display: {
            blocks: {
              cod: { name: 'Cash on Delivery', instruments: [{ method: 'cod' }] }
            },
            sequence: ['block.cod'],
            preferences: { show_default_blocks: true }
          }
        },

        handler: async (paymentResponse) => {
          try {
            const itemsSnapshot        = [...cartItemsList]
            const selectedAddrSnapshot = addressList[selectAddress]
            const finalPayable = payableAmountOverride
            const finalWalletDeduction = walletDeductionOverride

            // COD selected inside Magic Checkout popup
            if (paymentResponse.method === 'cod' || !paymentResponse.razorpay_signature) {
              const codToastId = toast.loading('Placing COD order...')
              const codRes = await Axios({
                ...SummaryApi.CashOnDeliveryOrder,
                data: { list_items: cartItemsList, addressId: selectedAddrSnapshot?._id, subTotalAmt: totalPrice, deliveryCharge, totalAmt: finalPayable, discountAmt: couponDiscount, couponCode: appliedCoupon?.code || '', couponDiscount, walletDeduction: finalWalletDeduction, loyaltyPointsUsed, loyaltyDiscount, razorpay_order_id: paymentResponse.razorpay_order_id || razorpayOrder.id }
              })
              toast.dismiss(codToastId)
              if (codRes.data.success) {
                toast.success('COD order placed successfully!')
                if (fetchCartItem) fetchCartItem()
                if (fetchOrder) fetchOrder()
                navigate('/success', { state: buildSuccessState(codRes.data.data, selectedAddrSnapshot, itemsSnapshot, finalPayable, 'COD') })
              } else { toast.error('Failed to place COD order.') }
              return
            }

            // Online payment — verify signature
            const verifyToastId = toast.loading('Verifying payment...')
            const verifyRes = await Axios({
              ...SummaryApi.razorpayVerify,
              data: { razorpay_order_id: paymentResponse.razorpay_order_id, razorpay_payment_id: paymentResponse.razorpay_payment_id, razorpay_signature: paymentResponse.razorpay_signature, list_items: cartItemsList, addressId: selectedAddrSnapshot?._id, subTotalAmt: totalPrice, deliveryCharge, totalAmt: finalPayable, discountAmt: couponDiscount, couponCode: appliedCoupon?.code || "", couponDiscount: couponDiscount, walletDeduction: finalWalletDeduction, loyaltyPointsUsed: loyaltyPointsUsed, loyaltyDiscount: loyaltyDiscount }
            })
            toast.dismiss(verifyToastId)
            if (verifyRes.data.success) {
              toast.success('Payment successful! Order placed.')
              if (fetchCartItem) fetchCartItem()
              if (fetchOrder) fetchOrder()
              navigate('/success', { state: buildSuccessState(verifyRes.data.data, selectedAddrSnapshot, itemsSnapshot, finalPayable, 'Razorpay') })
            } else { toast.error('Payment verification failed.') }
          } catch (err) { toast.dismiss(); AxiosToastError(err) }
        },
        theme: { color: '#789575' },
        modal: { ondismiss: () => toast.error('Payment cancelled.'), escape: true }
      }
      const razorpay = new window.Razorpay(options)
      razorpay.open()
    } catch (error) { toast.dismiss(); AxiosToastError(error) }
  }

  const handleCheckoutPayment = async () => {
    try {
      // Always refresh the server wallet balance at the exact moment checkout is submitted.
      // Do not trust the previously rendered payable amount for the payment decision.
      const {
        latestWalletBalance,
        latestWalletDeduction,
        latestPayableAmount,
      } = await refreshWalletAndGetAmounts()

      if (latestPayableAmount <= 0) {
        // Wallet fully covers the current order: require/select address, then place directly.
        // Razorpay is never initialized or opened for this path.
        await handlePlaceFreeOrder(latestWalletBalance, latestWalletDeduction)
        return
      }

      await handleRazorpayPayment(latestPayableAmount, latestWalletDeduction)
    } catch (error) {
      AxiosToastError(error)
    }
  }

  const handlePartialCodPayment = async () => {
    const selectedAddr = addressList[selectAddress]
    if (!selectedAddr?._id || !selectedAddr?.status) { setShowAddressPopup(true); return }
    try {
      setCodLoading(true)
      const scriptLoaded = await loadRazorpayScript()
      if (!scriptLoaded) { toast.error('Failed to load Razorpay. Check your internet connection.'); return }
      const configRes = await Axios({ url: '/api/config/razorpay-key', method: 'get' })
      const razorpayKeyId = configRes.data?.keyId
      if (!razorpayKeyId) { toast.error('Razorpay is not configured. Please contact support.'); return }

      const toastId = toast.loading('Initializing partial COD...')
      const response = await Axios({ ...SummaryApi.partialCodOrder, data: { totalAmt: payableAmount, list_items: cartItemsList } })
      toast.dismiss(toastId)

      if (!response.data.success) { toast.error('Failed to create partial COD order.'); return }
      const razorpayOrder = response.data.data
      const partialAmount = response.data.partialAmount || Math.ceil(payableAmount * 0.3)
      const codAmount = response.data.codAmount || Math.floor(payableAmount * 0.7)

      const options = {
        key: razorpayKeyId,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
        name: siteName,
        description: `Partial COD \u2014 \u20b9${partialAmount} online`,
        image: '/logo.png',
        order_id: razorpayOrder.id,

        one_click_checkout: true,
        show_coupons: true,

        prefill: {
          name:         user?.name   || selectedAddr?.name   || '',
          email:        user?.email  || '',
          contact:      (user?.mobile || selectedAddr?.mobile) ? `+91${String(user?.mobile || selectedAddr?.mobile).replace(/\D/g, '').slice(-10)}` : '',
          coupon_code:  appliedCoupon?.code || '',
          ...(response.data.freeGift && {
            promotional_tag: [{ tag: 'free gift item', variant_id: response.data.freeGift.giftVariantId }]
          }),
        },

        ...(selectedAddr && {
          customer_details: {
            name:    user?.name   || selectedAddr?.name   || '',
            contact: (user?.mobile || selectedAddr?.mobile) ? `+91${String(user?.mobile || selectedAddr?.mobile).replace(/\D/g, '').slice(-10)}` : '',
            email:   user?.email  || '',
            shipping_address: {
              line1:   selectedAddr.address_line || '',
              line2:   selectedAddr.landmark     || '',
              city:    selectedAddr.city         || '',
              state:   selectedAddr.state        || '',
              zipcode: String(selectedAddr.pincode || ''),
              country: 'IN',
            }
          }
        }),

        handler: async (paymentResponse) => {
          try {
            const itemsSnapshot        = [...cartItemsList]
            const selectedAddrSnapshot = addressList[selectAddress]

            const verifyToastId = toast.loading('Verifying partial payment...')
            const verifyRes = await Axios({
              ...SummaryApi.partialCodVerify,
              data: {
                razorpay_order_id: paymentResponse.razorpay_order_id,
                razorpay_payment_id: paymentResponse.razorpay_payment_id,
                razorpay_signature: paymentResponse.razorpay_signature,
                list_items: cartItemsList,
                addressId: selectedAddrSnapshot?._id,
                subTotalAmt: totalPrice,
                deliveryCharge,
                totalAmt: payableAmount,
                discountAmt: couponDiscount,
                couponCode: appliedCoupon?.code || '',
                couponDiscount,
                walletDeduction,
                loyaltyPointsUsed,
                loyaltyDiscount,
              }
            })
            toast.dismiss(verifyToastId)
            if (verifyRes.data.success) {
              toast.success(`Partial COD order placed! \u20b9${partialAmount} paid online, \u20b9${codAmount} on delivery.`)
              if (fetchCartItem) fetchCartItem()
              if (fetchOrder) fetchOrder()
              navigate('/success', { state: buildSuccessState(verifyRes.data.data, selectedAddrSnapshot, itemsSnapshot, payableAmount, 'Partial COD') })
            } else { toast.error('Partial payment verification failed.') }
          } catch (err) { toast.dismiss(); AxiosToastError(err) }
        },
        theme: { color: '#789575' },
        modal: { ondismiss: () => toast.error('Partial COD cancelled.'), escape: true }
      }
      const razorpay = new window.Razorpay(options)
      razorpay.open()
    } catch (error) { toast.dismiss(); AxiosToastError(error) }
    finally { setCodLoading(false) }
  }

  const partialCodAdvance = Math.min(payableAmount, Math.max(1, Math.ceil(payableAmount * 0.3)))
  const partialCodBalance = Math.max(0, payableAmount - partialCodAdvance)
  const effectivePayment = payableAmount <= 0 ? 'online' : (!codEnabled && selectedPayment !== 'online' ? 'online' : selectedPayment)
  const paymentOptions = [
    { id: 'online', title: 'Pay full online', sub: 'Razorpay Magic Checkout · UPI, cards & more', payNow: payableAmount, onDelivery: 0, icon: FaCreditCard },
    { id: 'partial_cod', title: 'Partial COD', sub: 'Pay 30% advance online, remaining on delivery', payNow: partialCodAdvance, onDelivery: partialCodBalance, icon: FaShieldAlt, badge: 'Recommended' },
    { id: 'cod', title: 'Full Cash on Delivery', sub: 'Pay the full amount when your order arrives', payNow: 0, onDelivery: payableAmount, icon: FaMoneyBillWave },
  ]
  const handleSelectedPayment = () => {
    if (effectivePayment === 'partial_cod') return handlePartialCodPayment()
    if (effectivePayment === 'cod') return handleCashOnDelivery()
    return handleCheckoutPayment()
  }

  const activeAddresses = addressList.filter(a => a.status)

  if (!checkoutChecked && !hadCartItemsRef.current) {
    return (
      <section className='ak-page min-h-[70vh] flex items-center justify-center px-4 py-16'>
        <div className='ak-card max-w-xl w-full text-center px-6 py-12'>
          <p className='ak-eyebrow'>Akshara Collection</p>
          <h1 className='font-serif text-4xl font-semibold text-stone-950 mt-3'>Preparing checkout…</h1>
          <p className='text-sm text-stone-600 mt-3'>Checking your bag and account.</p>
        </div>
      </section>
    )
  }

  if (!user?._id && !hadCartItemsRef.current) {
    return (
      <section className='ak-page min-h-[70vh] flex items-center justify-center px-4 py-16'>
        <div className='ak-card max-w-xl w-full text-center px-6 py-12 sm:px-10'>
          <p className='ak-eyebrow'>Akshara Collection</p>
          <h1 className='font-serif text-4xl font-semibold text-stone-950 mt-3'>Please login to checkout</h1>
          <p className='text-sm sm:text-base text-stone-600 leading-relaxed mt-4'>Login or create an account so we can save your address, bag and order updates.</p>
          <div className='flex flex-wrap justify-center gap-3 mt-7'>
            <Link to='/login' className='ak-btn-primary px-6 py-3 text-sm'>Login</Link>
            <Link to='/register' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Create Account</Link>
            <Link to='/categories' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Continue Shopping</Link>
          </div>
        </div>
      </section>
    )
  }

  if (checkoutChecked && cartItemsList.length === 0 && !hadCartItemsRef.current) {
    return (
      <section className='ak-page min-h-[70vh] flex items-center justify-center px-4 py-16'>
        <div className='ak-card max-w-xl w-full text-center px-6 py-12 sm:px-10'>
          <p className='ak-eyebrow'>Akshara Collection</p>
          <h1 className='font-serif text-4xl font-semibold text-stone-950 mt-3'>Your bag is empty</h1>
          <p className='text-sm sm:text-base text-stone-600 leading-relaxed mt-4'>Add a saree to your bag before checkout.</p>
          <div className='flex flex-wrap justify-center gap-3 mt-7'>
            <Link to='/categories' className='ak-btn-primary px-6 py-3 text-sm'>Shop Sarees</Link>
            <Link to='/' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Go Home</Link>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className='min-h-screen bg-[#f7f8ec] bg-[radial-gradient(circle_at_top_left,rgba(229,232,206,0.35),transparent_34rem),linear-gradient(to_bottom,#f7f8ec,#f7f8ec_45%,#E5E8CE)]'>
      <div className='container mx-auto px-4 py-6 sm:py-9 max-w-6xl'>

        <BackButton className='mb-4' />

        {/* Page Title */}
        <div className='mb-6'>
          <p className='text-[11px] font-semibold tracking-[0.22em] uppercase text-rose-700'>Akshara Collection</p><h1 className='font-serif text-4xl font-semibold text-stone-950 mt-1'>Checkout</h1>
          <p className='text-sm text-gray-500 mt-0.5'>{totalQty} item{totalQty !== 1 ? 's' : ''} · {DisplayPriceInRupees(totalPrice)}</p>
        </div>

        <div className='flex flex-col lg:flex-row gap-5'>

          {/* ── Left Column ── */}
          <div className='flex-1 space-y-4'>

            {/* ── Delivery Address ── */}
            <div className='bg-white rounded-2xl border shadow-sm overflow-hidden'>
              <div className='flex items-center justify-between px-5 py-4 border-b'>
                <div className='flex items-center gap-2.5'>
                  <div className='w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center'>
                    <FaMapMarkerAlt className='text-primary' size={14} />
                  </div>
                  <p className='font-bold text-gray-800'>Delivery Address</p>
                </div>
                <button
                  onClick={() => setOpenAddress(true)}
                  className='flex items-center gap-1.5 text-primary text-sm font-semibold hover:bg-primary/5 px-3 py-1.5 rounded-xl transition'>
                  <FaPlus size={11} /> Add New
                </button>
              </div>

              {activeAddresses.length === 0 ? (
                <div className='p-4'>
                  <div className='bg-orange-50 border border-orange-200 rounded-xl p-3 mb-4 flex items-start gap-2'>
                    <span className='text-orange-500 text-sm'>⚠️</span>
                    <p className='text-sm text-orange-700 font-medium'>Please fill in your delivery address below to continue</p>
                  </div>
                  <AddAddress close={() => {}} inline={true} />
                </div>
              ) : (
                <div className='p-4 space-y-2.5'>
                  {addressList.map((address, index) => {
                    if (!address.status) return null
                    const isSelected = String(selectAddress) === String(index)
                    return (
                      <label key={index} htmlFor={'address' + index} className='block cursor-pointer'>
                        <div className={`border-2 rounded-2xl p-4 transition-all ${isSelected ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                          <div className='flex items-start gap-3'>
                            <input
                              id={'address' + index}
                              type='radio'
                              value={index}
                              checked={isSelected}
                              onChange={e => setSelectAddress(e.target.value)}
                              name='address'
                              className='mt-1 accent-primary flex-shrink-0'
                            />
                            <div className='flex-1'>
                              <div className='flex items-center gap-2 mb-1'>
                                <FaHome size={11} className='text-gray-400' />
                                <p className='font-semibold text-gray-800 text-sm'>{address.address_line}</p>
                              </div>
                              <p className='text-xs text-gray-500 leading-relaxed'>
                                {address.city}, {address.state}, {address.country} — {address.pincode}
                              </p>
                              <div className='flex items-center gap-1 mt-1.5'>
                                <FaMobileAlt size={10} className='text-gray-400' />
                                <p className='text-xs text-gray-500'>{address.mobile}</p>
                              </div>
                            </div>
                            {isSelected && (
                              <FaCheckCircle className='text-primary mt-0.5 flex-shrink-0' size={16} />
                            )}
                          </div>
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}

              {/* Delivery Info */}
              {deliveryLoading && (
                <div className='mx-4 mb-4 bg-gray-50 border rounded-xl p-3 flex items-center gap-2'>
                  <div className='w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin' />
                  <span className='text-sm text-gray-500'>Checking delivery...</span>
                </div>
              )}
              {!deliveryLoading && deliveryInfo?.available && (
                <div className='mx-4 mb-4 bg-green-50 border border-green-200 rounded-xl p-3 flex items-center gap-3'>
                  <MdDeliveryDining className='text-green-600 flex-shrink-0' size={22} />
                  <div>
                    <p className='text-sm font-semibold text-green-800'>Delivery in {deliveryInfo.estimatedTime}</p>
                    <p className='text-xs text-green-600'>
                      {deliveryInfo.zoneName}
                      {deliveryCharge === 0 ? ' · Free Delivery' : ` · ₹${deliveryInfo.deliveryCharge}`}
                    </p>
                    {deliveryInfo.freeDeliveryAbove > 0 && totalPrice < deliveryInfo.freeDeliveryAbove && (
                      <p className='text-[11px] text-green-500'>Add {DisplayPriceInRupees(deliveryInfo.freeDeliveryAbove - totalPrice)} for free delivery</p>
                    )}
                  </div>
                </div>
              )}
              {!deliveryLoading && deliveryInfo && !deliveryInfo.available && (
                <div className='mx-4 mb-4 bg-yellow-50 border border-yellow-200 rounded-xl p-3 flex items-center gap-2'>
                  <span className='text-yellow-500'>📦</span>
                  <p className='text-sm text-yellow-800 font-medium'>Standard delivery · charges may apply</p>
                </div>
              )}
            </div>

            {/* ── Wallet ── */}
            {walletBalance > 0 && (
              <div className='bg-white rounded-2xl border shadow-sm p-4'>
                <div className='flex items-center gap-3'>
                  <div className='w-9 h-9 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0'>
                    <MdAccountBalanceWallet className='text-green-600' size={20} />
                  </div>
                  <div className='flex-1'>
                    <p className='font-semibold text-gray-800 text-sm'>{siteName} Wallet</p>
                    <p className='text-xs text-gray-500'>Balance: {DisplayPriceInRupees(walletBalance)}</p>
                  </div>
                  <span className='text-xs font-semibold text-green-600 bg-green-50 px-2.5 py-1 rounded-full'>Auto-applied</span>
                </div>
                <div className='mt-3 bg-green-50 rounded-xl p-2.5 flex items-center justify-between'>
                  <p className='text-xs text-green-700 font-medium'>✓ Wallet balance applied to this order</p>
                  <p className='text-sm font-bold text-green-700'>- {DisplayPriceInRupees(walletDeduction)}</p>
                </div>
              </div>
            )}

            {/* ── Coupon ── */}
            <div className='bg-white rounded-2xl border shadow-sm p-4'>
              <div className='flex items-center justify-between mb-3'>
                <div className='flex items-center gap-2'>
                  <FaTag className='text-primary' size={14} />
                  <p className='font-bold text-gray-800 text-sm'>Apply Coupon</p>
                </div>
                {!appliedCoupon && activeCoupons.length > 0 && (
                  <button
                    onClick={() => setShowCoupons(v => !v)}
                    className='text-xs font-semibold text-primary hover:underline transition'
                  >
                    {showCoupons ? 'Hide offers' : `${activeCoupons.length} offer${activeCoupons.length > 1 ? 's' : ''} available`}
                  </button>
                )}
              </div>

              {appliedCoupon ? (
                <div className='flex items-center justify-between bg-green-50 border border-green-200 rounded-xl p-3'>
                  <div className='flex items-center gap-2'>
                    <FaCheckCircle className='text-green-600' size={14} />
                    <div>
                      <p className='font-bold text-green-700 text-sm'>{appliedCoupon.code}</p>
                      <p className='text-xs text-green-600'>You saved {DisplayPriceInRupees(appliedCoupon.discountAmount)}!</p>
                    </div>
                  </div>
                  <button onClick={handleRemoveCoupon}
                    className='w-7 h-7 flex items-center justify-center rounded-full bg-red-50 text-red-500 hover:bg-red-100 transition'>
                    <FaTimes size={12} />
                  </button>
                </div>
              ) : (
                <>
                  <div className='flex gap-2'>
                    <input
                      type='text' value={couponCode}
                      onChange={e => setCouponCode(e.target.value.toUpperCase())}
                      onKeyDown={e => e.key === 'Enter' && handleApplyCoupon()}
                      placeholder='Enter coupon code'
                      className='flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary uppercase tracking-widest transition'
                    />
                    <button onClick={handleApplyCoupon} disabled={couponLoading}
                      className='btn-primary px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-50 transition'>
                      {couponLoading ? <div className='w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin' /> : 'Apply'}
                    </button>
                  </div>

                  {/* Available coupons list */}
                  {showCoupons && activeCoupons.length > 0 && (
                    <div className='mt-3 space-y-2'>
                      <p className='text-[11px] text-gray-400 font-medium uppercase tracking-wide'>Available Coupons</p>
                      {activeCoupons.map(c => {
                        const eligible = totalPrice >= (c.minOrderAmount || 0)
                        const shortfall = (c.minOrderAmount || 0) - totalPrice
                        return (
                          <div key={c._id} className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${eligible ? 'border-dashed border-primary/40 bg-primary/5' : 'border-gray-100 bg-gray-50 opacity-70'}`}>
                            <div className='flex-1 min-w-0'>
                              <div className='flex items-center gap-2 flex-wrap'>
                                <span className='font-bold text-xs tracking-widest text-primary bg-primary/10 px-2 py-0.5 rounded-md font-mono'>{c.code}</span>
                                <span className='text-xs font-semibold text-gray-700'>{describeCoupon(c)}</span>
                              </div>
                              {c.minOrderAmount > 0 && (
                                <p className='text-[10px] text-gray-400 mt-0.5'>
                                  {eligible ? `Min order ₹${c.minOrderAmount} ✓` : `Add ₹${shortfall} more to unlock`}
                                </p>
                              )}
                              {c.expiresAt && (
                                <p className='text-[10px] text-orange-400 mt-0.5'>
                                  Expires {new Date(c.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                                </p>
                              )}
                            </div>
                            <button
                              onClick={() => eligible && handleQuickApply(c.code)}
                              disabled={!eligible || couponLoading}
                              className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition ${eligible ? 'bg-primary text-white hover:bg-primary/90' : 'bg-gray-200 text-gray-400 cursor-not-allowed'}`}
                            >
                              Apply
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* ── Right Column: Order Summary ── */}
          <div className='w-full lg:w-96 space-y-4'>

            {/* Bill Details */}
            <div className='bg-white/95 rounded-[1.75rem] border border-amber-100 shadow-[0_18px_50px_rgba(79,107,78,0.08)] p-5 sm:p-6'>
              <p className='font-serif text-2xl font-semibold text-stone-950 mb-4'>Order Summary</p>
              <div className='space-y-3 text-sm'>
                <div className='flex justify-between text-gray-600'>
                  <span>Items ({totalQty})</span>
                  <div className='text-right'>
                    <span className='line-through text-gray-400 mr-2'>{DisplayPriceInRupees(notDiscountTotalPrice)}</span>
                    <span className='font-medium text-gray-800'>{DisplayPriceInRupees(totalPrice)}</span>
                  </div>
                </div>
                <div className='flex justify-between text-gray-600'>
                  <span>Delivery</span>
                  <span className={deliveryCharge === 0 ? 'text-green-600 font-medium' : 'text-gray-800'}>
                    {deliveryInfo?.available
                      ? (deliveryCharge === 0 ? 'FREE' : DisplayPriceInRupees(deliveryCharge))
                      : '—'}
                  </span>
                </div>
                {appliedCoupon && (
                  <div className='flex justify-between text-green-600'>
                    <span>Coupon ({appliedCoupon.code})</span>
                    <span>- {DisplayPriceInRupees(couponDiscount)}</span>
                  </div>
                )}
                {walletDeduction > 0 && (
                  <div className='flex justify-between text-green-600 font-medium'>
                    <span className='flex items-center gap-1'><MdAccountBalanceWallet size={14} /> Wallet</span>
                    <span>- {DisplayPriceInRupees(walletDeduction)}</span>
                  </div>
                )}

                <div className='border-t border-gray-100 pt-3'>
                  <div className='flex justify-between font-bold text-gray-900 text-base'>
                    <span>Total Payable</span>
                    <span className='text-primary'>{DisplayPriceInRupees(Math.max(0, payableAmount))}</span>
                  </div>
                  {totalSavings > 0 && (
                    <p className='text-xs text-green-600 font-medium mt-1 text-right'>
                      🎉 Total savings: {DisplayPriceInRupees(totalSavings)}
                    </p>
                  )}
                </div>
              </div>

              {/* Payment method selector */}
              <div className='mt-6'>
                <div className='flex items-center justify-between gap-3 mb-3'>
                  <p className='font-bold text-stone-950'>Choose how to pay</p>
                  <span className='inline-flex items-center gap-1 text-[11px] text-stone-500'><FaLock className='text-emerald-600' /> Secure</span>
                </div>
                <div className='space-y-2.5' role='radiogroup' aria-label='Payment options'>
                  {paymentOptions.map(({ id, title, sub, payNow, onDelivery, icon: Icon, badge }) => {
                    const disabled = id !== 'online' && (!codEnabled || payableAmount <= 0)
                    const active = effectivePayment === id
                    return (
                      <button key={id} type='button' role='radio' aria-checked={active} disabled={disabled} onClick={() => choosePayment(id)} className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed ${active ? 'border-rose-700 bg-rose-50/80 shadow-md shadow-rose-100 ring-1 ring-rose-200' : 'border-amber-100 bg-[#f7f8ec] hover:border-rose-200 hover:bg-white'}`}>
                        <span className='flex items-start gap-3'>
                          <span className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${active ? 'bg-rose-700 text-white' : 'bg-white text-rose-700 border border-amber-100'}`}><Icon /></span>
                          <span className='flex-1 min-w-0'>
                            <span className='flex items-center gap-2 flex-wrap'>
                              <span className='font-bold text-stone-950 text-sm'>{title}</span>
                              {badge && <span className='text-[10px] font-bold tracking-wide uppercase bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full'>{badge}</span>}
                            </span>
                            <span className='block text-xs text-stone-500 mt-0.5'>{disabled && id !== 'online' ? 'Cash on Delivery is not available' : sub}</span>
                            <span className='flex flex-wrap gap-x-3 gap-y-1 text-xs mt-2'>
                              <span>Pay now <strong className='text-stone-950'>{DisplayPriceInRupees(payNow)}</strong></span>
                              <span>On delivery <strong className='text-stone-950'>{DisplayPriceInRupees(onDelivery)}</strong></span>
                            </span>
                          </span>
                          <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${active ? 'border-rose-700 bg-rose-700' : 'border-stone-300 bg-white'}`}>{active && <span className='w-2 h-2 rounded-full bg-white' />}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>

                <button
                  onClick={handleSelectedPayment}
                  disabled={walletLoading || codLoading}
                  className='mt-4 w-full h-14 rounded-full bg-gradient-to-r from-stone-950 via-rose-950 to-stone-950 text-white font-bold tracking-wide shadow-xl shadow-rose-100 border border-amber-200/40 hover:shadow-2xl active:scale-[0.98] transition-all disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2.5'
                >
                  {(walletLoading || codLoading) ? (
                    <svg className='animate-spin h-5 w-5' xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24'><circle className='opacity-25' cx='12' cy='12' r='10' stroke='currentColor' strokeWidth='4'/><path className='opacity-75' fill='currentColor' d='M4 12a8 8 0 018-8v8z'/></svg>
                  ) : payableAmount <= 0 ? <MdAccountBalanceWallet size={20} /> : <SiRazorpay size={20} />}
                  {payableAmount <= 0
                    ? 'Place Order · Wallet Covers Full Amount'
                    : effectivePayment === 'partial_cod'
                      ? `Pay ${DisplayPriceInRupees(partialCodAdvance)} Advance`
                      : effectivePayment === 'cod'
                        ? 'Place COD Order'
                        : `Pay ${DisplayPriceInRupees(payableAmount)} Securely`}
                </button>
                {effectivePayment === 'partial_cod' && payableAmount > 0 && (
                  <p className='text-xs text-center text-stone-500 mt-2'>Remaining {DisplayPriceInRupees(partialCodBalance)} will be collected on delivery.</p>
                )}
              </div>

              <p className='text-[11px] text-gray-400 text-center mt-3'>
                Secured by Razorpay · 100% payment protection
              </p>
            </div>

            {/* Free Gift Banner */}
            {freeGift && (
              <div className='bg-gradient-to-r from-rose-50 to-pink-50 border border-rose-200 rounded-2xl overflow-hidden'>
                <div className='flex items-center gap-2 bg-rose-500 px-4 py-1.5'>
                  <FaGift className='text-white' size={11} />
                  <p className='text-white text-[11px] font-bold uppercase tracking-wider'>Free Gift Unlocked!</p>
                </div>
                <div className='flex items-center gap-3 px-4 py-3'>
                  <div className='w-12 h-12 rounded-xl bg-white border border-rose-100 overflow-hidden flex-shrink-0'>
                    {freeGift.productId?.image?.[0]
                      ? <img src={freeGift.productId.image[0]} alt={freeGift.productId.name} className='w-full h-full object-contain p-0.5' />
                      : <FaGift className='m-auto mt-3 text-rose-300' size={20} />
                    }
                  </div>
                  <div className='flex-1 min-w-0'>
                    <p className='text-xs font-semibold text-rose-700 line-clamp-1'>{freeGift.title}</p>
                    <p className='text-xs text-gray-600 line-clamp-1 mt-0.5'>{freeGift.productId?.name}</p>
                    {freeGift.minOrderAmount > 0 && (
                      <p className='text-[10px] text-rose-400 mt-0.5'>On orders above ₹{freeGift.minOrderAmount.toLocaleString('en-IN')}</p>
                    )}
                  </div>
                  <div className='flex-shrink-0 text-right'>
                    <span className='line-through text-xs text-gray-400'>₹{freeGift.productId?.price || '—'}</span>
                    <p className='text-sm font-bold text-rose-600'>FREE</p>
                  </div>
                </div>
              </div>
            )}

            {/* Cart Items Preview */}
            <div className='bg-white rounded-2xl border shadow-sm overflow-hidden'>
              <p className='px-4 py-3 font-bold text-gray-800 text-sm border-b'>Items in Order</p>
              <div className='divide-y max-h-72 overflow-y-auto'>
                {cartItemsList.map((item, i) => (
                  <div key={i} className='flex items-center gap-3 px-4 py-3'>
                    <div className='w-12 h-12 rounded-xl bg-gray-50 border overflow-hidden flex-shrink-0'>
                      <img src={item?.variant?.image || item?.productId?.image?.[0]} alt='' className='w-full h-full object-contain p-0.5' />
                    </div>
                    <div className='flex-1 min-w-0'>
                      <p className='text-xs font-medium text-gray-800 line-clamp-1'>{item?.productId?.name}</p>
                      {item?.variant?.name && (
                        <span className='text-[10px] text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-full font-medium'>{item.variant.name}</span>
                      )}
                      <p className='text-xs text-gray-500 mt-0.5'>Qty: {item?.quantity}</p>
                    </div>
                    <p className='text-xs font-bold text-gray-900 flex-shrink-0'>
                      {DisplayPriceInRupees(pricewithDiscount(item?.variant?.price ?? item?.productId?.price, item?.productId?.discount) * item?.quantity)}
                    </p>
                  </div>
                ))}
                {/* Free gift row */}
                {freeGift && (
                  <div className='flex items-center gap-3 px-4 py-3 bg-rose-50'>
                    <div className='w-12 h-12 rounded-xl bg-white border border-rose-100 overflow-hidden flex-shrink-0'>
                      {freeGift.productId?.image?.[0]
                        ? <img src={freeGift.productId.image[0]} alt={freeGift.productId.name} className='w-full h-full object-contain p-0.5' />
                        : <FaGift className='m-auto mt-3 text-rose-300' size={18} />
                      }
                    </div>
                    <div className='flex-1 min-w-0'>
                      <div className='flex items-center gap-1.5 mb-0.5'>
                        <span className='text-[9px] font-bold uppercase bg-rose-500 text-white px-1.5 py-0.5 rounded-full tracking-wide'>Free Gift</span>
                      </div>
                      <p className='text-xs font-medium text-gray-800 line-clamp-1'>{freeGift.productId?.name}</p>
                      <p className='text-xs text-gray-400'>Qty: 1</p>
                    </div>
                    <p className='text-xs font-bold text-rose-600 flex-shrink-0'>₹0</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {openAddress && <AddAddress close={() => setOpenAddress(false)} />}

      {showAddressPopup && (
        <div className='fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4'>
          <div className='bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 flex flex-col items-center gap-4'>
            <div className='w-16 h-16 bg-red-100 rounded-full flex items-center justify-center'>
              <FaMapMarkerAlt className='text-red-500 text-2xl' />
            </div>
            <h2 className='text-lg font-bold text-gray-800 text-center'>Delivery Address Required</h2>
            <p className='text-sm text-gray-500 text-center'>Please select or add a delivery address before placing your order.</p>
            <div className='w-full flex flex-col gap-3 mt-2'>
              {activeAddresses.length > 0 ? (
                <button
                  onClick={() => { setShowAddressPopup(false); document.getElementById('address0')?.click() }}
                  className='w-full btn-primary py-3 rounded-xl font-semibold text-sm'>
                  Select Existing Address
                </button>
              ) : null}
              <button
                onClick={() => { setShowAddressPopup(false); setOpenAddress(true) }}
                className='w-full border-2 border-primary text-primary py-3 rounded-xl font-semibold text-sm hover:bg-primary/5 transition'>
                + Add New Address
              </button>
              <button onClick={() => setShowAddressPopup(false)} className='text-gray-400 text-sm hover:text-gray-600'>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {showOtpModal && (
        <div className='fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4'>
          <div className='bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 flex flex-col items-center gap-4'>
            <div className='w-14 h-14 bg-green-100 rounded-full flex items-center justify-center'>
              <FaMobileAlt className='text-green-600 text-2xl' />
            </div>
            <h2 className='text-lg font-bold text-gray-800'>Verify Your Mobile</h2>
            <p className='text-sm text-gray-500 text-center'>
              We sent a 6-digit OTP to <span className='font-semibold text-gray-700'>+91 {String(otpMobile).replace(/^91/, '')}</span>
            </p>
            <div className='flex gap-2 mt-1'>
              {otpDigits.map((digit, i) => (
                <input
                  key={i}
                  ref={otpRefs[i]}
                  type='text'
                  inputMode='numeric'
                  maxLength={1}
                  value={digit}
                  onChange={e => handleOtpDigitChange(i, e.target.value)}
                  onKeyDown={e => handleOtpKeyDown(i, e)}
                  className='w-10 h-12 text-center text-xl font-bold border-2 rounded-xl outline-none focus:border-primary transition-colors'
                />
              ))}
            </div>
            <button
              onClick={handleOtpVerify}
              disabled={otpVerifyLoading || otpDigits.join('').length !== 6}
              className='w-full bg-primary text-white font-bold py-3 rounded-xl mt-1 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed hover:bg-primary/90 transition-all'
            >
              {otpVerifyLoading ? (
                <>
                  <svg className='animate-spin h-5 w-5' xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24'>
                    <circle className='opacity-25' cx='12' cy='12' r='10' stroke='currentColor' strokeWidth='4'/>
                    <path className='opacity-75' fill='currentColor' d='M4 12a8 8 0 018-8v8z'/>
                  </svg>
                  Verifying...
                </>
              ) : 'Verify & Place Order'}
            </button>
            <div className='text-sm text-gray-500'>
              {otpResendTimer > 0 ? (
                <span>Resend OTP in <span className='font-semibold text-primary'>{otpResendTimer}s</span></span>
              ) : (
                <button onClick={handleOtpResend} className='text-primary font-semibold hover:underline'>
                  Resend OTP
                </button>
              )}
            </div>
            <button
              onClick={() => setShowOtpModal(false)}
              className='text-xs text-gray-400 hover:text-gray-600 mt-1'
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

export default CheckoutPage