import React, { useEffect, useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import BackButton from '../components/BackButton'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import { valideURLConvert } from '../utils/valideURLConvert'
import toast from 'react-hot-toast'
import AdminConfirmModal, { AdminErrorState } from '../components/AdminConfirmModal'
import { apiErrorMessage, downloadCsv, ensureSuccess } from '../utils/adminHelpers'
import {
  FaBoxOpen, FaSearch, FaChevronLeft, FaChevronRight, FaFilter,
  FaCheckCircle, FaMoneyBillWave, FaCreditCard, FaTruck, FaTimes,
  FaUser, FaPhone, FaMapMarkerAlt, FaTag, FaPrint, FaUndoAlt, FaGift, FaDownload
} from 'react-icons/fa'
import {
  MdAccessTime, MdDone, MdInventory, MdPending, MdEdit, MdSave,
  MdClose, MdLocalShipping, MdDeliveryDining, MdEmail, MdAccountBalanceWallet
} from 'react-icons/md'

const STATUS_OPTIONS = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled']

const statusConfig = {
  'Pending':          { color: 'bg-yellow-50 text-yellow-700 border-yellow-200',   dot: 'bg-yellow-400', icon: <MdPending size={12} /> },
  'Confirmed':        { color: 'bg-blue-50 text-blue-700 border-blue-200',          dot: 'bg-blue-400',   icon: <FaCheckCircle size={10} /> },
  'Shipped':          { color: 'bg-indigo-50 text-indigo-700 border-indigo-200',    dot: 'bg-indigo-400', icon: <MdInventory size={12} /> },
  'Out for Delivery': { color: 'bg-purple-50 text-purple-700 border-purple-200',   dot: 'bg-purple-400', icon: <FaTruck size={11} /> },
  'Delivered':        { color: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-400',icon: <MdDone size={13} /> },
  'Cancelled':        { color: 'bg-red-50 text-red-700 border-red-200',             dot: 'bg-red-400',    icon: <FaTimes size={10} /> },
}

const statusSteps = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered']

const fmt = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const fmtFull = (d) => d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
const fmtRel = (d) => {
  if (!d) return ''
  const diff = Math.floor((Date.now() - new Date(d)) / 60000)
  if (diff < 1) return 'Just now'
  if (diff < 60) return `${diff}m ago`
  if (diff < 1440) return `${Math.floor(diff/60)}h ago`
  if (diff < 10080) return `${Math.floor(diff/1440)}d ago`
  return fmt(d)
}

const StatusBadge = ({ status }) => {
  const cfg = statusConfig[status] || statusConfig['Pending']
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cfg.color}`}>
      {cfg.icon} {status || 'Pending'}
    </span>
  )
}

const PaymentBadge = ({ order, status }) => {
  const raw = status || order?.payment_status || ''
  if (!raw) return null
  const s = String(raw).toUpperCase()
  const delivered = order?.orderStatus === 'Delivered'
  const cancelled = order?.orderStatus === 'Cancelled'
  const badge = (cls, icon, label) => (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}>
      {icon}{label}
    </span>
  )
  if (s.includes('REFUND') || String(order?.refundStatus || '').toUpperCase() === 'REFUNDED') {
    return badge('bg-[#f7f8ec] text-[#4f6b4e] border-[#E5E8CE]', <FaUndoAlt size={9} />, 'Refunded')
  }
  if (s === 'CASH ON DELIVERY' || s === 'COD') {
    if (delivered) return badge('bg-green-50 text-green-700 border-green-200', <FaMoneyBillWave size={9} />, 'COD paid')
    if (cancelled) return badge('bg-gray-50 text-gray-500 border-gray-200', <FaMoneyBillWave size={9} />, 'COD · cancelled')
    const due = order?.codAmount > 0 ? order.codAmount : (order?.totalAmt || 0) + (order?.codFee || 20)
    return badge('bg-amber-50 text-amber-700 border-amber-200', <FaMoneyBillWave size={9} />, due ? `COD due ${DisplayPriceInRupees(due)}` : 'COD due')
  }
  if (s === 'PARTIAL COD' || s === 'PARTIAL_COD') {
    if (delivered) return badge('bg-green-50 text-green-700 border-green-200', <FaCreditCard size={9} />, 'Partial COD paid')
    return badge('bg-indigo-50 text-indigo-700 border-indigo-200', <FaCreditCard size={9} />,
      order?.codAmount ? `Partial COD · ${DisplayPriceInRupees(order.codAmount)} due` : 'Partial COD')
  }
  if (s === 'WALLET') {
    return badge('bg-blue-50 text-blue-700 border-blue-200', <MdAccountBalanceWallet size={10} />, 'Wallet paid')
  }
  if (s === 'PAID' || s === 'ONLINE' || s === 'PREPAID') {
    return badge('bg-green-50 text-green-700 border-green-200', <FaCreditCard size={9} />, order?.walletDeduction > 0 ? 'Wallet + Paid online' : 'Paid online')
  }
  if (s.includes('PENDING') || s.includes('UNPAID') || s.includes('FAILED')) {
    return badge('bg-red-50 text-red-700 border-red-200', <FaCreditCard size={9} />, 'Payment pending')
  }
  return badge('bg-gray-50 text-gray-600 border-gray-200', <FaCreditCard size={9} />, raw)
}

/* ─────────── FULL ORDER DETAIL DRAWER ─────────── */
const OrderDetailDrawer = ({ orderId, onClose, onStatusUpdate }) => {
  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [editingStatus, setEditingStatus] = useState(false)
  const [newStatus, setNewStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [shipping, setShipping] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [confirmAction, setConfirmAction] = useState(null) // { type: 'status'|'cancel'|'courier', status?, courier? }
  const [tracking, setTracking] = useState(null)
  const [trackingBusy, setTrackingBusy] = useState(false)

  const fetchOrder = async () => {
    if (!orderId) return
    try {
      setLoading(true)
      setLoadError('')
      const res = await Axios({
        ...SummaryApi.getAdminOrderDetail,
        params: { orderId }
      })
      const data = ensureSuccess(res, 'Failed to load order details')
      setOrder(data.data)
      setNewStatus(data.data.orderStatus)
    } catch (e) {
      setLoadError(apiErrorMessage(e, 'Failed to load order details'))
    } finally { setLoading(false) }
  }

  useEffect(() => { fetchOrder() }, [orderId])

  const applyStatus = async (status, reason) => {
    setSaving(true)
    try {
      let res
      if (status === 'Cancelled') {
        res = await Axios({
          ...SummaryApi.adminCancelOrder,
          url: `${SummaryApi.adminCancelOrder.url}/${order._id}`,
          data: { reason, confirm: true },
        })
      } else {
        res = await Axios({
          ...SummaryApi.updateOrderStatusAdmin,
          url: `${SummaryApi.updateOrderStatusAdmin.url}/${order._id}`,
          data: { status },
        })
      }
      const data = ensureSuccess(res, 'Failed to update status')
      toast.success(data.message || (status === 'Cancelled' ? 'Order cancelled' : 'Status updated'))
      setOrder(o => ({ ...o, ...(data.data || {}), orderStatus: data.data?.orderStatus || status }))
      setNewStatus(data.data?.orderStatus || status)
      setEditingStatus(false)
      setConfirmAction(null)
      onStatusUpdate(order._id, data.data?.orderStatus || status)
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Failed to update status'))
    } finally {
      setSaving(false)
    }
  }

  const handleSaveStatus = () => {
    if (!newStatus || newStatus === order.orderStatus) { setEditingStatus(false); return }
    // Delivered and Cancelled change money/stock — always confirm first.
    if (newStatus === 'Delivered' || newStatus === 'Cancelled') {
      setConfirmAction({ type: newStatus === 'Cancelled' ? 'cancel' : 'status', status: newStatus })
      return
    }
    applyStatus(newStatus)
  }

  const COURIERS = {
    shiprocket: { label: 'Shiprocket', create: SummaryApi.createShiprocketOrder, track: SummaryApi.trackShiprocketOrder },
    delhivery: { label: 'Delhivery', create: SummaryApi.createDelhiveryOrder, track: SummaryApi.trackDelhiveryOrder },
    bluedart: { label: 'Blue Dart', create: SummaryApi.createBluedartOrder, track: SummaryApi.trackBluedartOrder },
  }

  const handleCourier = async (provider) => {
    const courier = COURIERS[provider]
    setShipping(true)
    try {
      const res = await Axios({ ...courier.create, data: { orderId: order._id } })
      const data = ensureSuccess(res, `${courier.label} error. Check credentials.`)
      toast.success(data.message || `Shipment created on ${courier.label}!`)
      setOrder(o => ({
        ...o,
        shiprocketOrderId: data.data?.shiprocketOrderId || o.shiprocketOrderId,
        courierProvider: data.data?.courierProvider || provider,
        courierName: data.data?.courierName || courier.label,
        courierOrderId: data.data?.courierOrderId || o.courierOrderId,
        shipmentId: data.data?.shipmentId,
        awbCode: data.data?.awbCode || o.awbCode,
        orderStatus: 'Shipped',
      }))
      setConfirmAction(null)
      onStatusUpdate(order._id, 'Shipped')
    } catch (err) {
      toast.error(apiErrorMessage(err, `${courier.label} error. Check credentials.`))
    } finally {
      setShipping(false)
    }
  }

  const handleTrackCourier = async () => {
    const courier = COURIERS[order.courierProvider] || COURIERS.shiprocket
    setTrackingBusy(true)
    try {
      const res = await Axios({
        ...courier.track,
        params: { orderId: order._id, shipmentId: order.shipmentId, shiprocketOrderId: order.shiprocketOrderId, awb: order.awbCode, awbCode: order.awbCode },
      })
      const data = ensureSuccess(res, 'Could not fetch tracking')
      const t = data.data || {}
      setTracking(
        t.current_status || t.status || t.tracking_status ||
        (Array.isArray(t.tracking_data?.shipment_track) && t.tracking_data.shipment_track[0]?.current_status) ||
        data.message || 'Tracking fetched — no status returned yet'
      )
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not fetch tracking'))
    } finally {
      setTrackingBusy(false)
    }
  }

  const esc = (str) => String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')

  const handlePrint = () => {
    if (!order) return
    const STORE = 'Akshara Collection'
    const items = order.items || []
    const addr = (order.delivery_address_snapshot?.address_line ? order.delivery_address_snapshot : order.delivery_address) || {}
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Order ${esc(order.orderId)}</title>
    <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:system-ui;padding:32px;color:#333;max-width:800px;margin:0 auto}
    .brand{font-size:22px;font-weight:700;color:#789575}.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #789575;padding-bottom:16px;margin-bottom:24px}
    h3{font-size:12px;text-transform:uppercase;color:#999;letter-spacing:.5px;margin-bottom:6px}
    table{width:100%;border-collapse:collapse;margin:12px 0}th{background:#f7f8ec;padding:10px;text-align:left;font-size:11px;text-transform:uppercase;color:#666;border-bottom:2px solid #E5E8CE}
    td{padding:10px;border-bottom:1px solid #f7f8ec;font-size:13px}.tr{text-align:right}.totals{margin-top:16px}.trow{display:flex;justify-content:space-between;padding:6px 0;font-size:13px}
    .grand{border-top:2px solid #333;padding-top:10px;margin-top:6px;font-size:16px;font-weight:700;color:#789575}.badge{display:inline-block;padding:2px 8px;border-radius:9999px;font-size:11px;font-weight:600}
    .bg-green{background:#f7f8ec;color:#789575}.bg-amber{background:#E5E8CE;color:#789575}@media print{body{padding:16px}}</style></head>
    <body><div class="hdr"><div><div class="brand">${STORE}</div><p style="font-size:11px;color:#999;margin-top:3px">Admin Order Copy</p></div>
    <div style="text-align:right"><div style="font-size:20px;font-weight:700">ORDER RECEIPT</div>
    <div style="font-size:12px;color:#666;margin-top:4px">#${esc(order.orderId)}<br>${esc(fmtFull(order.createdAt))}</div></div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:20px">
    <div><h3>Customer</h3><p style="font-size:13px">${esc(order.userId?.name || 'N/A')}</p>
    ${order.userId?.email ? `<p style="font-size:12px;color:#666">${esc(order.userId.email)}</p>` : ''}
    ${order.userId?.mobile ? `<p style="font-size:12px;color:#666">${esc(order.userId.mobile)}</p>` : ''}</div>
    <div><h3>Delivery Address</h3><p style="font-size:13px;line-height:1.5">${esc([addr.name, addr.address_line, addr.landmark, addr.city, addr.state, addr.pincode].filter(Boolean).join(', '))}</p>
    ${addr.mobile ? `<p style="font-size:12px;color:#666">📞 ${esc(addr.mobile)}</p>` : ''}</div></div>
    <div style="margin-bottom:16px"><h3>Payment</h3>
     ${order.payment_status?.toUpperCase() === 'WALLET'
       ? '<span class="badge" style="background:#E5E8CE;color:#4f6b4e">Wallet Paid</span>'
       : order.payment_status?.toUpperCase() === 'PAID'
      ? '<span class="badge bg-green">Online Paid</span>'
      : order.payment_status?.toUpperCase() === 'PARTIAL COD'
      ? `<span class="badge bg-indigo">Partial COD</span> <span style="font-size:11px;color:#789575;margin-left:8px">Online: \u20b9${order.prepaidAmount || 0} | COD: \u20b9${order.codAmount || 0}</span>`
      : '<span class="badge bg-amber">Cash on Delivery</span>'}
    ${order.paymentId ? `<span style="font-size:11px;color:#999;margin-left:8px;font-family:monospace">${esc(order.paymentId)}</span>` : ''}</div>
    <h3>Items</h3>
    <table><thead><tr><th>#</th><th>Product</th><th class="tr">Qty</th><th class="tr">Price</th></tr></thead><tbody>
    ${items.map((item, i) => `<tr><td>${i+1}</td><td>${esc(item.product_details?.name || 'Product')}${item.variant?.name ? ` <span style="display:inline-block;background:#E5E8CE;color:#789575;font-size:9px;font-weight:700;padding:1px 6px;border-radius:8px;margin-left:4px;">${esc(item.variant.name)}</span>` : ''}${item.isFreeGift ? ' <span style="display:inline-block;background:#E5E8CE;color:#789575;font-size:9px;font-weight:700;padding:1px 6px;border-radius:8px;margin-left:4px;">🎁 FREE GIFT</span>' : ''}</td><td class="tr">${item.quantity || 1}</td><td class="tr">${item.isFreeGift ? `<span style="text-decoration:line-through;color:#b7c69c;font-size:11px;margin-right:3px;">₹${item.price || 0}</span><span style="color:#789575;font-weight:700;">₹0</span>` : `₹${pricewithDiscount(item.price || 0, item.product_details?.discount ?? 0) * (item.quantity || 1)}`}</td></tr>`).join('')}
    </tbody></table>
    <div class="totals">${order.subTotalAmt != null ? `<div class="trow"><span>Subtotal</span><span>₹${order.subTotalAmt}</span></div>` : ''}${order.bundleDiscount > 0 ? `<div class="trow"><span>Combo savings</span><span style="color:#789575">- ₹${order.bundleDiscount}</span></div>` : ''}${order.couponCode && order.couponDiscount > 0 ? `<div class="trow"><span>Coupon (${esc(order.couponCode)})</span><span style="color:#789575">- ₹${order.couponDiscount}</span></div>` : ''}${order.walletDeduction > 0 ? `<div class="trow"><span>Wallet used</span><span style="color:#4f6b4e">- ₹${order.walletDeduction}</span></div>` : ''}${(order.discountAmt || 0) - (order.bundleDiscount || 0) - (order.couponDiscount || 0) > 0 ? `<div class="trow"><span>Discount</span><span style="color:#789575">- ₹${(order.discountAmt || 0) - (order.bundleDiscount || 0) - (order.couponDiscount || 0)}</span></div>` : ''}<div class="trow"><span>Delivery</span><span>${order.deliveryCharge > 0 ? `₹${order.deliveryCharge}` : 'FREE'}</span></div>
    <div class="trow grand"><span>Grand Total</span><span>₹${order.totalAmt}</span></div>
    ${order.payment_status?.toUpperCase() === 'PARTIAL COD' ? `<div class="trow"><span>Paid online</span><span>₹${order.prepaidAmount || 0}</span></div><div class="trow"><span>To collect on delivery</span><span>₹${order.codAmount > 0 ? order.codAmount : Math.max(0, (order.totalAmt || 0) - (order.prepaidAmount || 0))}</span></div>` : ''}
    ${['CASH ON DELIVERY','COD'].includes(order.payment_status?.toUpperCase()) ? `<div class="trow"><span>COD fee</span><span>₹${order.codFee || 20}</span></div>` : ''}
    ${['CASH ON DELIVERY','COD'].includes(order.payment_status?.toUpperCase()) && order.orderStatus !== 'Delivered' && order.orderStatus !== 'Cancelled' ? `<div class="trow"><span>To collect on delivery</span><span>₹${order.codAmount > 0 ? order.codAmount : (order.totalAmt || 0) + (order.codFee || 20)}</span></div>` : ''}
    </div>
    <p style="margin-top:32px;text-align:center;font-size:11px;color:#999">Order Status: ${esc(order.orderStatus)} · Thank you for shopping with Akshara Collection</p>
    <script>window.onload=function(){window.print()}<\/script>
    </body></html>`
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const w = window.open(url, '_blank')
    if (!w) {
      const a = document.createElement('a')
      a.href = url; a.target = '_blank'; document.body.appendChild(a); a.click(); document.body.removeChild(a)
    }
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const handlePrintLabel = () => {
    if (!order) return
    const addr = (order.delivery_address_snapshot?.address_line ? order.delivery_address_snapshot : order.delivery_address) || {}
    const items = order.items || []
    const isCod = ['CASH ON DELIVERY','PARTIAL COD'].includes((order.payment_status||'').toUpperCase())
    const codDue = order.codAmount > 0 ? order.codAmount : ((order.payment_status||'').toUpperCase() === 'PARTIAL COD' ? Math.max(0, (order.totalAmt || 0) - (order.prepaidAmount || 0)) : (order.totalAmt || 0) + (order.codFee || 20))
    const payLine = isCod ? `COD — Collect \u20b9${codDue}` : 'PREPAID — Do not collect'
    const awb = order.awbCode || ''
    const courier = order.courierName || (order.shiprocketOrderId ? 'Shiprocket' : '')
    const bars = awb ? String(awb).split('').map((c,i)=>`<span style="display:inline-block;width:${(c.charCodeAt(0)%3)+2}px;height:52px;background:#222;margin-right:2px"></span>`).join('') : ''
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Label ${esc(order.orderId)}</title>
    <style>@page{size:4in 6in;margin:0}*{margin:0;padding:0;box-sizing:border-box}body{font-family:system-ui,Arial;color:#222}
    .label{width:4in;height:6in;padding:.22in;border:2px solid #789575;display:flex;flex-direction:column;gap:8px}
    .brand{background:#789575;color:#fff;padding:8px 10px;display:flex;justify-content:space-between;align-items:center}
    .brand b{font-size:17px}.brand span{font-size:11px}
    .pay{border:2px solid #222;text-align:center;font-size:19px;font-weight:800;padding:7px}
    .cod{background:#E5E8CE}.box{border:1px solid #bbb;padding:8px 10px}
    h4{font-size:10px;letter-spacing:1px;color:#789575;text-transform:uppercase;margin-bottom:3px}
    .to{font-size:16px;line-height:1.35}.to b{font-size:18px}.pin{font-size:20px;font-weight:800}
    .from{font-size:12px;line-height:1.4}.meta{font-size:12px;display:flex;justify-content:space-between}
    .awb{text-align:center}.awb .num{font-family:monospace;font-size:19px;font-weight:800;letter-spacing:1px}
    .items{font-size:12px;line-height:1.45}.foot{margin-top:auto;font-size:10px;color:#666;text-align:center}
    @media print{body{margin:0}.label{border:none}}</style></head><body>
    <div class="label">
      <div class="brand"><b>Akshara Collection</b><span>${esc(courier || 'Courier')}</span></div>
      <div class="pay ${isCod?'cod':''}">${esc(payLine)}</div>
      <div class="box to"><h4>Deliver To</h4><b>${esc(addr.name || order.userId?.name || 'Customer')}</b><br>
      ${esc([addr.address_line, addr.landmark, addr.city, addr.state].filter(Boolean).join(', '))}<br>
      <span class="pin">PIN ${esc(addr.pincode || '')}</span><br>Phone: ${esc(addr.mobile || order.userId?.mobile || '')}</div>
      ${awb ? `<div class="box awb"><h4>${esc(courier)} AWB / Tracking ID</h4><div>${bars}</div><div class="num">${esc(awb)}</div></div>` : '<div class="box awb"><h4>AWB</h4><div style="font-size:12px;color:#666">Shipment not created yet</div></div>'}
      <div class="box items"><h4>Items</h4>${items.map(i=>`${esc(i.product_details?.name||'Saree')}${i.variant?.name?' ('+esc(i.variant.name)+')':''} x ${i.quantity||1}`).join('<br>') || 'Saree x 1'}</div>
      <div class="meta"><span>Order: <b>${esc(order.orderId)}</b></span><span>${esc(fmtFull(order.createdAt))}</span></div>
      <div class="box from"><h4>From / Return Address</h4><b>Akshara Collection</b>, Jodhpur, Rajasthan — 342005<br>Phone: +91 9530097616</div>
      <div class="foot">Handle with care · saree-shops-iota.vercel.app</div>
    </div>
    <script>window.onload=function(){window.print()}<\/script></body></html>`
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const w = window.open(url, '_blank')
    if (!w) { const a=document.createElement('a'); a.href=url; a.target='_blank'; document.body.appendChild(a); a.click(); document.body.removeChild(a) }
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  if (!orderId) return null

  const currentStatusIndex = statusSteps.indexOf(order?.orderStatus)
  const isCancelled = order?.orderStatus === 'Cancelled'

  return (
    <>
      {/* Overlay */}
      <div className='fixed inset-0 bg-black/40 z-40 backdrop-blur-sm' onClick={onClose} />
      {/* Drawer */}
      <div className='fixed right-0 top-0 h-full w-full max-w-xl bg-white z-50 shadow-2xl overflow-y-auto flex flex-col'
        style={{ animation: 'slideInRight 0.25s ease' }}>

        {/* Drawer Header */}
        <div className='sticky top-0 bg-white border-b z-10 px-5 py-4 flex items-center justify-between'>
          <div>
            <h2 className='font-bold text-gray-800 text-base'>Order Details</h2>
            <p className='text-[11px] font-mono text-gray-400 mt-0.5'>{order?.orderId || '...'}</p>
          </div>
          <div className='flex items-center gap-2'>
            {order && (
              <button
                onClick={handlePrint}
                className='w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors text-gray-600'
                title='Print / Download'
              >
                <FaPrint size={13} />
              </button>
            )}
            <button onClick={onClose} className='w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 flex items-center justify-center'>
              <MdClose size={18} className='text-gray-600' />
            </button>
          </div>
        </div>

        {loading ? (
          <div className='flex-1 flex items-center justify-center'>
            <div className='w-10 h-10 border-2 border-green-500 border-t-transparent rounded-full animate-spin'></div>
          </div>
        ) : loadError ? (
          <div className='flex-1 flex items-center justify-center p-5'>
            <AdminErrorState message={loadError} onRetry={fetchOrder} />
          </div>
        ) : !order ? (
          <div className='flex-1 flex items-center justify-center text-gray-400'>
            <p>Order not found</p>
          </div>
        ) : (
          <div className='p-5 space-y-4 flex-1'>
            {/* Status & Timeline */}
            <div className='bg-white rounded-2xl border p-4'>
              <div className='flex items-center justify-between mb-4'>
                <StatusBadge status={order.orderStatus} />
                <span className='text-[11px] text-gray-400'>{fmtFull(order.createdAt)}</span>
              </div>

              {isCancelled ? (
                <div className='bg-red-50 rounded-xl p-3 flex items-center gap-2'>
                  <FaTimes className='text-red-500' size={14} />
                  <p className='text-sm font-medium text-red-700'>This order has been cancelled</p>
                </div>
              ) : (
                <div className='flex items-center gap-1'>
                  {statusSteps.map((s, i) => {
                    const done = i <= currentStatusIndex
                    const current = i === currentStatusIndex
                    return (
                      <React.Fragment key={s}>
                        <div className='flex flex-col items-center gap-1'>
                          <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs border-2 transition-all
                            ${done ? current ? 'bg-green-500 border-green-500 text-white shadow-md shadow-green-200' : 'bg-green-500 border-green-500 text-white' : 'bg-white border-gray-200 text-gray-300'}`}>
                            {done && !current ? <MdDone size={12} /> : <span>{i + 1}</span>}
                          </div>
                          <p className={`text-[9px] text-center font-medium leading-tight max-w-12 ${done ? 'text-green-700' : 'text-gray-300'}`}>
                            {s === 'Out for Delivery' ? 'Out for Del.' : s}
                          </p>
                        </div>
                        {i < statusSteps.length - 1 && (
                          <div className={`flex-1 h-0.5 mb-4 ${done && i < currentStatusIndex ? 'bg-green-400' : 'bg-gray-200'}`} />
                        )}
                      </React.Fragment>
                    )
                  })}
                </div>
              )}

              {/* Status Update */}
              <div className='mt-4 pt-3 border-t border-gray-100'>
                {editingStatus ? (
                  <div className='flex items-center gap-2'>
                    <select
                      value={newStatus}
                      onChange={e => setNewStatus(e.target.value)}
                      className='flex-1 px-3 py-2 border rounded-xl text-sm focus:outline-none focus:border-green-500 bg-gray-50'
                    >
                      {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <button onClick={handleSaveStatus} disabled={saving}
                      className='px-4 py-2 bg-green-600 text-white rounded-xl text-sm font-semibold hover:bg-green-700 disabled:opacity-50 flex items-center gap-1'>
                      <MdSave size={14} />{saving ? '...' : 'Save'}
                    </button>
                    <button onClick={() => { setEditingStatus(false); setNewStatus(order.orderStatus) }}
                      className='w-9 h-9 rounded-xl border flex items-center justify-center hover:bg-gray-50'>
                      <MdClose size={16} className='text-gray-500' />
                    </button>
                  </div>
                ) : (
                  <div className='space-y-2'>
                    <button onClick={() => setEditingStatus(true)}
                      className='w-full flex items-center justify-center gap-2 py-2.5 border-2 border-dashed border-[#E5E8CE] rounded-xl text-sm font-semibold text-[#4f6b4e] hover:border-[#789575] transition-colors'>
                      <MdEdit size={14} /> Update Order Status
                    </button>
                    {!['Delivered', 'Cancelled'].includes(order.orderStatus) && (
                      <button onClick={() => setConfirmAction({ type: 'cancel', status: 'Cancelled' })}
                        className='w-full flex items-center justify-center gap-2 py-2.5 border border-red-200 bg-red-50 rounded-xl text-sm font-semibold text-red-600 hover:bg-red-100 transition-colors'>
                        <FaTimes size={12} /> Cancel this order
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Customer Info */}
            <Link
              to={order.userId?._id ? `/dashboard/customer/${order.userId._id}` : '#'}
              className='block bg-white rounded-2xl border p-4 hover:border-blue-300 hover:shadow-sm transition-all group'
            >
              <h3 className='font-bold text-gray-700 text-sm mb-3 flex items-center justify-between'>
                <span className='flex items-center gap-2'><FaUser className='text-blue-500' size={13} /> Customer Details</span>
                <span className='text-[11px] text-blue-500 font-normal opacity-0 group-hover:opacity-100 transition-opacity'>View full profile →</span>
              </h3>
              <div className='flex items-start gap-3'>
                <div className='w-12 h-12 rounded-full bg-gradient-to-br from-blue-400 to-purple-500 flex items-center justify-center text-white font-bold text-lg flex-shrink-0'>
                  {(order.userId?.name || 'U')[0].toUpperCase()}
                </div>
                <div className='space-y-1.5'>
                  <p className='font-semibold text-gray-800 group-hover:text-blue-700 transition-colors'>{order.userId?.name || 'Unknown'}</p>
                  {order.userId?.email && (
                    <p className='text-xs text-gray-500 flex items-center gap-1.5'>
                      <MdEmail size={12} className='text-gray-400' /> {order.userId.email}
                    </p>
                  )}
                  {order.userId?.mobile && (
                    <p className='text-xs text-gray-500 flex items-center gap-1.5'>
                      <FaPhone size={10} className='text-gray-400' /> {order.userId.mobile}
                    </p>
                  )}
                </div>
              </div>
            </Link>

            {/* Delivery Address — use snapshot if available, else fall back to populated ref */}
            {(order.delivery_address_snapshot?.address_line || order.delivery_address) && (() => {
              const a = order.delivery_address_snapshot?.address_line
                ? order.delivery_address_snapshot
                : order.delivery_address
              return (
              <div className='bg-white rounded-2xl border p-4'>
                <h3 className='font-bold text-gray-700 text-sm mb-3 flex items-center gap-2'>
                  <FaMapMarkerAlt className='text-red-500' size={13} /> Delivery Address
                  {order.delivery_address_snapshot?.address_line && (
                    <span className='text-[10px] text-green-600 bg-green-50 px-1.5 py-0.5 rounded-full border border-green-200'>Saved at order time</span>
                  )}
                </h3>
                <div className='bg-blue-50 rounded-xl p-3'>
                  {a.name && <p className='text-sm font-medium text-gray-800'>{a.name}</p>}
                  <p className='text-sm text-gray-700 leading-relaxed'>{a.address_line}</p>
                  {a.landmark && <p className='text-xs text-gray-500'>{a.landmark}</p>}
                  <p className='text-sm text-gray-600'>{[a.city, a.state].filter(Boolean).join(', ')}</p>
                  <p className='text-sm text-gray-600'>{[a.country, a.pincode].filter(Boolean).join(' - ')}</p>
                  {a.mobile && (
                    <p className='text-xs text-gray-500 mt-1.5 flex items-center gap-1'>
                      <FaPhone size={9} /> {a.mobile}
                    </p>
                  )}
                </div>
              </div>
              )
            })()}

            {/* Items */}
            <div className='bg-white rounded-2xl border p-4'>
              <h3 className='font-bold text-gray-700 text-sm mb-3 flex items-center gap-2'>
                <FaBoxOpen className='text-green-600' size={14} /> Items Ordered
                <span className='text-xs font-normal text-gray-400'>
                  ({(order.items || []).reduce((s, i) => s + (i.quantity || 1), 0)} items)
                </span>
              </h3>
              <div className='space-y-2'>
                {(order.items || []).map((item, idx) => {
                  const productUrl = item.productId && item.product_details?.name && !item.isFreeGift
                    ? `/product/${valideURLConvert(item.product_details.name)}-${item.productId}`
                    : null
                  const Wrapper = productUrl ? Link : 'div'
                  return (
                    <Wrapper
                      key={idx}
                      to={productUrl || undefined}
                      target={productUrl ? '_blank' : undefined}
                      rel={productUrl ? 'noopener noreferrer' : undefined}
                      className={`flex items-center gap-3 rounded-xl p-2.5 transition-colors
                        ${item.isFreeGift ? 'bg-rose-50 border border-rose-100' : 'bg-gray-50'}
                        ${productUrl ? 'hover:bg-green-50 cursor-pointer' : ''}`}
                    >
                      <div className={`w-12 h-12 rounded-lg border flex-shrink-0 p-0.5 overflow-hidden ${item.isFreeGift ? 'bg-white border-rose-200' : 'bg-white'}`}>
                        <img src={item.variant?.image || item.product_details?.image?.[0]} alt='' className='w-full h-full object-contain' />
                      </div>
                      <div className='flex-1 min-w-0'>
                        <div className='flex items-center gap-1.5 flex-wrap'>
                          <p className={`text-xs font-semibold line-clamp-1 ${item.isFreeGift ? 'text-rose-700' : productUrl ? 'text-green-700' : 'text-gray-700'}`}>
                            {item.product_details?.name}
                            {item.variant?.name && <span className="text-[9px] text-rose-600 bg-rose-50 px-1 py-0.5 rounded-full font-medium ml-1">{item.variant.name}</span>}
                          </p>
                          {item.isFreeGift && (
                            <span className='inline-flex items-center gap-0.5 text-[9px] font-bold uppercase bg-rose-500 text-white px-1.5 py-0.5 rounded-full tracking-wide flex-shrink-0'>
                              <FaGift size={7} /> Free Gift
                            </span>
                          )}
                        </div>
                        <p className='text-[10px] text-gray-400 mt-0.5'>Qty: {item.quantity || 1}</p>
                      </div>
                      {item.isFreeGift ? (
                        <div className='flex-shrink-0 text-right'>
                          <span className='text-[10px] line-through text-gray-400 block'>
                            {DisplayPriceInRupees(item.price || 0)}
                          </span>
                          <span className='text-sm font-bold text-rose-600'>₹0</span>
                        </div>
                      ) : (
                        <p className='text-sm font-bold text-gray-700 flex-shrink-0'>
                          {DisplayPriceInRupees(pricewithDiscount(item.price || 0, item.product_details?.discount ?? 0) * (item.quantity || 1))}
                        </p>
                      )}
                    </Wrapper>
                  )
                })}
              </div>
            </div>

            {/* Payment & Pricing */}
            <div className='bg-white rounded-2xl border p-4'>
              <h3 className='font-bold text-gray-700 text-sm mb-3 flex items-center gap-2'>
                <FaCreditCard className='text-green-500' size={13} /> Payment & Pricing
              </h3>
              <div className='space-y-2.5'>
                <div className='flex justify-between items-center'>
                  <span className='text-xs text-gray-500'>Method</span>
                  <PaymentBadge order={order} />
                </div>
                {order.payment_status?.toUpperCase() === 'PARTIAL COD' && (
                  <>
                    <div className='flex justify-between text-xs text-indigo-600'>
                      <span>Online Paid</span>
                      <span className='font-semibold'>{DisplayPriceInRupees(order.prepaidAmount || 0)}</span>
                    </div>
                    <div className='flex justify-between text-xs text-amber-600'>
                      <span>COD (on delivery)</span>
                      <span className='font-semibold'>{DisplayPriceInRupees(order.codAmount || 0)}</span>
                    </div>
                  </>
                )}
                {order.paymentId && (
                  <div className='flex justify-between items-start gap-2'>
                    <span className='text-xs text-gray-500 flex-shrink-0'>Transaction ID</span>
                    <span className='text-[11px] font-mono text-gray-600 text-right break-all max-w-[200px]'>{order.paymentId}</span>
                  </div>
                )}
                <div className='border-t pt-2.5 space-y-1.5'>
                  <div className='flex justify-between text-xs text-gray-500'>
                    <span>Subtotal</span><span>{DisplayPriceInRupees(order.subTotalAmt)}</span>
                  </div>
                  {order.bundleDiscount > 0 && (
                    <div className='flex justify-between text-xs text-green-600 font-medium'>
                      <span className='flex items-center gap-1'><FaTag size={9} />Combo savings</span>
                      <span>- {DisplayPriceInRupees(order.bundleDiscount)}</span>
                    </div>
                  )}
                  {order.couponDiscount > 0 && (
                    <div className='flex justify-between text-xs text-green-600 font-medium'>
                      <span className='flex items-center gap-1'>
                        <FaTag size={9} />
                        {order.couponCode
                          ? <><span>Coupon</span><span className='font-mono bg-green-50 border border-green-200 px-1 rounded text-[10px]'>{order.couponCode}</span></>
                          : <span>Coupon Discount</span>
                        }
                      </span>
                      <span>- {DisplayPriceInRupees(order.couponDiscount)}</span>
                    </div>
                  )}
                  {order.walletDeduction > 0 && (
                    <div className='flex justify-between text-xs text-blue-600 font-medium'>
                      <span className='flex items-center gap-1'>
                        <FaTag size={9} />Wallet used
                      </span>
                      <span>- {DisplayPriceInRupees(order.walletDeduction)}</span>
                    </div>
                  )}
                  {(order.discountAmt || 0) - (order.bundleDiscount || 0) - (order.couponDiscount || 0) > 0 && (
                    <div className='flex justify-between text-xs text-green-600 font-medium'>
                      <span className='flex items-center gap-1'><FaTag size={9} />Discount</span>
                      <span>- {DisplayPriceInRupees((order.discountAmt || 0) - (order.bundleDiscount || 0) - (order.couponDiscount || 0))}</span>
                    </div>
                  )}
                  <div className='flex justify-between text-xs font-medium'>
                    <span>Delivery</span>
                    {order.deliveryCharge > 0
                      ? <span className='text-gray-700'>{DisplayPriceInRupees(order.deliveryCharge)}</span>
                      : <span className='text-green-600'>FREE</span>
                    }
                  </div>
                  <div className='flex justify-between font-bold text-gray-800 pt-1 border-t'>
                    <span>{order.walletDeduction > 0 ? 'Remaining Total' : 'Grand Total'}</span>
                    <span className='text-green-700 text-base'>{DisplayPriceInRupees(order.totalAmt)}</span>
                  </div>
                  {(order.refundedAmount > 0 || order.refundStatus) && (
                    <div className='flex justify-between text-xs font-medium text-green-700'>
                      <span>Refund {order.refundStatus || order.cancellationRefundStatus || ''}</span>
                      <span>{DisplayPriceInRupees(order.refundedAmount || 0)}{(order.refundIds || []).length ? ` (${order.refundIds.join(', ')})` : ''}</span>
                    </div>
                  )}
                  {['CASH ON DELIVERY', 'COD'].includes(order.payment_status?.toUpperCase()) && (
                    <>
                      <div className='flex justify-between text-xs text-amber-600'>
                        <span>COD fee</span>
                        <span className='font-semibold'>{DisplayPriceInRupees(order.codFee || 20)}</span>
                      </div>
                      <div className='flex justify-between text-xs text-amber-600 font-bold'>
                        <span>To collect on delivery</span>
                        <span>{DisplayPriceInRupees(order.codAmount > 0 ? order.codAmount : (order.totalAmt || 0) + (order.codFee || 20))}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Courier Shipping */}
            <div className='bg-white rounded-2xl border p-4'>
              <h3 className='font-bold text-gray-700 text-sm mb-3 flex items-center gap-2'>
                <FaTruck className='text-[#789575]' size={13} /> Courier Delivery
              </h3>
              {(order.shiprocketOrderId || order.courierOrderId || order.awbCode) ? (
                <div className='bg-orange-50 rounded-xl p-3 space-y-1.5'>
                  <div className='flex items-center gap-2 mb-1'>
                    <div className='w-2 h-2 rounded-full bg-orange-400'></div>
                    <p className='text-xs font-semibold text-orange-700'>Shipment Created</p>
                  </div>
                  <div className='flex justify-between text-xs'>
                    <span className='text-gray-500'>Courier</span>
                    <span className='font-semibold text-gray-700'>{order.courierName || 'Shiprocket'}</span>
                  </div>
                  {(order.courierOrderId || order.shiprocketOrderId) && (
                    <div className='flex justify-between text-xs'>
                      <span className='text-gray-500'>Courier Order ID</span>
                      <span className='font-mono text-gray-700'>{order.courierOrderId || order.shiprocketOrderId}</span>
                    </div>
                  )}
                  {order.shipmentId && (
                    <div className='flex justify-between text-xs'>
                      <span className='text-gray-500'>Shipment ID</span>
                      <span className='font-mono text-gray-700'>{order.shipmentId}</span>
                    </div>
                  )}
                  {order.awbCode && (
                    <div className='flex justify-between text-xs'>
                      <span className='text-gray-500'>AWB Code</span>
                      <span className='font-mono text-gray-700 font-bold'>{order.awbCode}</span>
                    </div>
                  )}
                  {tracking && (
                    <p className='text-xs font-semibold text-[#4f6b4e] bg-[#f7f8ec] border border-[#E5E8CE] rounded-lg px-2.5 py-2'>{tracking}</p>
                  )}
                  <button
                    onClick={handleTrackCourier}
                    disabled={trackingBusy}
                    className='w-full mt-1 flex items-center justify-center gap-2 py-2 bg-white border border-[#789575] text-[#4f6b4e] rounded-xl text-xs font-bold hover:bg-[#E5E8CE] disabled:opacity-50 transition-colors'
                  >
                    <FaTruck size={11} /> {trackingBusy ? 'Checking tracking…' : 'Track shipment'}
                  </button>
                </div>
              ) : (
                <div>
                  <p className='text-xs text-gray-400 mb-3'>
                    Choose a courier to create the shipment and generate an AWB tracking number.
                  </p>
                  <div className='space-y-2'>
                    {Object.entries(COURIERS).map(([provider, courier]) => (
                      <button
                        key={provider}
                        onClick={() => setConfirmAction({ type: 'courier', courier: provider })}
                        disabled={shipping || ['Delivered', 'Cancelled'].includes(order.orderStatus)}
                        className='w-full flex items-center justify-center gap-2 py-2.5 bg-[#789575] hover:bg-[#4f6b4e] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-sm font-semibold transition-colors'
                      >
                        <FaTruck size={13} />
                        {shipping ? 'Creating Shipment...' : `Ship with ${courier.label}`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button onClick={handlePrintLabel} className='w-full mt-3 flex items-center justify-center gap-2 py-2.5 bg-white border-2 border-[#789575] text-[#4f6b4e] rounded-xl text-sm font-bold hover:bg-[#E5E8CE] transition-colors'>
                🖨️ Print Label (4×6)
              </button>
            </div>

            {/* Order Meta */}
            <div className='bg-gray-50 rounded-2xl p-4 text-xs text-gray-500 space-y-1.5'>
              <div className='flex justify-between'>
                <span>Order ID</span>
                <span className='font-mono font-semibold text-gray-700'>{order.orderId}</span>
              </div>
              <div className='flex justify-between'>
                <span>Placed on</span>
                <span className='text-gray-700'>{fmtFull(order.createdAt)}</span>
              </div>
              <div className='flex justify-between'>
                <span>Last updated</span>
                <span className='text-gray-700'>{fmtRel(order.updatedAt)}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <AdminConfirmModal
        open={!!confirmAction}
        title={
          confirmAction?.type === 'cancel' ? 'Cancel this order?'
          : confirmAction?.type === 'courier' ? `Create ${COURIERS[confirmAction.courier]?.label || 'courier'} shipment?`
          : 'Mark order as Delivered?'
        }
        message={
          confirmAction?.type === 'cancel'
            ? 'Stock will be released and any prepaid amount handled as a refund by the system. The customer will see this order as cancelled.'
          : confirmAction?.type === 'courier'
            ? `This creates a real shipment on ${COURIERS[confirmAction.courier]?.label || 'the courier'} and marks the order as Shipped.`
            : 'This marks the order delivered. For COD orders this also means the cash has been collected.'
        }
        confirmLabel={
          confirmAction?.type === 'cancel' ? 'Yes, cancel order'
          : confirmAction?.type === 'courier' ? 'Create shipment'
          : 'Yes, delivered'
        }
        danger={confirmAction?.type === 'cancel'}
        busy={saving || shipping}
        requireReason={confirmAction?.type === 'cancel'}
        reasonLabel='Reason for cancelling'
        reasonPlaceholder='e.g. Customer asked to cancel on call'
        onCancel={() => { if (!saving && !shipping) setConfirmAction(null) }}
        onConfirm={(reason) => {
          if (confirmAction?.type === 'courier') handleCourier(confirmAction.courier)
          else applyStatus(confirmAction.status, reason)
        }}
      />
    </>
  )
}

/* ─────────── ORDER ROW CARD ─────────── */
const OrderRow = ({ order, onClick }) => {
  const items = order?.items || []
  const preview = items[0]?.variant?.image || items[0]?.product_details?.image?.[0]
  const firstName = items[0]?.product_details?.name || 'Order'
  const firstVariant = items[0]?.variant?.name || ''
  const totalItems = items.reduce((s, i) => s + (i.quantity || 1), 0)
  const cfg = statusConfig[order.orderStatus] || statusConfig['Pending']

  return (
    <div
      onClick={onClick}
      className='bg-white rounded-xl border border-gray-100 shadow-sm hover:shadow-md hover:border-green-200 transition-all cursor-pointer group'
    >
      <div className='p-3 sm:p-4 flex items-center gap-3'>
        {/* Image */}
        <div className='w-14 h-14 sm:w-16 sm:h-16 rounded-xl border bg-gray-50 flex-shrink-0 overflow-hidden p-1'>
          {preview
            ? <img src={preview} alt='' className='w-full h-full object-contain' />
            : <FaBoxOpen className='w-full h-full text-gray-300 p-2' />
          }
        </div>

        {/* Info */}
        <div className='flex-1 min-w-0'>
          <div className='flex items-start justify-between gap-2'>
            <div className='min-w-0'>
              <p className='font-semibold text-gray-800 text-sm line-clamp-1'>
                {items.length === 1
                  ? (firstVariant ? `${firstName} (${firstVariant})` : firstName)
                  : (firstVariant ? `${firstName} (${firstVariant}) +${items.length - 1}` : `${firstName} +${items.length - 1}`)
                }
              </p>
              <p className='text-[10px] font-mono text-gray-400'>{order.orderId}</p>
            </div>
            <p className='font-bold text-gray-800 text-sm flex-shrink-0'>{DisplayPriceInRupees(order.totalAmt)}</p>
          </div>

          <div className='flex items-center gap-1.5 text-[10px] text-gray-400 mt-1'>
            <FaUser size={8} />
            <span className='font-medium text-gray-600 truncate max-w-24'>{order.userId?.name || 'Unknown'}</span>
            <span className='text-gray-200'>·</span>
            <MdAccessTime size={10} />
            <span>{fmtRel(order.createdAt)}</span>
            <span className='text-gray-200'>·</span>
            <span>{totalItems} item{totalItems !== 1 ? 's' : ''}</span>
          </div>

          <div className='flex flex-wrap items-center gap-1.5 mt-1.5'>
            <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${cfg.color}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`}></span>
              {order.orderStatus}
            </span>
            <PaymentBadge order={order} />
          </div>
        </div>

        <FaChevronRight className='text-gray-300 group-hover:text-green-500 transition-colors flex-shrink-0' size={12} />
      </div>
    </div>
  )
}

/* ─────────── MAIN PAGE ─────────── */
const AdminOrders = () => {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [filterStatus, setFilterStatus] = useState('all')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [selectedOrderId, setSelectedOrderId] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [exporting, setExporting] = useState(false)

  const fetchOrders = async (p = page, s = filterStatus, q = search) => {
    try {
      setLoading(true)
      setLoadError('')
      const res = await Axios({ ...SummaryApi.getAllOrdersAdmin, data: { page: p, status: s, search: q, limit: 15 } })
      const data = ensureSuccess(res, 'Could not load orders')
      setOrders(data.data.orders || [])
      setTotalPages(data.data.totalPages || 1)
      setTotalCount(data.data.totalCount || 0)
    } catch (e) {
      setLoadError(apiErrorMessage(e, 'Could not load orders'))
      setOrders([])
    }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchOrders(page, filterStatus, search) }, [page, filterStatus, search])

  const handleSearch = (e) => {
    e.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      await downloadCsv(SummaryApi.exportOrdersCsv, 'akshara-orders.csv', {
        search: search || undefined,
        status: filterStatus === 'all' ? undefined : filterStatus,
      })
      toast.success('Orders CSV downloaded')
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Export failed'))
    } finally {
      setExporting(false)
    }
  }

  const handleStatusUpdate = (orderId, status) => {
    setOrders(prev => prev.map(o => o._id === orderId ? { ...o, orderStatus: status } : o))
  }

  const stats = useMemo(() => ({
    total: totalCount,
    pending: orders.filter(o => o.orderStatus === 'Pending').length,
    active: orders.filter(o => !['Delivered', 'Cancelled'].includes(o.orderStatus)).length,
    revenue: orders.reduce((s, o) => s + (o.totalAmt || 0), 0),
  }), [orders, totalCount])

  return (
    <div className='min-h-screen bg-gray-50'>
      <div className='max-w-5xl mx-auto px-4 pt-4'>
        <BackButton />
      </div>
      {/* Drawer */}
      {selectedOrderId && (
        <OrderDetailDrawer
          orderId={selectedOrderId}
          onClose={() => setSelectedOrderId(null)}
          onStatusUpdate={handleStatusUpdate}
        />
      )}

      {/* Sticky Header */}
      <div className='bg-white border-b sticky top-0 z-10'>
        <div className='max-w-4xl mx-auto p-4'>
          <div className='flex items-center gap-3 mb-4'>
            <div className='w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center'>
              <FaBoxOpen className='text-blue-600' size={18} />
            </div>
            <div>
              <h1 className='font-bold text-xl text-gray-800'>Manage Orders</h1>
              <p className='text-xs text-gray-500'>{totalCount} total orders</p>
            </div>
          </div>

          {/* Stats */}
          <div className='grid grid-cols-4 gap-2 mb-4'>
            {[
              { label: 'Total orders', val: stats.total },
              { label: 'Pending (page)', val: stats.pending },
              { label: 'Active (page)',  val: stats.active },
              { label: 'Order value (page)', val: DisplayPriceInRupees(stats.revenue), small: true },
            ].map(s => (
              <div key={s.label} className='bg-[#f7f8ec] border border-[#E5E8CE] rounded-xl p-2 text-center'>
                <p className='text-[9px] text-[#789575] uppercase tracking-wider font-bold'>{s.label}</p>
                <p className={`${s.small ? 'text-xs' : 'text-lg'} font-bold text-[#2f4230] truncate`}>{s.val}</p>
              </div>
            ))}
          </div>

          {/* Search & Filter */}
          <div className='flex flex-col sm:flex-row gap-2'>
            <form onSubmit={handleSearch} className='relative flex-1'>
              <FaSearch className='absolute left-3 top-1/2 -translate-y-1/2 text-gray-400' size={12} />
              <input
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder='Search order ID or customer...'
                className='w-full pl-8 pr-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-green-500 bg-gray-50'
              />
            </form>
            <button
              type='button'
              onClick={handleExport}
              disabled={exporting}
              className='flex items-center justify-center gap-2 px-4 py-2 bg-[#4f6b4e] hover:bg-[#2f4230] disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors'
            >
              <FaDownload size={11} /> {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
            <div className='relative'>
              <FaFilter className='absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400' size={10} />
              <select
                value={filterStatus}
                onChange={e => { setFilterStatus(e.target.value); setPage(1) }}
                className='pl-7 pr-4 py-2 border rounded-lg text-xs bg-gray-50 cursor-pointer focus:outline-none appearance-none'
              >
                <option value='all'>All Status</option>
                {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Orders List */}
      <div className='max-w-4xl mx-auto p-4'>
        {loading ? (
          <div className='space-y-2'>
            {[1,2,3,4,5].map(i => (
              <div key={i} className='bg-white rounded-xl border p-4 animate-pulse flex gap-3'>
                <div className='w-16 h-16 bg-gray-100 rounded-xl flex-shrink-0'></div>
                <div className='flex-1 space-y-2 py-1'>
                  <div className='h-3.5 bg-gray-100 rounded w-3/4'></div>
                  <div className='h-3 bg-gray-100 rounded w-1/2'></div>
                  <div className='h-3 bg-gray-100 rounded w-1/3'></div>
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <AdminErrorState message={loadError} onRetry={() => fetchOrders()} />
        ) : orders.length === 0 ? (
          <div className='flex flex-col items-center justify-center py-20 text-gray-400'>
            <FaBoxOpen size={40} className='mb-3' />
            <p className='font-medium text-sm'>No orders found</p>
            <p className='text-xs mt-1'>Try a different filter or search</p>
          </div>
        ) : (
          <div className='space-y-2'>
            {orders.map(order => (
              <OrderRow
                key={order._id}
                order={order}
                onClick={() => setSelectedOrderId(order._id)}
              />
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className='mt-4 flex items-center justify-between'>
            <p className='text-xs text-gray-500'>Page {page} of {totalPages}</p>
            <div className='flex gap-1'>
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                className='w-8 h-8 rounded border flex items-center justify-center disabled:opacity-30 hover:bg-gray-50'>
                <FaChevronLeft size={10} />
              </button>
              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                const pg = page <= 3 ? i + 1 : page - 2 + i
                if (pg < 1 || pg > totalPages) return null
                return (
                  <button key={pg} onClick={() => setPage(pg)}
                    className={`w-8 h-8 rounded border text-xs font-medium ${pg === page ? 'bg-green-600 text-white border-green-600' : 'hover:bg-gray-50'}`}>
                    {pg}
                  </button>
                )
              })}
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                className='w-8 h-8 rounded border flex items-center justify-center disabled:opacity-30 hover:bg-gray-50'>
                <FaChevronRight size={10} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default AdminOrders
