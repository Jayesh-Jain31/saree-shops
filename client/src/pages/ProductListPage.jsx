import React, { useEffect, useMemo, useState } from 'react'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { Link, useParams } from 'react-router-dom'
import BackButton from '../components/BackButton'
import AxiosToastError from '../utils/AxiosToastError'
import Loading from '../components/Loading'
import CardProduct from '../components/CardProduct'
import ProductFilters, { EMPTY_FILTERS, matchesProductFilters } from '../components/ProductFilters'
import { useSelector } from 'react-redux'
import { valideURLConvert } from '../utils/valideURLConvert'
import { FaBoxOpen } from 'react-icons/fa'

const isValidObjectId = (id) => id && id !== 'undefined' && id !== 'null' && /^[a-f\d]{24}$/i.test(id)

const ProductListPage = () => {
  const [data, setData] = useState([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [totalCount, setTotalCount] = useState(0)
  const [sortBy, setSortBy] = useState('featured')
  const [inStockOnly, setInStockOnly] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [notFound, setNotFound] = useState(false)
  const params = useParams()
  const AllSubCategory = useSelector(state => state.product.allSubCategory)
  const [DisplaySubCatory, setDisplaySubCategory] = useState([])

  const subCategoryParam = params?.subCategory || ''
  const categoryParam   = params?.category   || ''

  const subCategoryParts = subCategoryParam.split('-')
  const categoryParts    = categoryParam.split('-')

  const subCategoryId   = subCategoryParts.slice(-1)[0]
  const categoryId      = categoryParts.slice(-1)[0]
  const subCategoryName = subCategoryParts.slice(0, -1).join(' ')

  const isValid = isValidObjectId(categoryId) && isValidObjectId(subCategoryId)

  const fetchProductdata = async (pageToLoad = 1) => {
    if (!isValid) {
      setNotFound(true)
      return
    }
    try {
      setLoading(true)
      setNotFound(false)
      const response = await Axios({
        ...SummaryApi.getProductByCategoryAndSubCategory,
        data: {
          categoryId,
          subCategoryId,
          page: pageToLoad,
          limit: 12,
        }
      })
      const { data: responseData } = response
      if (responseData.success) {
        if (pageToLoad === 1) {
          setData(responseData.data)
        } else {
          setData(prev => [...prev, ...responseData.data])
        }
        setTotalCount(responseData.totalCount || 0)
        setPage(pageToLoad)
      }
    } catch (error) {
      AxiosToastError(error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setData([])
    setFilters(EMPTY_FILTERS)
    setPage(1)
    fetchProductdata(1)
  }, [params])

  const visibleData = useMemo(() => [...data]
    .filter(item => !inStockOnly || item.stock > 0 || item.variants?.some(v => v.stock > 0))
    .filter(item => matchesProductFilters(item, filters))
    .sort((a, b) => {
      const price = item => item.price - (item.price * (item.discount || 0) / 100)
      if (sortBy === 'price-low') return price(a) - price(b)
      if (sortBy === 'price-high') return price(b) - price(a)
      if (sortBy === 'rating') return (b.avgRating || 0) - (a.avgRating || 0)
      return 0
    }), [data, inStockOnly, filters, sortBy])

  useEffect(() => {
    if (!isValidObjectId(categoryId)) return
    const sub = AllSubCategory.filter(s =>
      s.category.some(el => el._id === categoryId)
    )
    setDisplaySubCategory(sub)
  }, [params, AllSubCategory])

  if (notFound) {
    return (
      <section className='sticky top-24 lg:top-20'>
        <div className='container sticky top-24 mx-auto grid grid-cols-[90px,1fr] md:grid-cols-[200px,1fr] lg:grid-cols-[280px,1fr]'>

          {/* Empty sidebar */}
          <div className='min-h-[88vh] max-h-[88vh] overflow-y-scroll grid gap-1 shadow-sm scrollbarCustom bg-[#f7f8ec] border-r border-amber-100 py-2'>
            {DisplaySubCatory.map((s) => {
              const link = `/${valideURLConvert(s?.category[0]?.name)}-${s?.category[0]?._id}/${valideURLConvert(s.name)}-${s._id}`
              return (
                <Link
                  key={s._id}
                  to={link}
                  className='w-full p-2 lg:flex items-center lg:w-full lg:h-16 box-border lg:gap-4 border-b hover:bg-rose-50 cursor-pointer'
                >
                  <div className='w-fit max-w-28 mx-auto lg:mx-0 bg-white rounded box-border'>
                    <img src={s.image} alt='subCategory' className='w-14 lg:h-14 lg:w-12 h-full object-scale-down' />
                  </div>
                  <p className='-mt-6 lg:mt-0 text-xs text-center lg:text-left lg:text-base'>{s.name}</p>
                </Link>
              )
            })}
          </div>

          {/* Unavailable message */}
          <div className='sticky top-20 flex flex-col items-center justify-center min-h-[70vh] ak-page px-6 text-center'>
            <div className='w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-4'>
              <FaBoxOpen className='text-gray-300' size={36} />
            </div>
            <h2 className='font-serif text-3xl font-semibold text-stone-950 mb-2'>Category unavailable</h2>
            <p className='text-sm text-gray-400 max-w-xs'>
              Sorry, this category doesn't exist or may have been removed. Please choose another category from the sidebar.
            </p>
          </div>
        </div>
      </section>
    )
  }

  return (
    <>
    <div className='container mx-auto px-4 pt-3'>
      <BackButton />
    </div>
    <section className='sticky top-24 lg:top-20'>
      <div className='container sticky top-24 mx-auto grid grid-cols-[90px,1fr] md:grid-cols-[200px,1fr] lg:grid-cols-[280px,1fr]'>

        {/* Sub category sidebar */}
        <div className='min-h-[88vh] max-h-[88vh] overflow-y-scroll grid gap-1 shadow-sm scrollbarCustom bg-[#f7f8ec] border-r border-amber-100 py-2'>
          {DisplaySubCatory.map((s) => {
            const link = `/${valideURLConvert(s?.category[0]?.name)}-${s?.category[0]?._id}/${valideURLConvert(s.name)}-${s._id}`
            return (
              <Link
                key={s._id}
                to={link}
                className={`w-full p-2 lg:flex items-center lg:w-full lg:h-16 box-border lg:gap-4 border-b hover:bg-rose-50 cursor-pointer ${subCategoryId === s._id ? 'bg-rose-50' : ''}`}
              >
                <div className='w-fit max-w-28 mx-auto lg:mx-0 bg-white rounded box-border'>
                  <img src={s.image} alt='subCategory' className='w-14 lg:h-14 lg:w-12 h-full object-scale-down' />
                </div>
                <p className='-mt-6 lg:mt-0 text-xs text-center lg:text-left lg:text-base'>{s.name}</p>
              </Link>
            )
          })}
        </div>

        {/* Product grid */}
        <div className='sticky top-20'>
          <div className='bg-[#f7f8ec]/95 backdrop-blur border-b border-amber-100 p-4 sm:p-5 z-10'>
            <p className='ak-eyebrow'>Akshara Collection</p>
            <div className='flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mt-1'>
              <div><h1 className='font-serif text-2xl sm:text-3xl font-semibold text-stone-950'>{subCategoryName || 'Sarees'}</h1><p className='text-xs text-stone-500 mt-1'>{totalCount} saree{totalCount === 1 ? '' : 's'} · Actual prices shown</p></div>
              <div className='flex flex-wrap gap-2'>
                <label className='inline-flex items-center gap-2 rounded-full bg-white border border-amber-200 px-3 py-2 text-xs font-semibold text-stone-700 cursor-pointer'><input type='checkbox' checked={inStockOnly} onChange={e => setInStockOnly(e.target.checked)} className='accent-rose-800' /> In stock</label>
                <select value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label='Sort sarees' className='rounded-full bg-white border border-amber-200 px-3 py-2 text-xs font-semibold text-stone-700 outline-none'>
                  <option value='featured'>Featured</option><option value='price-low'>Price: Low to High</option><option value='price-high'>Price: High to Low</option><option value='rating'>Top Rated</option>
                </select>
              </div>
            </div>
          </div>

          <div className='px-3 pt-3 sm:px-4'>
            <ProductFilters data={data} filters={filters} onChange={setFilters} />
          </div>

          <div className='min-h-[80vh] max-h-[80vh] overflow-y-auto relative'>
            {!loading && visibleData.length === 0 && (
              <div className='flex flex-col items-center justify-center h-[60vh] text-center px-6'>
                <div className='w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-3'>
                  <FaBoxOpen className='text-gray-300' size={28} />
                </div>
                <p className='font-serif text-2xl font-semibold text-stone-950 mb-1'>No sarees here yet</p>
                <p className='text-sm text-stone-500'>Try clearing the filters, explore another category, or check back soon.</p>
              </div>
            )}

            <div className='grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 p-2 gap-2 md:p-4 md:gap-4'>
              {visibleData.map((p, index) => (
                <CardProduct
                  data={p}
                  key={p._id + 'productSubCategory' + index}
                  grid
                />
              ))}
            </div>

            {loading && <Loading />}
            {!loading && data.length < totalCount && (
              <div className='flex justify-center py-6'><button onClick={() => fetchProductdata(page + 1)} className='ak-btn-primary px-6 py-3 text-sm'>Load more sarees</button></div>
            )}
          </div>
        </div>

      </div>
    </section>
    </>
  )
}

export default ProductListPage
