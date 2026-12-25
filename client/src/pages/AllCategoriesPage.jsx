import React, { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { useSearchParams } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import CardProduct from '../components/CardProduct'
import { FaBoxOpen } from 'react-icons/fa'
import BackButton from '../components/BackButton'

const AllCategoriesPage = () => {
  const allCategory = useSelector(state => state.product.allCategory)
  const [selectedCat, setSelectedCat] = useState(null)
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedCategoryId = searchParams.get('category')

  // Tracks which category ID the latest fetch belongs to
  const activeFetchId = useRef(null)

  // Homepage/header "View all" links deep-link with ?category=<id>.
  // Fall back to the first category when no valid category is requested.
  useEffect(() => {
    if (!allCategory?.length) return
    const requested = allCategory.find(cat => String(cat._id) === String(requestedCategoryId))
    const next = requested || selectedCat || allCategory[0]
    if (String(next?._id) !== String(selectedCat?._id)) {
      setSelectedCat(next)
    }
    // selectedCat is intentionally not a dependency: this syncs URL -> selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allCategory, requestedCategoryId])

  const handleSelectCategory = (cat) => {
    setSelectedCat(cat)
    setSearchParams({ category: cat._id })
  }

  // Fetch products when category changes — stale fetch results are discarded
  useEffect(() => {
    if (!selectedCat?._id) return

    const catId = selectedCat._id
    activeFetchId.current = catId

    setLoading(true)
    setProducts([])

    Axios({
      ...SummaryApi.getProductByCategory,
      data: { id: catId, limit: 100 }
    })
      .then(res => {
        // Only apply if this fetch is still the latest
        if (activeFetchId.current !== catId) return
        if (res.data.success) {
          setProducts(res.data.data || [])
        }
      })
      .catch(() => {})
      .finally(() => {
        if (activeFetchId.current === catId) setLoading(false)
      })
  }, [selectedCat])

  return (
    <div className='ak-page'>
      <div className='px-4 pt-3 pb-1'>
        <BackButton />
      </div>
    <div className='flex bg-transparent' style={{ height: 'calc(100vh - 120px)' }}>

      {/* ── Left sidebar ── */}
      <aside className='w-20 sm:w-24 flex-shrink-0 bg-[#f7f8ec] border-r border-amber-100 overflow-y-auto'>
        {allCategory.map(cat => {
          const active = selectedCat?._id === cat._id
          return (
            <button
              key={cat._id}
              onClick={() => handleSelectCategory(cat)}
              className={`w-full flex flex-col items-center gap-1 px-1 py-2.5 border-b border-gray-50 transition-all ${
                active
                  ? 'bg-rose-50 border-l-4 border-l-rose-800'
                  : 'hover:bg-white border-l-4 border-l-transparent'
              }`}
            >
              <div className={`w-12 h-12 rounded-full overflow-hidden flex-shrink-0 border-2 transition-all ${
                active ? 'border-rose-800' : 'border-gray-100'
              }`}>
                <img
                  src={cat.image}
                  alt={cat.name}
                  className='w-full h-full object-cover'
                />
              </div>
              <span className={`text-[10px] sm:text-xs font-semibold text-center leading-tight line-clamp-2 ${
                active ? 'text-rose-800' : 'text-gray-600'
              }`}>
                {cat.name}
              </span>
            </button>
          )
        })}
      </aside>

      {/* ── Right content ── */}
      <main className='flex-1 overflow-y-auto'>

        {/* Category header */}
        {selectedCat && (
          <div className='sticky top-0 z-10 bg-[#f7f8ec]/95 backdrop-blur border-b border-amber-100 px-4 py-3 flex items-center gap-3'>
            <div className='w-9 h-9 rounded-full overflow-hidden border border-gray-200 flex-shrink-0'>
              <img src={selectedCat.image} alt={selectedCat.name} className='w-full h-full object-cover' />
            </div>
            <div><p className='ak-eyebrow'>Shop the edit</p><h2 className='font-serif font-semibold text-stone-950 text-2xl leading-tight'>{selectedCat.name}</h2></div>
          </div>
        )}

        <div className='p-2'>
          {loading ? (
            <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2'>
              {new Array(6).fill(null).map((_, i) => (
                <div key={i} className='bg-white rounded-xl p-2 animate-pulse'>
                  <div className='bg-rose-100 aspect-square rounded-lg mb-2' />
                  <div className='bg-rose-100 h-2.5 rounded w-3/4 mb-1' />
                  <div className='bg-rose-100 h-2.5 rounded w-1/2' />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className='flex flex-col items-center justify-center py-20 text-gray-400 gap-3'>
              <FaBoxOpen size={48} />
              <p className='font-serif text-2xl font-semibold text-stone-950'>No sarees in this category yet</p><p className='text-sm text-stone-500'>Please explore another edit.</p>
            </div>
          ) : (
            <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2'>
              {products.map(p => (
                <CardProduct key={p._id} data={p} grid={true} />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
    </div>
  )
}

export default AllCategoriesPage
