import { useCallback, useState } from 'react'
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

const successState = (order, address, items, total, method) => ({
  order,
  orderId: order?.orderId,
  address: order?.delivery_address_snapshot || address,
  items,
  totalAmt: order?.totalAmt ?? total,
  paymentMethod: order?.payment_status || method,
  prepaidAmount: order?.prepaidAmount || 0,
  codAmount: order?.codAmount || 0,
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
      // Always use fresh cart/wallet/address data. There is no website
      // checkout page: address, coupon and payment choice are handled
      // inside Razorpay Magic Checkout.
      const [cartRes, walletRes, addressRes] = await Promise.all([
        Axios({ ...SummaryApi.getCartItem }),
        Axios({ ...SummaryApi.getWallet }).catch(() => null),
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
      const checkoutItems = cartItems.map(item => ({ productId: item?.productId?._id || item?.productId, variant: { name: item?.variant?.name || '' }, quantity: item.quantity || 1 }))
      const walletBalance = Number(walletRes?.data?.data?.balance || 0)
      const walletDeduction = Math.min(walletBalance, totalPrice)
      const payableAmount = Math.max(0, totalPrice - walletDeduction)
      const addresses = addressRes?.data?.data || []
      const selectedAddr = addresses.find(address => address.status) || addresses[0] || null

      if (payableAmount <= 0) {
        if (!selectedAddr?._id) {
          toast.error('Please add a delivery address in your account first')
          navigate('/dashboard/address')
          setOpening(false)
          return false
        }
        const response = await Axios({
          ...SummaryApi.CashOnDeliveryOrder,
          data: {
            list_items: checkoutItems,
            addressId: selectedAddr._id,
            walletDeduction,
            walletOnly: true,
            paymentMethod: 'WALLET',
          },
        })
        if (response.data.success) {
          toast.success('Order placed using wallet balance!')
          if (fetchCartItem) fetchCartItem()
          if (fetchOrder) fetchOrder()
          navigate('/success', { state: successState(response.data.data, selectedAddr, cartItems, 0, 'Wallet') })
          setOpening(false)
          return true
        }
        setOpening(false)
        return false
      }

      const scriptLoaded = await loadRazorpayScript()
      if (!scriptLoaded) { toast.error('Failed to load Razorpay. Check your internet connection.'); setOpening(false); return false }
      const configRes = await Axios({ url: '/api/config/razorpay-key', method: 'get' })
      const razorpayKeyId = configRes.data?.keyId
      if (!razorpayKeyId) { toast.error('Razorpay is not configured. Please contact support.'); setOpening(false); return false }

      const toastId = toast.loading('Opening Razorpay Magic Checkout...')
      const response = await Axios({ ...SummaryApi.razorpayOrder, data: { list_items: checkoutItems, addressId: selectedAddr?._id, walletDeduction } })
      toast.dismiss(toastId)
      if (!response.data.success) { toast.error('Failed to create payment order.'); setOpening(false); return false }
      if (response.data.data?.walletOnly) {
        if (!selectedAddr?._id) { toast.error('Please add a delivery address in your account first'); navigate('/dashboard/address'); setOpening(false); return false }
        const walletRes2 = await Axios({ ...SummaryApi.CashOnDeliveryOrder, data: { list_items: checkoutItems, addressId: selectedAddr._id, walletDeduction, walletOnly: true, paymentMethod: 'WALLET' } })
        if (walletRes2.data.success) {
          toast.success('Order placed using wallet balance!')
          if (fetchCartItem) fetchCartItem()
          if (fetchOrder) fetchOrder()
          navigate('/success', { state: successState(walletRes2.data.data, selectedAddr, cartItems, 0, 'Wallet') })
          setOpening(false)
          return true
        }
        setOpening(false)
        return false
      }
      const razorpayOrder = response.data.data
      const customerMobile = user?.mobile || selectedAddr?.mobile || ''
      const customerName = user?.name || selectedAddr?.name || ''
      const customerEmail = user?.email || ''

      const options = {
        key: razorpayKeyId,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
        name: siteName,
        description: 'Order Payment',
        image: '/favicon.svg',
        order_id: razorpayOrder.id,
        one_click_checkout: true,
        show_coupons: true,
        prefill: {
          name: customerName,
          email: customerEmail,
          contact: customerMobile ? `+91${String(customerMobile).replace(/\D/g, '').slice(-10)}` : '',
          ...(response.data.freeGift && {
            promotional_tag: [{ tag: 'free gift item', variant_id: response.data.freeGift.giftVariantId }],
          }),
        },
        ...(selectedAddr && {
          customer_details: {
            name: customerName,
            contact: customerMobile ? `+91${String(customerMobile).replace(/\D/g, '').slice(-10)}` : '',
            email: customerEmail,
            shipping_address: {
              line1: selectedAddr.address_line || '',
              line2: selectedAddr.landmark || '',
              city: selectedAddr.city || '',
              state: selectedAddr.state || '',
              zipcode: String(selectedAddr.pincode || ''),
              country: 'IN',
            },
          },
        }),
        config: {
          display: {
            blocks: {
              cod: { name: 'Cash on Delivery', instruments: [{ method: 'cod' }] },
            },
            sequence: ['block.cod'],
            preferences: { show_default_blocks: true },
          },
        },
        handler: async (paymentResponse) => {
          setOpening(false)
          try {
            if (!paymentResponse.razorpay_payment_id) {
              const codToastId = toast.loading('Placing COD order...')
              const codRes = await Axios({
                ...SummaryApi.CashOnDeliveryOrder,
                data: {
                  list_items: checkoutItems,
                  addressId: selectedAddr?._id,
                  walletDeduction,
                  razorpay_order_id: paymentResponse.razorpay_order_id || razorpayOrder.id,
                },
              })
              toast.dismiss(codToastId)
              if (codRes.data.success) {
                toast.success('COD order placed successfully!')
                if (fetchCartItem) fetchCartItem()
                if (fetchOrder) fetchOrder()
                navigate('/success', { state: successState(codRes.data.data, selectedAddr, cartItems, payableAmount, 'COD') })
              } else toast.error('Failed to place COD order.')
              return
            }

            const verifyToastId = toast.loading('Verifying payment...')
            const verifyRes = await Axios({
              ...SummaryApi.razorpayVerify,
              data: {
                razorpay_order_id: paymentResponse.razorpay_order_id,
                razorpay_payment_id: paymentResponse.razorpay_payment_id,
                razorpay_signature: paymentResponse.razorpay_signature,
                list_items: checkoutItems,
                addressId: selectedAddr?._id,
                walletDeduction,
              },
            })
            toast.dismiss(verifyToastId)
            if (verifyRes.data.success) {
              const status = verifyRes.data.data?.payment_status
              toast.success(status === 'PARTIAL COD'
                ? `Partial COD order placed! ${DisplayPriceInRupees(verifyRes.data.data.prepaidAmount || 0)} paid online, ${DisplayPriceInRupees(verifyRes.data.data.codAmount || 0)} on delivery.`
                : status === 'CASH ON DELIVERY'
                  ? 'COD order placed successfully!'
                  : 'Payment successful! Order placed.')
              if (fetchCartItem) fetchCartItem()
              if (fetchOrder) fetchOrder()
              navigate('/success', { state: successState(verifyRes.data.data, selectedAddr, cartItems, payableAmount, status || 'Razorpay') })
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
        toast.error('Payment failed. Please try again or choose Cash on Delivery.')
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
