import React, { useEffect, useState } from 'react'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import toast from 'react-hot-toast'
import { FaPlus, FaEdit, FaTrash, FaTimes, FaCheckCircle, FaTimesCircle, FaTag, FaTruck, FaStar, FaPercent, FaRupeeSign } from 'react-icons/fa'
import { SiRazorpay } from 'react-icons/si'
import Loading from '../components/Loading'
import AdminConfirmModal, { AdminEmptyState, AdminErrorState } from '../components/AdminConfirmModal'
import { apiErrorMessage, downloadCsv, ensureSuccess } from '../utils/adminHelpers'
import { FaDownload } from 'react-icons/fa'

const COUPON_TYPES = [
  { value: 'percentage',   label: 'Percentage Off (%)',     icon: '🏷️', color: 'bg-blue-50 text-blue-700',   desc: 'e.g. 20% off on total' },
  { value: 'flat',         label: 'Flat Discount (₹)',      icon: '💵', color: 'bg-purple-50 text-purple-700', desc: 'e.g. ₹100 off on total' },
  { value: 'free_shipping',label: 'Free Shipping',          icon: '🚚', color: 'bg-green-50 text-green-700',   desc: 'Removes delivery charges' },
  { value: 'first_order',  label: 'First Order Discount',   icon: '🎉', color: 'bg-yellow-50 text-yellow-700', desc: 'Only for new customers' },
]

const typeInfo = (type) => COUPON_TYPES.find(t => t.value === type) || COUPON_TYPES[0]

const emptyForm = {
  code: '',
  discountType: 'percentage',
  discountValue: '',
  minOrderAmount: '',
  maxDiscount: '',
  usageLimit: '',
  isActive: true,
  expiresAt: '',
  razorpayOfferId: '',
}

const CouponCard = ({ coupon, onEdit, onDelete, onToggle }) => {
  const isExpired = coupon.expiresAt && new Date(coupon.expiresAt) < new Date()
  const info = typeInfo(coupon.discountType)
  const isFreeShipping = coupon.discountType === 'free_shipping'

  return (
    <div className={`bg-white rounded-xl border shadow-sm overflow-hidden ${!coupon.isActive ? 'opacity-60' : ''}`}>
      <div className='flex items-center justify-between px-4 py-3 bg-gray-50 border-b'>
        <div className='flex items-center gap-2'>
          <span className='text-lg'>{info.icon}</span>
          <span className='font-bold font-mono tracking-widest text-gray-800 text-base'>{coupon.code}</span>
        </div>
        <button onClick={() => onToggle(coupon)} title={coupon.isActive ? 'Deactivate' : 'Activate'}>
          {coupon.isActive
            ? <FaCheckCircle className='text-green-500' size={20} />
            : <FaTimesCircle className='text-red-400' size={20} />}
        </button>
      </div>

      <div className='px-4 py-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm'>
        <div>
          <p className='text-[10px] font-semibold text-gray-400 uppercase tracking-wide'>Type</p>
          <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${info.color}`}>
            {info.label}
          </span>
        </div>
        <div>
          <p className='text-[10px] font-semibold text-gray-400 uppercase tracking-wide'>Discount</p>
          <p className='font-bold text-gray-800'>
            {isFreeShipping ? 'Free Delivery' :
              coupon.discountType === 'percentage' || coupon.discountType === 'first_order'
                ? `${coupon.discountValue}%`
                : `₹${coupon.discountValue}`}
          </p>
        </div>
        <div>
          <p className='text-[10px] font-semibold text-gray-400 uppercase tracking-wide'>Min Order</p>
          <p className='text-gray-600'>{coupon.minOrderAmount > 0 ? `₹${coupon.minOrderAmount}` : '—'}</p>
        </div>
        <div>
          <p className='text-[10px] font-semibold text-gray-400 uppercase tracking-wide'>Usage</p>
          <p className='text-gray-600'>
            {coupon.usageLimit ? `${coupon.usageCount}/${coupon.usageLimit}` : `${coupon.usageCount || 0} used`}
          </p>
        </div>
        <div className='col-span-2'>
          <p className='text-[10px] font-semibold text-gray-400 uppercase tracking-wide'>Expires</p>
          <p className={`text-xs ${isExpired ? 'text-red-500 font-semibold' : 'text-gray-600'}`}>
            {coupon.expiresAt ? `${new Date(coupon.expiresAt).toLocaleDateString('en-IN')}${isExpired ? ' — Expired' : ''}` : 'No expiry'}
          </p>
        </div>
      </div>

      <div className='flex gap-2 px-4 pb-3'>
        <button onClick={() => onEdit(coupon)} className='flex-1 flex items-center justify-center gap-1.5 bg-green-50 hover:bg-green-100 text-green-700 py-2 rounded-lg text-sm font-semibold transition-colors'>
          <FaEdit size={12} /> Edit
        </button>
        <button onClick={() => onDelete(coupon._id)} className='flex-1 flex items-center justify-center gap-1.5 bg-red-50 hover:bg-red-100 text-red-600 py-2 rounded-lg text-sm font-semibold transition-colors'>
          <FaTrash size={12} /> Delete
        </button>
      </div>
    </div>
  )
}

const CouponAdmin = () => {
  const [coupons, setCoupons] = useState([])
  const [loading, setLoading] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [submitting, setSubmitting] = useState(false)
  const [deleteId, setDeleteId] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [togglingId, setTogglingId] = useState(null)
  const [exporting, setExporting] = useState(false)

  const fetchCoupons = async () => {
    setLoading(true)
    setLoadError('')
    try {
      const response = await Axios({ ...SummaryApi.getAllCoupons })
      const data = ensureSuccess(response, 'Could not load coupons')
      setCoupons(Array.isArray(data.data) ? data.data : [])
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'Could not load coupons'))
      setCoupons([])
    } finally {
      setLoading(false)
    }
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      await downloadCsv(SummaryApi.exportCouponsCsv, 'akshara-coupons.csv')
      toast.success('Coupons CSV downloaded')
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Export failed'))
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => { fetchCoupons() }, [])

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setForm(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const openCreate = () => { setForm(emptyForm); setEditMode(false); setShowForm(true) }

  const openEdit = (coupon) => {
    setForm({
      _id: coupon._id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue || '',
      minOrderAmount: coupon.minOrderAmount || '',
      maxDiscount: coupon.maxDiscount || '',
      usageLimit: coupon.usageLimit || '',
      isActive: coupon.isActive,
      expiresAt: coupon.expiresAt ? coupon.expiresAt.slice(0, 10) : '',
      razorpayOfferId: coupon.razorpayOfferId || '',
    })
    setEditMode(true)
    setShowForm(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const isFreeShipping = form.discountType === 'free_shipping'
    const isPercent = form.discountType === 'percentage' || form.discountType === 'first_order'
    const code = form.code.trim().toUpperCase()
    if (!code) { toast.error('Coupon code is required'); return }
    if (!/^[A-Z0-9_-]+$/.test(code)) { toast.error('Coupon code can only use letters, numbers, - and _'); return }
    const discountValue = isFreeShipping ? 0 : Number(form.discountValue)
    if (!isFreeShipping && (Number.isNaN(discountValue) || discountValue <= 0)) {
      toast.error('Discount value must be more than 0'); return
    }
    if (isPercent && discountValue > 100) { toast.error('Percentage discount cannot be more than 100%'); return }
    const minOrderAmount = form.minOrderAmount === '' ? 0 : Number(form.minOrderAmount)
    const maxDiscount = form.maxDiscount === '' ? 0 : Number(form.maxDiscount)
    const usageLimit = form.usageLimit === '' ? 0 : Number(form.usageLimit)
    if (Number.isNaN(minOrderAmount) || minOrderAmount < 0) { toast.error('Minimum order cannot be negative'); return }
    if (Number.isNaN(maxDiscount) || maxDiscount < 0) { toast.error('Max cap cannot be negative'); return }
    if (!Number.isInteger(usageLimit) || usageLimit < 0) { toast.error('Usage limit must be a whole number (0 = unlimited)'); return }
    if (form.expiresAt && new Date(form.expiresAt) < new Date(new Date().toDateString())) {
      toast.error('Expiry date is in the past'); return
    }
    if (submitting) return
    setSubmitting(true)
    try {
      const api = editMode ? SummaryApi.updateCoupon : SummaryApi.createCoupon
      const response = await Axios({
        ...api,
        data: { ...form, code, discountValue, minOrderAmount, maxDiscount, usageLimit },
      })
      const data = ensureSuccess(response, 'Could not save this coupon')
      toast.success(data.message || 'Coupon saved')
      setShowForm(false)
      fetchCoupons()
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not save this coupon'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (id) => {
    if (deleting) return
    setDeleting(true)
    try {
      const response = await Axios({ ...SummaryApi.deleteCoupon, data: { _id: id } })
      const data = ensureSuccess(response, 'Could not delete this coupon')
      toast.success(data.message || 'Coupon deleted')
      setDeleteId(null)
      fetchCoupons()
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not delete this coupon'))
    } finally {
      setDeleting(false)
    }
  }

  const handleToggleActive = async (coupon) => {
    if (togglingId) return
    setTogglingId(coupon._id)
    try {
      const response = await Axios({ ...SummaryApi.updateCoupon, data: { _id: coupon._id, isActive: !coupon.isActive } })
      ensureSuccess(response, 'Could not update this coupon')
      toast.success(`Coupon ${!coupon.isActive ? 'activated' : 'deactivated'}`)
      fetchCoupons()
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not update this coupon'))
    } finally {
      setTogglingId(null)
    }
  }

  const isFreeShipping = form.discountType === 'free_shipping'

  return (
    <section>
      <div className='p-3 sm:p-4 bg-white shadow-sm flex items-center justify-between sticky top-0 z-10 border-b'>
        <h2 className='font-bold text-gray-800 text-base'>Coupon Management</h2>
        <div className='flex items-center gap-2'>
          <button onClick={handleExport} disabled={exporting} className='flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg font-semibold border border-[#789575] text-[#4f6b4e] hover:bg-[#E5E8CE] disabled:opacity-50 transition'>
            <FaDownload size={11} /> {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
          <button onClick={openCreate} className='btn-primary flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg font-semibold'>
            <FaPlus size={12} /> Add Coupon
          </button>
        </div>
      </div>

      {loading && <Loading />}
      {!loading && loadError && (
        <div className='p-4'><AdminErrorState message={loadError} onRetry={fetchCoupons} /></div>
      )}
      {!loading && !loadError && coupons.length === 0 && (
        <div className='p-4'><AdminEmptyState title='No coupons yet' hint='Create a coupon to offer a discount.' /></div>
      )}

      {!loading && coupons.length > 0 && (
        <>
          {/* Mobile: Cards */}
          <div className='block lg:hidden p-3 grid grid-cols-1 sm:grid-cols-2 gap-3'>
            {coupons.map(coupon => (
              <CouponCard key={coupon._id} coupon={coupon} onEdit={openEdit} onDelete={setDeleteId} onToggle={handleToggleActive} />
            ))}
          </div>

          {/* Desktop: Table */}
          <div className='hidden lg:block p-4 overflow-x-auto'>
            <table className='w-full text-sm border-collapse'>
              <thead>
                <tr className='bg-gray-100 text-left text-xs uppercase tracking-wide text-gray-500'>
                  <th className='px-3 py-3 border-b-2 border-gray-200'>Code</th>
                  <th className='px-3 py-3 border-b-2 border-gray-200'>Type</th>
                  <th className='px-3 py-3 border-b-2 border-gray-200'>Discount</th>
                  <th className='px-3 py-3 border-b-2 border-gray-200'>Min Order</th>
                  <th className='px-3 py-3 border-b-2 border-gray-200'>Usage</th>
                  <th className='px-3 py-3 border-b-2 border-gray-200'>Expires</th>
                  <th className='px-3 py-3 border-b-2 border-gray-200 text-center'>Active</th>
                  <th className='px-3 py-3 border-b-2 border-gray-200 text-center'>Actions</th>
                </tr>
              </thead>
              <tbody>
                {coupons.map(coupon => {
                  const isExpired = coupon.expiresAt && new Date(coupon.expiresAt) < new Date()
                  const info = typeInfo(coupon.discountType)
                  return (
                    <tr key={coupon._id} className={`border-b hover:bg-gray-50 ${!coupon.isActive ? 'opacity-60' : ''}`}>
                      <td className='px-3 py-3 font-mono font-bold tracking-wider text-gray-800'>
                        <span className='mr-1'>{info.icon}</span>{coupon.code}
                      </td>
                      <td className='px-3 py-3'>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${info.color}`}>{info.label}</span>
                      </td>
                      <td className='px-3 py-3 font-semibold'>
                        {coupon.discountType === 'free_shipping' ? 'Free Delivery' :
                          coupon.discountType === 'percentage' || coupon.discountType === 'first_order'
                            ? `${coupon.discountValue}%`
                            : `₹${coupon.discountValue}`}
                      </td>
                      <td className='px-3 py-3 text-gray-600'>{coupon.minOrderAmount > 0 ? `₹${coupon.minOrderAmount}` : '—'}</td>
                      <td className='px-3 py-3 text-gray-600'>
                        {coupon.usageLimit ? `${coupon.usageCount || 0}/${coupon.usageLimit}` : `${coupon.usageCount || 0} used`}
                      </td>
                      <td className={`px-3 py-3 text-xs ${isExpired ? 'text-red-500 font-semibold' : 'text-gray-600'}`}>
                        {coupon.expiresAt ? `${new Date(coupon.expiresAt).toLocaleDateString('en-IN')}${isExpired ? ' ⚠' : ''}` : 'No expiry'}
                      </td>
                      <td className='px-3 py-3 text-center'>
                        <button onClick={() => handleToggleActive(coupon)} className='inline-flex'>
                          {coupon.isActive ? <FaCheckCircle className='text-green-500' size={18} /> : <FaTimesCircle className='text-red-400' size={18} />}
                        </button>
                      </td>
                      <td className='px-3 py-3'>
                        <div className='flex gap-2 justify-center'>
                          <button onClick={() => openEdit(coupon)} className='bg-green-50 hover:bg-green-100 text-green-700 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1'>
                            <FaEdit size={11} /> Edit
                          </button>
                          <button onClick={() => setDeleteId(coupon._id)} className='bg-red-50 hover:bg-red-100 text-red-600 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1'>
                            <FaTrash size={11} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Create / Edit Modal */}
      {showForm && (
        <div className='fixed inset-0 bg-black bg-opacity-50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4'>
          <div className='bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full sm:max-w-lg max-h-[95vh] overflow-y-auto'>
            <div className='flex items-center justify-between p-4 border-b sticky top-0 bg-white z-10'>
              <h3 className='font-bold text-gray-800 text-base'>{editMode ? 'Edit Coupon' : 'Create New Coupon'}</h3>
              <button onClick={() => setShowForm(false)} className='w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-500'>
                <FaTimes />
              </button>
            </div>

            <form onSubmit={handleSubmit} className='p-4 space-y-4'>

              {/* Coupon Type Selection — visual tiles */}
              <div>
                <label className='block text-xs font-bold text-gray-600 mb-2 uppercase tracking-wide'>Coupon Type *</label>
                <div className='grid grid-cols-2 gap-2'>
                  {COUPON_TYPES.map(type => (
                    <button
                      key={type.value}
                      type='button'
                      onClick={() => setForm(prev => ({ ...prev, discountType: type.value, discountValue: '' }))}
                      className={`flex flex-col items-start gap-0.5 p-3 rounded-xl border-2 transition-all text-left ${
                        form.discountType === type.value
                          ? 'border-primary bg-primary/5 shadow-sm'
                          : 'border-gray-200 hover:border-gray-300 bg-white'
                      }`}
                    >
                      <span className='text-xl'>{type.icon}</span>
                      <span className={`text-xs font-bold leading-tight ${form.discountType === type.value ? 'text-primary' : 'text-gray-700'}`}>
                        {type.label}
                      </span>
                      <span className='text-[10px] text-gray-400 leading-tight'>{type.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Coupon Code */}
              <div>
                <label className='block text-xs font-semibold text-gray-600 mb-1'>Coupon Code *</label>
                <input
                  name='code' value={form.code} onChange={handleChange}
                  placeholder='e.g. SAVE20, FREESHIP, WELCOME10'
                  className='w-full border border-gray-200 rounded-xl px-4 py-3 text-sm uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-primary'
                  required
                />
              </div>

              {/* Discount Value — hidden for free_shipping */}
              {!isFreeShipping && (
                <div>
                  <label className='block text-xs font-semibold text-gray-600 mb-1'>
                    Discount Value *
                    {form.discountType === 'percentage' || form.discountType === 'first_order' ? ' (%)' : ' (₹)'}
                  </label>
                  <input
                    name='discountValue' type='number' min='0.01' step='0.01' max={form.discountType === 'flat' ? undefined : 100} value={form.discountValue} onChange={handleChange}
                    placeholder={form.discountType === 'percentage' || form.discountType === 'first_order' ? 'e.g. 20' : 'e.g. 100'}
                    className='w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary'
                    required={!isFreeShipping}
                  />
                </div>
              )}

              {isFreeShipping && (
                <div className='bg-green-50 border border-green-200 rounded-xl px-4 py-3 flex items-center gap-2 text-green-700 text-sm font-medium'>
                  <FaTruck size={14} /> Free shipping will be applied automatically — no discount value needed.
                </div>
              )}

              <div className='grid grid-cols-2 gap-3'>
                <div>
                  <label className='block text-xs font-semibold text-gray-600 mb-1'>Min Order (₹)</label>
                  <input
                    name='minOrderAmount' type='number' min='0' step='0.01' value={form.minOrderAmount} onChange={handleChange}
                    placeholder='0 = no minimum'
                    className='w-full border border-gray-200 rounded-xl px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary'
                  />
                </div>
                {(form.discountType === 'percentage' || form.discountType === 'first_order') && (
                  <div>
                    <label className='block text-xs font-semibold text-gray-600 mb-1'>Max Cap (₹)</label>
                    <input
                      name='maxDiscount' type='number' min='0' step='0.01' value={form.maxDiscount} onChange={handleChange}
                      placeholder='No cap'
                      className='w-full border border-gray-200 rounded-xl px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary'
                    />
                  </div>
                )}
                <div>
                  <label className='block text-xs font-semibold text-gray-600 mb-1'>Usage Limit</label>
                  <input
                    name='usageLimit' type='number' min='0' step='1' value={form.usageLimit} onChange={handleChange}
                    placeholder='Unlimited'
                    className='w-full border border-gray-200 rounded-xl px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary'
                  />
                </div>
                <div>
                  <label className='block text-xs font-semibold text-gray-600 mb-1'>Expiry Date</label>
                  <input
                    name='expiresAt' type='date' value={form.expiresAt} onChange={handleChange}
                    className='w-full border border-gray-200 rounded-xl px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary'
                  />
                </div>
              </div>

              {/* Razorpay Offer ID — optional, makes coupon appear inside the Razorpay checkout popup */}
              <div className='border border-blue-100 bg-blue-50 rounded-xl p-3 space-y-1.5'>
                <div className='flex items-center gap-1.5'>
                  <SiRazorpay size={13} className='text-blue-600' />
                  <label className='block text-xs font-bold text-blue-700 uppercase tracking-wide'>Razorpay Offer ID (optional)</label>
                </div>
                <input
                  name='razorpayOfferId' value={form.razorpayOfferId} onChange={handleChange}
                  placeholder='e.g. offer_XxxxxxxXxxxxxx'
                  className='w-full border border-blue-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white'
                />
                <p className='text-[11px] text-blue-500 leading-snug'>
                  Create a matching offer in Razorpay Dashboard → Checkout Settings → Discounts &amp; Cash Backs → copy the ID here. This makes the coupon appear inside the Razorpay payment popup.
                </p>
              </div>

              <div className='flex items-center gap-3 p-3 bg-gray-50 rounded-xl'>
                <input id='isActive' name='isActive' type='checkbox' checked={form.isActive} onChange={handleChange} className='w-4 h-4 accent-green-600' />
                <label htmlFor='isActive' className='text-sm font-medium text-gray-700'>Active — visible to customers</label>
              </div>

              <div className='flex gap-3 pt-1'>
                <button type='button' onClick={() => setShowForm(false)} className='flex-1 border border-gray-200 text-gray-700 py-3 rounded-xl text-sm font-semibold hover:bg-gray-50'>
                  Cancel
                </button>
                <button type='submit' disabled={submitting} className='flex-1 btn-primary py-3 rounded-xl text-sm font-bold disabled:opacity-50'>
                  {submitting ? 'Saving...' : editMode ? 'Update Coupon' : 'Create Coupon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AdminConfirmModal
        open={!!deleteId}
        title='Delete this coupon?'
        message={`Coupon ${coupons.find(c => c._id === deleteId)?.code || ''} will stop working for customers immediately. This cannot be undone.`}
        confirmLabel='Delete coupon'
        danger
        busy={deleting}
        onCancel={() => setDeleteId(null)}
        onConfirm={() => handleDelete(deleteId)}
      />
    </section>
  )
}

export default CouponAdmin
