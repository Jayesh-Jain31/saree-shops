import React, { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'

const formatDate = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

const TrackOrder = () => {
  const [searchParams] = useSearchParams()
  const [orderId, setOrderId] = useState(searchParams.get('orderId') || '')
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [order, setOrder] = useState(null)

  const handleSubmit = async (event) => {
    event.preventDefault()
    const cleanOrderId = orderId.trim()
    const cleanPhone = phone.replace(/\D/g, '').slice(-10)
    if (!cleanOrderId || cleanPhone.length !== 10) {
      setError('Please enter your Order ID and the 10-digit phone number used for the order.')
      setOrder(null)
      return
    }
    try {
      setLoading(true)
      setError('')
      setOrder(null)
      const response = await Axios({
        ...SummaryApi.trackOrder,
        data: { orderId: cleanOrderId, phone: cleanPhone },
      })
      if (response.data?.success) {
        setOrder(response.data.data)
      } else {
        setError(response.data?.message || 'We could not find that order. Please check and try again.')
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Something went wrong. Please try again in a moment.')
    } finally {
      setLoading(false)
    }
  }

  const inputClass = 'w-full min-h-12 rounded-2xl border border-[#789575]/40 bg-white px-4 py-3 text-base text-[#2f4230] outline-none focus:border-[#789575] focus:ring-2 focus:ring-[#789575]/30'

  return (
    <section className='ak-page'>
      <div className='container mx-auto max-w-2xl px-4 py-8 sm:py-12'>
        <p className='ak-eyebrow'>Akshara Collection</p>
        <h1 className='font-serif text-4xl sm:text-5xl font-semibold text-stone-950 mt-2'>Track your order</h1>
        <p className='text-sm text-stone-500 mt-2 leading-relaxed'>
          No login needed. Enter the Order ID from your confirmation message and the phone number you used while ordering.
        </p>

        <form onSubmit={handleSubmit} className='mt-6 rounded-3xl border border-[#789575]/25 bg-[#E5E8CE]/50 p-4 sm:p-6'>
          <label className='block text-sm font-bold text-[#2f4230]'>
            Order ID
            <input
              value={orderId}
              onChange={e => setOrderId(e.target.value)}
              placeholder='Example: ORD-…'
              autoComplete='off'
              className={`${inputClass} mt-1.5`}
            />
          </label>
          <label className='block text-sm font-bold text-[#2f4230] mt-4'>
            Phone number
            <input
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder='10-digit mobile number'
              inputMode='tel'
              autoComplete='tel'
              className={`${inputClass} mt-1.5`}
            />
          </label>
          {error && (
            <p role='alert' className='mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700'>{error}</p>
          )}
          <button
            type='submit'
            disabled={loading}
            className='ak-btn-primary mt-5 min-h-12 w-full px-6 py-3 text-sm disabled:opacity-60'
          >
            {loading ? 'Checking your order…' : 'Track order'}
          </button>
        </form>

        {order && (
          <div className='mt-6 rounded-3xl border border-[#789575]/25 bg-white p-4 sm:p-6 shadow-sm'>
            <div className='flex flex-wrap items-start justify-between gap-3'>
              <div className='min-w-0'>
                <p className='text-[11px] font-bold uppercase tracking-wide text-[#5f7f5e]'>Order ID</p>
                <p className='font-semibold text-[#2f4230] break-all'>{order.orderId}</p>
                {order.placedAt && <p className='text-xs text-stone-500 mt-1'>Placed on {formatDate(order.placedAt)}</p>}
              </div>
              <span className='rounded-full bg-[#E5E8CE] border border-[#789575]/40 px-3.5 py-1.5 text-sm font-bold text-[#2f4230]'>{order.status}</span>
            </div>

            <ol className='mt-6 space-y-0'>
              {(order.timeline || []).map((step, index, steps) => (
                <li key={step.label} className='relative flex gap-3 pb-5 last:pb-0'>
                  {index < steps.length - 1 && (
                    <span className={`absolute left-[11px] top-6 h-[calc(100%-20px)] w-0.5 ${steps[index + 1]?.done ? 'bg-[#789575]' : 'bg-[#789575]/25'}`} />
                  )}
                  <span className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold ${step.done ? 'border-[#789575] bg-[#789575] text-white' : 'border-[#789575]/40 bg-white text-[#789575]'}`}>
                    {step.done ? '✓' : index + 1}
                  </span>
                  <span className={`text-sm ${step.done ? 'font-bold text-[#2f4230]' : 'text-stone-400'}`}>{step.label}</span>
                </li>
              ))}
            </ol>

            {order.awbCode && (
              <p className='mt-5 rounded-2xl bg-[#E5E8CE]/60 border border-[#789575]/25 px-4 py-3 text-sm text-[#2f4230]'>
                Courier tracking number (AWB): <span className='font-bold break-all'>{order.awbCode}</span>
              </p>
            )}
            {order.deliveredAt && <p className='mt-3 text-sm text-stone-500'>Delivered on {formatDate(order.deliveredAt)}</p>}
            {order.cancelledAt && <p className='mt-3 text-sm text-stone-500'>Cancelled on {formatDate(order.cancelledAt)}</p>}

            {(order.items || []).length > 0 && (
              <div className='mt-6 border-t border-[#789575]/20 pt-4'>
                <h2 className='font-serif text-xl font-semibold text-stone-950'>Your saree{order.items.length === 1 ? '' : 's'}</h2>
                <ul className='mt-3 space-y-3'>
                  {order.items.map((item, index) => (
                    <li key={index} className='flex items-center gap-3'>
                      {item.image
                        ? <img src={item.image} alt='' className='h-14 w-12 shrink-0 rounded-xl object-cover border border-[#789575]/25' />
                        : <span className='flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-[#E5E8CE] text-[#789575] font-serif font-bold'>A</span>}
                      <span className='min-w-0 text-sm text-[#2f4230]'>
                        <span className='block font-semibold truncate'>{item.name}</span>
                        <span className='text-stone-500'>{item.variant ? `${item.variant} · ` : ''}Qty {item.quantity}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <p className='mt-6 text-center text-sm text-stone-500'>
          Need help with your order? <Link to='/page/contact-us' className='font-bold text-[#2f4230] underline underline-offset-2'>Contact us</Link>
        </p>
      </div>
    </section>
  )
}

export default TrackOrder
