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

export const PARTIAL_COD_ADVANCE = 199
export const PARTIAL_COD_FEE = 20

// Delivery quote for the selected/default saved address, using the same
// zone selection as checkout pricing. deliveryKnown=false means no saved
// address/PIN yet: delivery is calculated in the Magic popup and added
// to the balance, so the UI must not promise an exact balance or "free".
export const useDeliveryQuote = (merchandiseTotal) => {
  const user = useSelector(state => state.user)
  const [quote, setQuote] = useState({ deliveryCharge: 0, deliveryKnown: false, pincode: '' })
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!user?._id || !(merchandiseTotal > 0)) {
        if (!cancelled) setQuote({ deliveryCharge: 0, deliveryKnown: false, pincode: '' })
        return
      }
      try {
        const addressRes = await Axios({ ...SummaryApi.getAddress })
        const addresses = addressRes.data?.data || []
        const selected = addresses.find(address => address.status) || addresses[0] || null
        const pincode = String(selected?.pincode || '').trim()
        if (!/^[1-9]\d{5}$/.test(pincode)) {
          if (!cancelled) setQuote({ deliveryCharge: 0, deliveryKnown: false, pincode: '' })
          return
        }
        const pinRes = await Axios({ ...SummaryApi.checkPincode, data: { pincode, cartAmount: merchandiseTotal } })
        const charge = Number(pinRes.data?.data?.deliveryCharge)
        if (!cancelled) {
          setQuote(Number.isFinite(charge)
            ? { deliveryCharge: Math.max(0, charge), deliveryKnown: true, pincode }
            : { deliveryCharge: 0, deliveryKnown: false, pincode: '' })
        }
      } catch {
        if (!cancelled) setQuote({ deliveryCharge: 0, deliveryKnown: false, pincode: '' })
      }
    }
    load()
    return () => { cancelled = true }
  }, [merchandiseTotal, user?._id])
  return quote
}

const successState = (order, address, items, total, method) => ({
  order,
  orderId: order?.orderId,
  address: order?.delivery_address_snapshot || address,
  items,
  totalAmt: order?.totalAmt ?? total,
  paymentMethod: order?.payment_status || method,
  prepaidAmount: order?.prepaidAmount || 0,
  codAmount: order?.codAmount || 0,
  codFee: order?.codFee || 0,
  deliveryCharge: order?.deliveryCharge || 0,
  subTotalAmt: order?.subTotalAmt || 0,
  bundleDiscount: order?.bundleDiscount || 0,
})

export const useMagicCheckout = () => {
  const navigate = useNavigate()
  const user = useSelector(state => state.user)
  const siteName = useSelector(state => state.site.name) || 'Akshara Collection'
  const { fetchCartItem, fetchOrder } = useGlobalContext()
  const [opening, setOpening] = useState(false)

  const openMagicCheckout = useCallback(async ({ onBeforeOpen } = {}) => {
    if (!user?._id) {
      toast.error('Please login to checkout')
      navigate('/login')
      return false
    }
    if (opening) return false
    setOpening(true)
    try {
      // Always use fresh cart/address data. Native Razorpay Magic Partial
      // COD only: the Razorpay order amount is the full order value
      // excluding the COD fee; Razorpay captures the fixed ₹199 advance
      // and the balance + COD fee is paid on delivery. Wallet, loyalty,
      // coupons and full COD are not used.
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
      if (totalPrice <= PARTIAL_COD_ADVANCE) {
        toast.error(`Partial COD needs an order total above ₹${PARTIAL_COD_ADVANCE}. Please add another saree or contact support.`)
        setOpening(false)
        return false
      }
      const checkoutItems = cartItems.map(item => ({ productId: item?.productId?._id || item?.productId, variant: { name: item?.variant?.name || '' }, quantity: item.quantity || 1 }))
      const addresses = addressRes?.data?.data || []
      const selectedAddr = addresses.find(address => address.status) || addresses[0] || null

      const scriptLoaded = await loadRazorpayScript()
      if (!scriptLoaded) { toast.error('Failed to load Razorpay. Check your internet connection.'); setOpening(false); return false }
      const configRes = await Axios({ url: '/api/config/razorpay-key', method: 'get' })
      const razorpayKeyId = configRes.data?.keyId
      if (!razorpayKeyId) { toast.error('Razorpay is not configured. Please contact support.'); setOpening(false); return false }

      const toastId = toast.loading(`Opening Partial COD checkout — pay ₹${PARTIAL_COD_ADVANCE} now, balance on delivery...`)
      const response = await Axios({ ...SummaryApi.razorpayOrder, data: { list_items: checkoutItems, addressId: selectedAddr?._id } })
      toast.dismiss(toastId)
      if (!response.data.success) { toast.error('Failed to create payment order.'); setOpening(false); return false }
      const razorpayOrder = response.data.data
      const partialCod = response.data.partialCod || {}
      const advanceAmount = Number(partialCod.advanceAmount) || PARTIAL_COD_ADVANCE
      const codFee = Number(partialCod.codFee) || PARTIAL_COD_FEE
      const grandTotalAmt = Number(partialCod.grandTotalAmt) || totalPrice
      const codBalance = Number(partialCod.codBalance) || Math.max(0, grandTotalAmt - advanceAmount + codFee)
      const deliveryKnown = partialCod.deliveryKnown === true
      const deliveryCharge = Math.max(0, Number(partialCod.deliveryCharge) || 0)
      if (advanceAmount !== PARTIAL_COD_ADVANCE || Number(razorpayOrder.amount) !== Math.round(grandTotalAmt * 100)) {
        toast.error('Partial COD order amount is incorrect. Please contact support.')
        setOpening(false)
        return false
      }
      // Exact balance only when delivery was quoted from the saved
      // address. Otherwise the popup shipping callback adds the zone
      // charge to the balance, so say "plus delivery" instead of a
      // stale exact figure.
      const balanceText = deliveryKnown
        ? `Pay ₹${codBalance} on delivery (including ₹${codFee} COD fee${deliveryCharge ? ` and ₹${deliveryCharge} delivery` : ''}). Order total ₹${grandTotalAmt} excluding COD fee.`
        : `Pay ₹${codBalance} plus any delivery charge for your PIN on delivery (including ₹${codFee} COD fee).`
      toast(`Partial COD: Pay ₹${advanceAmount} advance now. ${balanceText}`, { duration: 6000 })
      const customerMobile = user?.mobile || selectedAddr?.mobile || ''
      const customerName = user?.name || selectedAddr?.name || ''
      const customerEmail = user?.email || ''

      const options = {
        key: razorpayKeyId,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
        name: siteName,
        description: `Partial COD — pay ₹${advanceAmount} advance now, ${balanceText}`,
        image: '/favicon.svg',
        order_id: razorpayOrder.id,
        one_click_checkout: true,
        show_coupons: false,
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
              toast.error(`Full Cash on Delivery is not available. Please pay the ₹${advanceAmount} Partial COD advance online.`)
              return
            }
            const verifyToastId = toast.loading('Verifying Partial COD advance...')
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
              toast.success(`Partial COD order placed! ${DisplayPriceInRupees(order.prepaidAmount || advanceAmount)} paid online, ${DisplayPriceInRupees(order.codAmount || codBalance)} payable on delivery.`)
              if (fetchCartItem) fetchCartItem()
              if (fetchOrder) fetchOrder()
              navigate('/success', { state: successState(order, selectedAddr, cartItems, grandTotalAmt, 'PARTIAL COD') })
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
        toast.error(`Payment failed. Please try again to pay the ₹${advanceAmount} Partial COD advance.`)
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
