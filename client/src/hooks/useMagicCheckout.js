import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import toast from 'react-hot-toast'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import AxiosToastError from '../utils/AxiosToastError'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { useGlobalContext } from '../provider/GlobalProvider'

const loadRazorpayScript = () => new Promise((resolve) => {
  if (window.Razorpay) { resolve(true); return }
  document.getElementById('razorpay-script')?.remove()
  const script = document.createElement('script')
  script.id = 'razorpay-script'
  script.src = 'https://checkout.razorpay.com/v1/magic-checkout.js'
  script.onload = () => resolve(true)
  script.onerror = () => resolve(false)
  document.body.appendChild(script)
})

export const COD_FEE = 20

// Delivery quote for the selected/default saved address, using the same
// zone selection as checkout pricing. deliveryKnown=false means no saved
// address/PIN yet: delivery is calculated in the Magic popup, so the UI
// must not promise an exact total or "free" delivery.
// pincodeOverride: PIN typed in the bag when the customer has no saved
// address yet — delivery is quoted for it so wallet can apply; the full
// address is still collected before/at checkout. refreshKey re-reads
// saved addresses after an inline address save.
export const useDeliveryQuote = (merchandiseTotal, { pincodeOverride = '', refreshKey = 0 } = {}) => {
  const user = useSelector(state => state.user)
  const [quote, setQuote] = useState({ deliveryCharge: 0, deliveryKnown: false, pincode: '', hasSavedAddress: false })
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!user?._id || !(merchandiseTotal > 0)) {
        if (!cancelled) setQuote({ deliveryCharge: 0, deliveryKnown: false, pincode: '', hasSavedAddress: false })
        return
      }
      try {
        const addressRes = await Axios({ ...SummaryApi.getAddress }).catch(() => null)
        const addresses = addressRes?.data?.data || []
        const selected = addresses.find(address => address.status !== false) || null
        const hasSavedAddress = Boolean(selected?._id)
        const pincode = String(selected?.pincode || pincodeOverride || '').trim()
        if (!/^[1-9]\d{5}$/.test(pincode)) {
          if (!cancelled) setQuote({ deliveryCharge: 0, deliveryKnown: false, pincode: '', hasSavedAddress })
          return
        }
        const pinRes = await Axios({ ...SummaryApi.checkPincode, data: { pincode, cartAmount: merchandiseTotal } })
        const charge = Number(pinRes.data?.data?.deliveryCharge)
        if (!cancelled) {
          setQuote(Number.isFinite(charge)
            ? { deliveryCharge: Math.max(0, charge), deliveryKnown: true, pincode, hasSavedAddress }
            : { deliveryCharge: 0, deliveryKnown: false, pincode: '', hasSavedAddress })
        }
      } catch {
        if (!cancelled) setQuote({ deliveryCharge: 0, deliveryKnown: false, pincode: '', hasSavedAddress: false })
      }
    }
    load()
    return () => { cancelled = true }
  }, [merchandiseTotal, user?._id, pincodeOverride, refreshKey])
  return quote
}

const successState = (order, address, items, total, method) => {
  const rawStatus = order?.payment_status || method || ''
  const isCod = /COD|CASH/i.test(String(rawStatus))
  const isWallet = String(rawStatus).toUpperCase() === 'WALLET'
  const grandTotal = order?.totalAmt ?? total ?? 0
  const codFee = order?.codFee || (isCod ? COD_FEE : 0)
  return {
    order,
    orderId: order?.orderId,
    address: order?.delivery_address_snapshot || address,
    items,
    totalAmt: grandTotal,
    totalAmount: grandTotal,
    paymentMethod: isWallet ? 'WALLET' : isCod ? 'COD' : 'ONLINE',
    walletDeduction: order?.walletDeduction || 0,
    payment_status: rawStatus,
    prepaidAmount: order?.prepaidAmount || 0,
    codAmount: order?.codAmount > 0 ? order.codAmount : (isCod ? grandTotal + codFee : 0),
    codFee,
    deliveryCharge: order?.deliveryCharge || 0,
    subTotalAmt: order?.subTotalAmt || 0,
    bundleDiscount: order?.bundleDiscount || 0,
    couponDiscount: order?.couponDiscount || 0,
    couponCode: order?.couponCode || '',
  }
}

export const useMagicCheckout = () => {
  const navigate = useNavigate()
  const user = useSelector(state => state.user)
  const siteName = useSelector(state => state.site.name) || 'Akshara Collection'
  const { fetchCartItem, fetchOrder } = useGlobalContext()
  const [opening, setOpening] = useState(false)

  const openMagicCheckout = useCallback(async ({ onBeforeOpen, useWallet, walletAmount = 0, walletCoversFull = false, pincode = '', couponCode = '' } = {}) => {
    if (!user?._id) {
      toast.error('Please login to checkout')
      navigate('/login')
      return false
    }
    if (opening) return false
    setOpening(true)
    try {
      // Always use fresh cart/address data. Wallet applied in the bag
      // reduces the payable amount (server re-quotes from the DB
      // balance; the amount sent is only a cap). If wallet covers the
      // full total the order is placed without Razorpay; otherwise the
      // remainder is paid online in full or Cash on Delivery (+ ₹20
      // COD fee) in Magic Checkout. A coupon selected in the bag is
      // sent as a code only (server re-quotes the discount and folds
      // it into the Razorpay order amount); coupons can also be
      // applied inside the popup. Coupon and wallet never combine.
      const [cartRes, addressRes] = await Promise.all([
        Axios({ ...SummaryApi.getCartItem }),
        Axios({ ...SummaryApi.getAddress }).catch(() => null),
      ])
      const cartItems = cartRes.data?.data || []
      if (!cartItems.length) {
        toast.error('Your bag is empty')
        setOpening(false)
        return false
      }
      const grossTotalPrice = cartItems.reduce((sum, item) => {
        const basePrice = item?.variant?.price ?? item?.productId?.price ?? 0
        return sum + pricewithDiscount(basePrice, item?.productId?.discount) * (item.quantity || 1)
      }, 0)
      const bundleDiscount = Math.max(0, Number(cartRes.data?.bundleDiscount) || 0)
      const totalPrice = Math.max(0, grossTotalPrice - bundleDiscount)
      if (totalPrice <= 0) {
        toast.error('Your bag total is invalid. Please review your bag.')
        setOpening(false)
        return false
      }
      const checkoutItems = cartItems.map(item => ({ productId: item?.productId?._id || item?.productId, variant: { name: item?.variant?.name || '' }, quantity: item.quantity || 1 }))
      const addresses = addressRes?.data?.data || []
      const selectedAddr = addresses.find(address => address.status !== false) || null
      // Buy Now / checkout page don't pass wallet options: auto-apply
      // wallet (same default as the bag toggle) when a saved address
      // makes delivery known. The server re-quotes the real balance;
      // if wallet covers everything it returns walletOnly and the
      // order is placed without the popup. Without a saved address
      // wallet stays off here — the bag pincode flow covers that.
      const autoWallet = useWallet === undefined && !couponCode
      if (autoWallet) {
        useWallet = false
        if (selectedAddr?._id) {
          const walletRes = await Axios({ ...SummaryApi.getWallet }).catch(() => null)
          const balance = Math.max(0, Number(walletRes?.data?.data?.balance) || 0)
          if (balance > 0) { useWallet = true; walletAmount = balance }
        }
      }
      const checkoutAttemptId = (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

      const placeWalletOrder = async () => {
        const toastId = toast.loading('Placing your order — paying from wallet...')
        try {
          const res = await Axios({
            ...SummaryApi.walletPlaceOrder,
            data: { list_items: checkoutItems, addressId: selectedAddr?._id, useWallet: true, walletAmount, checkoutAttemptId },
          })
          toast.dismiss(toastId)
          if (!res.data.success) return { placed: false }
          const order = res.data.data
          toast.success(`Order placed! ${DisplayPriceInRupees(order.walletDeduction || walletAmount)} paid from wallet.`)
          if (fetchCartItem) fetchCartItem()
          if (fetchOrder) fetchOrder()
          if (onBeforeOpen) onBeforeOpen()
          navigate('/success', { state: successState(order, selectedAddr, cartItems, order.totalAmt, order.payment_status) })
          return { placed: true }
        } catch (error) {
          toast.dismiss(toastId)
          // Balance/delivery changed: fall back to Razorpay for the rest.
          if (error?.response?.data?.code === 'WALLET_INSUFFICIENT_FULL') return { placed: false, insufficient: true }
          throw error
        }
      }
      if (useWallet && walletCoversFull && selectedAddr?._id) {
        const walletResult = await placeWalletOrder()
        if (walletResult.placed) { setOpening(false); return true }
      }

      const scriptLoaded = await loadRazorpayScript()
      if (!scriptLoaded) { toast.error('Failed to load Razorpay. Check your internet connection.'); setOpening(false); return false }
      const configRes = await Axios({ url: '/api/config/razorpay-key', method: 'get' })
      const razorpayKeyId = configRes.data?.keyId
      if (!razorpayKeyId) { toast.error('Razorpay is not configured. Please contact support.'); setOpening(false); return false }
      // Popup key comes only from the server env (no VITE_ key, no
      // hardcoded fallback). Test key on the live domain means the
      // backend env holds test credentials: popup shows Test Mode and
      // Razorpay calls the Test-mode Magic callback URLs, so Live
      // coupon/shipping URLs appear to do nothing.
      if (razorpayKeyId.startsWith('rzp_test_') && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
        console.error('[checkout] Razorpay TEST key served on live domain. Set live RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET in backend hosting env.')
      }

      const toastId = toast.loading(useWallet ? 'Opening secure checkout for the remaining amount...' : 'Opening secure checkout — pay online in full or choose Cash on Delivery...')
      const response = await Axios({ ...SummaryApi.razorpayOrder, data: { list_items: checkoutItems, addressId: selectedAddr?._id, useWallet, walletAmount, couponCode: couponCode || undefined, pincode: selectedAddr ? undefined : pincode || undefined } })
      toast.dismiss(toastId)
      if (!response.data.success) { toast.error('Failed to create payment order.'); setOpening(false); return false }
      const checkout = response.data.checkout || {}
      if (checkout.walletOnly) {
        if (checkout.needsAddress || !selectedAddr?._id || autoWallet) {
          // Full-wallet orders are only placed from the bag, where the
          // customer sees the wallet amount + address and taps Place
          // Order. Buy Now / checkout page never debit silently.
          toast('Your wallet covers the full amount. Review it in your bag and tap Place Order.', { duration: 6000 })
          setOpening(false)
          navigate('/cart')
          return false
        }
        // Server says wallet covers everything (balance/delivery changed
        // since the bag quote): place without the popup.
        const walletResult = await placeWalletOrder()
        if (walletResult.placed) { setOpening(false); return true }
        toast.error('Wallet balance changed. Please review your bag and try again.')
        setOpening(false)
        return false
      }
      const razorpayOrder = response.data.data
      const codFee = Number(checkout.codFee) || COD_FEE
      const grandTotalAmt = Number(checkout.grandTotalAmt) || totalPrice
      const walletDeduction = Math.max(0, Number(checkout.walletDeduction) || 0)
      const remainderAmt = Number.isFinite(Number(checkout.remainderAmt)) ? Number(checkout.remainderAmt) : grandTotalAmt
      const codBalance = Number(checkout.codBalance) || remainderAmt + codFee
      const deliveryKnown = checkout.deliveryKnown === true
      const deliveryCharge = Math.max(0, Number(checkout.deliveryCharge) || 0)
      if (Number(razorpayOrder.amount) !== Math.round(remainderAmt * 100)) {
        toast.error('Checkout order amount is incorrect. Please contact support.')
        setOpening(false)
        return false
      }
      // Exact COD collectible only when delivery was quoted from the
      // saved address. Otherwise the popup shipping callback adds the
      // zone charge, so say "plus delivery" instead of a stale figure.
      const paymentText = checkout.disclosure || (deliveryKnown
        ? `Pay ₹${remainderAmt} online in full, or ₹${codBalance} Cash on Delivery (including ₹${codFee} COD fee${deliveryCharge ? ` and ₹${deliveryCharge} delivery` : ''}).`
        : `Pay online in full, or Cash on Delivery (order total plus delivery for your PIN and ₹${codFee} COD fee).`)
      toast(paymentText, { duration: 6000 })
      const customerMobile = user?.mobile || selectedAddr?.mobile || ''
      const customerName = user?.name || selectedAddr?.name || ''
      const customerEmail = user?.email || ''

      const options = {
        key: razorpayKeyId,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
        name: siteName,
        description: paymentText,
        image: '/favicon.svg',
        order_id: razorpayOrder.id,
        one_click_checkout: true,
        // Coupon section in the popup whenever wallet is not applied
        // and no bag coupon is already folded into the order amount
        // (offering it again would double-discount). The bag coupon
        // list is the primary surface on mobile.
        show_coupons: walletDeduction <= 0 && !checkout.couponCode,
        ...(response.data.freeGift && {
          promotional_tag: [{ tag: 'free gift item', variant_id: response.data.freeGift.giftVariantId }],
        }),
        prefill: {
          name: customerName,
          email: customerEmail,
          contact: customerMobile ? `+91${String(customerMobile).replace(/\D/g, '').slice(-10)}` : '',
        },
        handler: async (paymentResponse) => {
          setOpening(false)
          try {
            if (!paymentResponse.razorpay_payment_id) {
              toast.error('Payment was not completed. Please try again.')
              return
            }
            const verifyToastId = toast.loading('Confirming your order...')
            const verifyRes = await Axios({
              ...SummaryApi.razorpayVerify,
              data: {
                razorpay_order_id: paymentResponse.razorpay_order_id,
                razorpay_payment_id: paymentResponse.razorpay_payment_id,
                razorpay_signature: paymentResponse.razorpay_signature,
                list_items: checkoutItems,
                addressId: selectedAddr?._id,
              },
            })
            toast.dismiss(verifyToastId)
            if (verifyRes.data.success) {
              const order = verifyRes.data.data
              toast.success(order.payment_status === 'CASH ON DELIVERY'
                ? `Order placed! ${DisplayPriceInRupees(order.codAmount || codBalance)} payable on delivery.`
                : `Order placed! ${DisplayPriceInRupees(order.prepaidAmount || remainderAmt)} paid online${order.walletDeduction > 0 ? `, ${DisplayPriceInRupees(order.walletDeduction)} from wallet` : ''}.`)
              if (fetchCartItem) fetchCartItem()
              if (fetchOrder) fetchOrder()
              navigate('/success', { state: successState(order, selectedAddr, cartItems, order.totalAmt, order.payment_status) })
            } else toast.error('Payment verification failed.')
          } catch (error) {
            toast.dismiss()
            AxiosToastError(error)
          }
        },
        theme: { color: '#789575' },
        modal: { ondismiss: () => { setOpening(false); toast('Checkout closed. Your bag is saved.') }, escape: true },
      }

      if (onBeforeOpen) onBeforeOpen()
      const razorpay = new window.Razorpay(options)
      razorpay.on('payment.failed', () => {
        setOpening(false)
        toast.error('Payment failed. Please try again, or choose Cash on Delivery.')
      })
      razorpay.open()
      return true
    } catch (error) {
      toast.dismiss()
      setOpening(false)
      AxiosToastError(error)
      return false
    }
  }, [fetchCartItem, fetchOrder, navigate, opening, siteName, user])

  return { openMagicCheckout, opening }
}
