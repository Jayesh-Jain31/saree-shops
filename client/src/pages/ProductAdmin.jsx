import React, { useEffect, useState } from 'react'
import SummaryApi from '../common/SummaryApi'
import Axios from '../utils/Axios'
import Loading from '../components/Loading'
import ProductCardAdmin from '../components/ProductCardAdmin'
import { IoSearchOutline } from "react-icons/io5"
import BulkImportModal from '../components/BulkImportModal'
import { FaFileImport } from 'react-icons/fa'
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers'
import { AdminEmptyState, AdminErrorState } from '../components/AdminConfirmModal'

const ProductAdmin = () => {
  const [productData, setProductData] = useState([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [totalPageCount, setTotalPageCount] = useState(1)
  const [search, setSearch] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const [showImport, setShowImport] = useState(false)
  const [loadError, setLoadError] = useState('')

  const fetchProductData = async () => {
    try {
      setLoading(true)
      setLoadError('')
      // getProduct is a GET endpoint — page/search must go as query params,
      // not a request body (which GET ignores).
      const response = await Axios({
        ...SummaryApi.getProduct,
        params: { page, limit: 12, search }
      })
      const responseData = ensureSuccess(response, 'Could not load products')
      setTotalPageCount(responseData.totalNoPage || responseData.data?.totalNoPage || 1)
      setProductData(Array.isArray(responseData.data) ? responseData.data : responseData.data?.products || [])
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'Could not load products'))
      setProductData([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchProductData() }, [page, search])

  const handleNext = () => { if (page !== totalPageCount) setPage(p => p + 1) }
  const handlePrevious = () => { if (page > 1) setPage(p => p - 1) }
  const handleOnChange = (e) => setSearchInput(e.target.value)

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setPage(1) }, 350)
    return () => clearTimeout(t)
  }, [searchInput])

  return (
    <section className=''>
      <div className='p-2 bg-white shadow-md flex items-center justify-between gap-4'>
        <h2 className='font-semibold'>Product</h2>
        <div className='h-full min-w-24 max-w-56 w-full ml-auto bg-[#f7f8ec] px-4 flex items-center gap-3 py-2 rounded border border-[#E5E8CE] focus-within:border-[#789575]'>
          <IoSearchOutline size={25} />
          <input
            type='text'
            placeholder='Search product here ...'
            className='h-full w-full outline-none bg-transparent'
            value={searchInput}
            onChange={handleOnChange}
          />
        </div>
        <button
          onClick={() => setShowImport(true)}
          className='flex items-center gap-2 px-3 py-2 bg-[#4f6b4e] hover:bg-[#2f4230] text-white rounded-lg text-sm font-semibold transition whitespace-nowrap'
        >
          <FaFileImport size={14} /> Import CSV
        </button>
      </div>

      {loading && <Loading />}

      <div className='p-4 bg-[#f7f8ec]'>
        <div className='min-h-[55vh]'>
          {!loading && loadError ? (
            <AdminErrorState message={loadError} onRetry={fetchProductData} />
          ) : !loading && productData.length === 0 ? (
            <AdminEmptyState title='No products found' hint={search ? 'Try a different search.' : 'Upload your first product to get started.'} />
          ) : (
            <div className='grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4'>
              {productData.map((p) => (
                <ProductCardAdmin key={p._id} data={p} fetchProductData={fetchProductData} />
              ))}
            </div>
          )}
        </div>

        <div className='flex justify-between my-4'>
          <button onClick={handlePrevious} disabled={page <= 1 || loading} className="border border-[#789575] text-[#4f6b4e] px-4 py-1.5 rounded-lg disabled:opacity-40 hover:bg-[#E5E8CE]">Previous</button>
          <span className='flex-1 text-center text-sm text-stone-500 py-1.5'>Page {page} of {totalPageCount}</span>
          <button onClick={handleNext} disabled={page >= totalPageCount || loading} className="border border-[#789575] text-[#4f6b4e] px-4 py-1.5 rounded-lg disabled:opacity-40 hover:bg-[#E5E8CE]">Next</button>
        </div>
      </div>

      {showImport && (
        <BulkImportModal
          onClose={() => setShowImport(false)}
          onSuccess={() => { setPage(1); fetchProductData() }}
        />
      )}
    </section>
  )
}

export default ProductAdmin
