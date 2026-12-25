import React, { useEffect, useMemo, useRef, useState } from 'react'
import CardLoading from '../components/CardLoading'
import SummaryApi from '../common/SummaryApi'
import Axios from '../utils/Axios'
import AxiosToastError from '../utils/AxiosToastError'
import CardProduct from '../components/CardProduct'
import { Link, useSearchParams } from 'react-router-dom'
import noDataImage from '../assets/nothing here yet.webp'

const normalise = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const singular = (word) => word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word

const productHaystack = (item) => normalise([
  item?.name,
  item?.description,
  item?.unit,
  ...(item?.category || []).map(c => typeof c === 'object' ? c.name : ''),
  ...(item?.subCategory || []).map(c => typeof c === 'object' ? c.name : ''),
].join(' '))

const matchesSearch = (item, searchText) => {
  const tokens = normalise(searchText).split(' ').filter(Boolean).map(singular)
  if (!tokens.length) return true
  const haystack = productHaystack(item)
  return tokens.every(token => haystack.includes(token))
}

const SearchPage = () => {
  const [searchParams] = useSearchParams()
  const searchText = searchParams.get('q') || ''
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [sortBy, setSortBy] = useState('featured')
  const [inStockOnly, setInStockOnly] = useState(false)
  const [priceBand, setPriceBand] = useState('all')
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const requestRef = useRef(0)
  const loadingArrayCard = new Array(10).fill(null)

  useEffect(() => {
    const requestId = ++requestRef.current
    const controller = new AbortController()

    const fetchData = async () => {
      setLoading(true)
      setLoadError(false)
      setData([])
      try {
        // Load the catalogue once and match name, description and category
        // names locally. This avoids slow text-index searches and makes
        // terms such as "silk" and category names reliable.
        const catalogue = await Axios({
          ...SummaryApi.searchProduct,
          data: { search: '', page: 1, limit: 100 },
          signal: controller.signal,
        })
        if (requestRef.current !== requestId) return

        const catalogueData = catalogue.data?.data || []
        const totalCount = catalogue.data?.totalCount || catalogueData.length

        if (searchText && totalCount > catalogueData.length) {
          const response = await Axios({
            ...SummaryApi.searchProduct,
            data: { search: searchText, page: 1, limit: 50 },
            signal: controller.signal,
          })
          if (requestRef.current !== requestId) return
          setData(response.data?.data || [])
        } else {
          setData(catalogueData.filter(item => matchesSearch(item, searchText)))
        }
      } catch (error) {
        if (error?.code !== 'ERR_CANCELED' && requestRef.current === requestId) {
          AxiosToastError(error)
          setLoadError(true)
        }
      } finally {
        if (requestRef.current === requestId) setLoading(false)
      }
    }

    fetchData()
    return () => controller.abort()
  }, [searchText, reloadKey])

  const visibleData = useMemo(() => [...data]
    .filter(item => !inStockOnly || item.stock > 0 || item.variants?.some(v => v.stock > 0))
    .filter(item => {
      const price = item.price - (item.price * (item.discount || 0) / 100)
      if (priceBand === 'under-999') return price < 999
      if (priceBand === '999-1999') return price >= 999 && price <= 1999
      if (priceBand === 'above-1999') return price > 1999
      return true
    })
    .sort((a, b) => {
      const price = item => item.price - (item.price * (item.discount || 0) / 100)
      if (sortBy === 'price-low') return price(a) - price(b)
      if (sortBy === 'price-high') return price(b) - price(a)
      if (sortBy === 'rating') return (b.avgRating || 0) - (a.avgRating || 0)
      return 0
    }), [data, inStockOnly, priceBand, sortBy])

  return (
    <section className='ak-page'>
      <div className='container mx-auto px-4 py-8 sm:py-12'>
        <p className='ak-eyebrow'>Akshara Collection</p>
        <div className='flex flex-col md:flex-row md:items-end md:justify-between gap-4 mt-2'>
          <div>
            <h1 className='font-serif text-4xl sm:text-5xl font-semibold text-stone-950'>{searchText ? `Results for “${searchText}”` : 'Search sarees'}</h1>
            <p className='text-sm text-stone-500 mt-2'>{loading ? 'Searching the collection…' : `${visibleData.length} saree${visibleData.length === 1 ? '' : 's'} found · Actual prices shown`}</p>
          </div>
          <div className='flex flex-wrap items-center gap-3'>
            <label className='inline-flex items-center gap-2 rounded-full bg-white border border-amber-200 px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm cursor-pointer'>
              <input type='checkbox' checked={inStockOnly} onChange={e => setInStockOnly(e.target.checked)} className='accent-rose-800' /> In stock only
            </label>
            <select value={priceBand} onChange={e => setPriceBand(e.target.value)} className='rounded-full bg-white border border-amber-200 px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm outline-none focus:border-rose-700' aria-label='Filter by price'>
              <option value='all'>All prices</option>
              <option value='under-999'>Under ₹999</option>
              <option value='999-1999'>₹999–₹1,999</option>
              <option value='above-1999'>Above ₹1,999</option>
            </select>
            <select value={sortBy} onChange={e => setSortBy(e.target.value)} className='rounded-full bg-white border border-amber-200 px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm outline-none focus:border-rose-700' aria-label='Sort sarees'>
              <option value='featured'>Featured</option>
              <option value='price-low'>Price: Low to High</option>
              <option value='price-high'>Price: High to Low</option>
              <option value='rating'>Top Rated</option>
            </select>
          </div>
        </div>

        <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 py-7 gap-3 sm:gap-5'>
          {visibleData.map((p, index) => (
            <CardProduct data={p} key={p?._id + 'searchProduct' + index} />
          ))}
          {loading && loadingArrayCard.map((_, index) => (
            <CardLoading key={'loadingsearchpage' + index} />
          ))}
        </div>

        {loadError && !loading ? (
          <div className='ak-card max-w-2xl mx-auto px-6 py-12 text-center'><h2 className='font-serif text-3xl font-semibold text-stone-950'>Search unavailable</h2><p className='text-sm text-stone-500 mt-2'>Please check your connection and try again.</p><button onClick={() => setReloadKey(k => k + 1)} className='ak-btn-primary px-6 py-3 text-sm mt-6'>Try again</button></div>
        ) : !visibleData[0] && !loading && (
          <div className='ak-card flex flex-col justify-center items-center w-full max-w-2xl mx-auto px-6 py-12 text-center'>
            <img src={noDataImage} alt='' className='w-full max-w-[220px] block opacity-80' />
            <h2 className='font-serif text-3xl font-semibold text-stone-950 mt-4'>No sarees found</h2>
            <p className='text-sm text-stone-500 leading-relaxed mt-2 max-w-md'>Try silk, cotton, Bandhani or festive. You can also explore all categories.</p>
            <div className='flex flex-wrap justify-center gap-3 mt-6'>
              <Link to='/categories' className='ak-btn-primary px-6 py-3 text-sm'>Explore Categories</Link>
              <Link to='/' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Go Home</Link>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

export default SearchPage
