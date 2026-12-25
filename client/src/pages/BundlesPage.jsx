import React, { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import toast from 'react-hot-toast'
import { FaBoxOpen, FaShoppingBag } from 'react-icons/fa'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import AxiosToastError from '../utils/AxiosToastError'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import { useGlobalContext } from '../provider/GlobalProvider'

const linePricing = (entry) => {
  const product = entry?.productId && typeof entry.productId === 'object' ? entry.productId : null
  const quantity = Math.max(1, Number(entry?.quantity) || 1)
  const variant = entry?.selectedVariant || null
  const unitOfferPrice = Number(entry?.unitOfferPrice)
  const offerPrice = Number.isFinite(unitOfferPrice)
    ? unitOfferPrice
    : pricewithDiscount(variant?.price ?? product?.price, product?.discount)
  const stock = variant ? variant.stock : product?.stock
  const available = entry?.available !== undefined
    ? entry.available === true
    : !!product && product.publish !== false && (stock === null || stock === undefined || Number(stock) >= quantity)
  return { product, quantity, variant, offerPrice, available }
}

const BundleCard = ({ bundle }) => {
  const user = useSelector(state => state.user)
  const navigate = useNavigate()
  const { fetchCartItem } = useGlobalContext()
  const [adding, setAdding] = useState(false)
  const lines = (bundle.products || []).map(linePricing)
  const offerTotal = Number.isFinite(Number(bundle.offerTotal))
    ? Number(bundle.offerTotal)
    : lines.reduce((sum, line) => sum + line.offerPrice * line.quantity, 0)
  const bundleDiscount = Math.min(offerTotal, Math.max(0, Number(bundle.bundleDiscount) || 0))
  const finalPrice = Number.isFinite(Number(bundle.finalPrice))
    ? Number(bundle.finalPrice)
    : Math.max(0, offerTotal - bundleDiscount)
  const available = bundle.available !== undefined
    ? bundle.available === true
    : lines.length >= 2 && lines.every(line => line.available)
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0)

  const addCombo = async () => {
    if (adding || !available) return
    if (!user?._id) {
      toast('Please login to add this combo to your bag', {
        icon: '🔒',
        style: { borderRadius: '10px', background: '#2f4230', color: '#f7f8ec' },
      })
      navigate('/login?return=%2Fdashboard%2Fbundles')
      return
    }
    setAdding(true)
    try {
      const response = await Axios({
        ...SummaryApi.addBundleToCart,
        url: `/api/bundle/${bundle._id}/add-to-cart`,
        data: {},
      })
      if (!response.data?.success) throw new Error(response.data?.message || 'Unable to add this combo')
      const firstImage = bundle.image || lines.find(line => line.product?.image?.[0])?.product?.image?.[0] || ''
      window.dispatchEvent(new CustomEvent('akshara:add-to-bag', {
        detail: { name: `${bundle.name} combo`, image: firstImage },
      }))
      toast.success(bundleDiscount > 0
        ? `Combo added — you save ${DisplayPriceInRupees(bundleDiscount)}`
        : 'Combo added to your bag')
      if (fetchCartItem) await fetchCartItem()
    } catch (error) {
      AxiosToastError(error)
    } finally {
      setAdding(false)
    }
  }

  return (
    <article className='bg-white rounded-[1.5rem] border border-[#789575]/25 shadow-sm overflow-hidden hover:shadow-md transition-shadow flex flex-col'>
      <div className='relative'>
        {bundle.image ? (
          <img src={bundle.image} alt={bundle.name} className='w-full h-44 object-cover' />
        ) : (
          <div className='w-full h-32 bg-[#E5E8CE] flex items-center justify-center'>
            <FaBoxOpen className='text-[#789575]' size={42} />
          </div>
        )}
        <span className='absolute top-3 left-3 bg-[#2f4230] text-[#f7f8ec] text-[10px] font-bold px-2.5 py-1 rounded-full'>
          {bundle.label || 'Combo'}
        </span>
        {bundleDiscount > 0 && (
          <span className='absolute top-3 right-3 bg-[#789575] text-white text-[10px] font-bold px-2.5 py-1 rounded-full'>
            Save {DisplayPriceInRupees(bundleDiscount)}
          </span>
        )}
      </div>

      <div className='p-5 flex flex-1 flex-col'>
        <h3 className='font-serif font-semibold text-[#2f4230] text-xl leading-tight'>{bundle.name}</h3>
        {bundle.description && <p className='text-sm text-stone-500 mt-1 line-clamp-2'>{bundle.description}</p>}
        <p className='mt-3 text-sm text-stone-600'>
          {totalQuantity} saree{totalQuantity !== 1 ? 's' : ''} together in one combo. One tap adds the full set to your bag.
        </p>

        <div className='mt-4 space-y-1.5'>
          <p className='text-[10px] font-bold text-[#789575] uppercase tracking-[0.14em]'>Combo includes</p>
          {lines.map((line, index) => {
            if (!line.product) return null
            const slug = line.product.name?.toLowerCase().replace(/\s+/g, '-')
            return (
              <Link
                key={`${line.product._id}-${index}`}
                to={`/product/${slug}-${line.product._id}`}
                className='flex items-center gap-3 hover:bg-[#f7f8ec] rounded-xl p-2 transition'
              >
                <img
                  src={line.variant?.image || line.product.image?.[0]}
                  alt={line.product.name}
                  className='w-11 h-11 rounded-lg object-cover border border-[#789575]/20 flex-shrink-0'
                />
                <span className='min-w-0 flex-1'>
                  <span className='block text-sm font-medium text-stone-800 truncate'>
                    {line.product.name}{line.variant?.name ? ` · ${line.variant.name}` : ''}
                  </span>
                  <span className='block text-xs text-stone-500'>
                    {DisplayPriceInRupees(line.offerPrice)} × {line.quantity}
                    {!line.available && <span className='text-red-600 font-semibold'> · Unavailable</span>}
                  </span>
                </span>
              </Link>
            )
          })}
        </div>

        <div className='mt-5 pt-4 border-t border-[#789575]/20'>
          <div className='flex items-end justify-between gap-3'>
            <div>
              <p className='text-[10px] font-bold uppercase tracking-[0.14em] text-[#789575]'>Combo price</p>
              <p className='text-2xl font-bold text-[#2f4230]'>{DisplayPriceInRupees(finalPrice)}</p>
            </div>
            {bundleDiscount > 0 && (
              <div className='text-right'>
                <p className='text-sm text-stone-400 line-through'>{DisplayPriceInRupees(offerTotal)}</p>
                <p className='text-xs font-semibold text-[#4f6b4e]'>You save {DisplayPriceInRupees(bundleDiscount)}</p>
              </div>
            )}
          </div>
          <button
            type='button'
            onClick={addCombo}
            disabled={adding || !available}
            className='mt-4 w-full min-h-12 rounded-full bg-[#2f4230] text-[#f7f8ec] font-semibold flex items-center justify-center gap-2 shadow-sm hover:bg-[#789575] active:scale-[0.98] transition disabled:bg-stone-300 disabled:text-stone-500 disabled:cursor-not-allowed'
          >
            <FaShoppingBag size={14} />
            {adding ? 'Adding combo…' : available ? 'Add Combo to Bag' : 'Combo unavailable'}
          </button>
          {!available && (
            <p className='mt-2 text-center text-xs text-red-600'>One saree in this combo is out of stock or unavailable.</p>
          )}
        </div>
      </div>
    </article>
  )
}

const BundlesPage = () => {
  const [bundles, setBundles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadBundles = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await Axios({ ...SummaryApi.getBundles, params: { activeOnly: 'true' } })
      if (!response.data?.success) throw new Error(response.data?.message || 'Unable to load combos')
      setBundles(Array.isArray(response.data.data) ? response.data.data : [])
    } catch (loadError) {
      setBundles([])
      setError(loadError?.response?.data?.message || loadError?.message || 'Unable to load combos')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadBundles() }, [loadBundles])

  if (loading) return (
    <div className='min-h-screen bg-[#f7f8ec] flex items-center justify-center'>
      <div className='w-10 h-10 border-4 border-[#789575] border-t-transparent rounded-full animate-spin' />
    </div>
  )

  return (
    <div className='min-h-screen bg-[#f7f8ec] py-8 px-4'>
      <div className='max-w-5xl mx-auto'>
        <div className='flex items-center gap-3 mb-7'>
          <span className='w-12 h-12 rounded-full bg-[#E5E8CE] flex items-center justify-center'>
            <FaBoxOpen className='text-[#2f4230]' size={22} />
          </span>
          <div>
            <h1 className='font-serif text-3xl font-semibold text-[#2f4230]'>Saree Combos</h1>
            <p className='text-sm text-stone-500'>Hand-picked sarees that work beautifully together</p>
          </div>
        </div>

        {error ? (
          <div className='text-center py-16 bg-white rounded-[1.5rem] border border-[#789575]/25 px-5'>
            <FaBoxOpen size={52} className='mx-auto mb-4 text-[#789575] opacity-50' />
            <p className='font-semibold text-lg text-[#2f4230]'>Combos could not be loaded</p>
            <p className='text-sm text-stone-500 mt-1'>{error}</p>
            <button onClick={loadBundles} className='mt-5 px-6 py-2.5 rounded-full bg-[#2f4230] text-[#f7f8ec] font-semibold'>
              Try again
            </button>
          </div>
        ) : !bundles.length ? (
          <div className='text-center py-16 bg-white rounded-[1.5rem] border border-[#789575]/25 px-5'>
            <FaBoxOpen size={56} className='mx-auto mb-4 text-[#789575] opacity-40' />
            <p className='font-semibold text-lg text-[#2f4230]'>No combos available right now</p>
            <p className='text-sm text-stone-500 mt-1'>Please explore the collection or check back soon.</p>
          </div>
        ) : (
          <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5'>
            {bundles.map(bundle => <BundleCard key={bundle._id} bundle={bundle} />)}
          </div>
        )}
      </div>
    </div>
  )
}

export default BundlesPage
