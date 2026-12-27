import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { apiErrorMessage, downloadCsv, ensureSuccess } from '../utils/adminHelpers'
import { AdminEmptyState, AdminErrorState } from '../components/AdminConfirmModal'
import toast from 'react-hot-toast'
import { FaUsers, FaSearch, FaChevronLeft, FaChevronRight, FaDownload } from 'react-icons/fa'

const PAGE_SIZE = 20

// Customer segments (SmartBiz-style), derived from order data on the row.
const segmentOf = (c) => {
  const orders = Number(c.totalOrders ?? c.orderCount ?? 0)
  const spent = Number(c.totalSpent ?? 0)
  if (spent >= 5000 || orders >= 3) return 'vip'
  if (orders >= 2) return 'repeat'
  if (orders === 1) return 'new'
  return 'no-order'
}
const SEGMENTS = [
  ['all', 'All customers'],
  ['new', 'New (1 order)'],
  ['repeat', 'Repeat (2+ orders)'],
  ['vip', 'VIP (₹5,000+ / 3+ orders)'],
  ['no-order', 'No order yet'],
]
const SEGMENT_LABEL = { vip: 'VIP', repeat: 'Repeat', new: 'New', 'no-order': 'No order' }

const listFrom = (data) => {
  if (Array.isArray(data)) return { rows: data, totalPages: 1, totalCount: data.length }
  const rows = data?.customers || data?.users || data?.data || []
  return {
    rows: Array.isArray(rows) ? rows : [],
    totalPages: data?.totalPages || data?.pagination?.totalPages || 1,
    totalCount: data?.totalCount ?? data?.total ?? data?.pagination?.total ?? rows.length,
  }
}

const AdminCustomers = () => {
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [role, setRole] = useState('all')
  const [segment, setSegment] = useState('all')
  const [exporting, setExporting] = useState(false)

  const fetchCustomers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await Axios({
        ...SummaryApi.getAdminCustomers,
        params: {
          search: search || undefined,
          page,
          limit: PAGE_SIZE,
          status: status === 'all' ? undefined : status,
          role: role === 'all' ? undefined : role,
        },
      })
      const data = ensureSuccess(res, 'Could not load customers')
      const { rows, totalPages: tp, totalCount: tc } = listFrom(data.data)
      setCustomers(rows)
      setTotalPages(Math.max(1, tp))
      setTotalCount(tc)
    } catch (e) {
      setError(apiErrorMessage(e, 'Could not load customers'))
      setCustomers([])
    } finally {
      setLoading(false)
    }
  }, [page, search, status, role])

  useEffect(() => { fetchCustomers() }, [fetchCustomers])

  const handleSearch = (e) => {
    e.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      await downloadCsv(SummaryApi.exportCustomersCsv, 'akshara-customers.csv', {
        search: search || undefined,
        status: status === 'all' ? undefined : status,
        role: role === 'all' ? undefined : role,
      })
      toast.success('Customers CSV downloaded')
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Export failed'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className='min-h-screen bg-[#f7f8ec] p-4'>
      <div className='max-w-4xl mx-auto space-y-4'>
        <div className='flex items-center justify-between gap-3 flex-wrap'>
          <div className='flex items-center gap-3'>
            <div className='w-10 h-10 bg-[#E5E8CE] rounded-xl flex items-center justify-center'>
              <FaUsers className='text-[#4f6b4e]' size={17} />
            </div>
            <div>
              <h1 className='font-bold text-xl text-[#2f4230]'>Customers</h1>
              <p className='text-xs text-stone-500'>{totalCount} customer{totalCount === 1 ? '' : 's'}</p>
            </div>
          </div>
          <button
            onClick={handleExport}
            disabled={exporting}
            className='flex items-center gap-2 px-4 py-2 bg-[#4f6b4e] hover:bg-[#2f4230] disabled:opacity-50 text-white rounded-xl text-sm font-semibold transition'
          >
            <FaDownload size={12} /> {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>

        <div className='bg-white border border-[#E5E8CE] rounded-2xl p-3 flex flex-col sm:flex-row gap-2'>
          <form onSubmit={handleSearch} className='relative flex-1'>
            <FaSearch className='absolute left-3 top-1/2 -translate-y-1/2 text-stone-400' size={12} />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder='Search name, email or mobile…'
              className='w-full pl-8 pr-3 py-2.5 border border-[#E5E8CE] rounded-xl text-sm focus:outline-none focus:border-[#789575] bg-[#f7f8ec]'
            />
          </form>
          <select
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1) }}
            className='px-3 py-2.5 border border-[#E5E8CE] rounded-xl text-sm bg-[#f7f8ec] focus:outline-none focus:border-[#789575]'
            aria-label='Filter by status'
          >
            <option value='all'>All status</option>
            <option value='Active'>Active</option>
            <option value='Inactive'>Inactive</option>
            <option value='Suspended'>Suspended</option>
          </select>
          <select
            value={role}
            onChange={(e) => { setRole(e.target.value); setPage(1) }}
            className='px-3 py-2.5 border border-[#E5E8CE] rounded-xl text-sm bg-[#f7f8ec] focus:outline-none focus:border-[#789575]'
            aria-label='Filter by role'
          >
            <option value='all'>All roles</option>
            <option value='USER'>Customers</option>
            <option value='ADMIN'>Admins</option>
          </select>
        </div>

        {/* Customer segments */}
        <div className='flex gap-2 overflow-x-auto pb-1 scrollbar-none' role='group' aria-label='Customer segments'>
          {SEGMENTS.map(([value, label]) => {
            const count = value === 'all' ? customers.length : customers.filter(c => segmentOf(c) === value).length
            return (
              <button
                key={value}
                type='button'
                onClick={() => setSegment(value)}
                aria-pressed={segment === value}
                className={`min-h-11 flex-shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition ${segment === value ? 'bg-[#4f6b4e] text-white border-[#4f6b4e]' : 'bg-white text-[#2f4230] border-[#E5E8CE] hover:border-[#789575]'}`}
              >
                {label} · {count}
              </button>
            )
          })}
        </div>
        {segment !== 'all' && (
          <p className='text-[11px] text-stone-500'>Segment filter applies to customers shown on this page.</p>
        )}

        {loading ? (
          <div className='flex justify-center py-16'>
            <div className='w-9 h-9 border-4 border-[#E5E8CE] border-t-[#789575] rounded-full animate-spin' />
          </div>
        ) : error ? (
          <AdminErrorState message={error} onRetry={fetchCustomers} />
        ) : customers.filter(c => segment === 'all' || segmentOf(c) === segment).length === 0 ? (
          <AdminEmptyState title='No customers found' hint='Try a different search or filter.' />
        ) : (
          <div className='space-y-2'>
            {customers.filter(c => segment === 'all' || segmentOf(c) === segment).map((c) => (
              <Link
                key={c._id}
                to={`/dashboard/customer/${c._id}`}
                className='block bg-white border border-[#E5E8CE] rounded-2xl p-4 hover:border-[#789575] hover:shadow-sm transition'
              >
                <div className='flex items-center gap-3'>
                  <div className='w-11 h-11 rounded-full bg-[#E5E8CE] text-[#4f6b4e] flex items-center justify-center font-bold flex-shrink-0'>
                    {(c.name || 'C')[0].toUpperCase()}
                  </div>
                  <div className='flex-1 min-w-0'>
                    <p className='font-semibold text-sm text-gray-800 truncate'>
                      {c.name || 'Unnamed customer'}
                      {c.role === 'ADMIN' && (
                        <span className='ml-2 text-[10px] font-bold bg-[#E5E8CE] text-[#4f6b4e] px-1.5 py-0.5 rounded-full'>ADMIN</span>
                      )}
                      {c.status && c.status !== 'Active' && (
                        <span className='ml-2 text-[10px] font-bold bg-red-50 text-red-600 px-1.5 py-0.5 rounded-full'>{c.status}</span>
                      )}
                      <span className='ml-2 text-[10px] font-bold bg-[#E5E8CE] text-[#4f6b4e] px-1.5 py-0.5 rounded-full'>{SEGMENT_LABEL[segmentOf(c)]}</span>
                      {c.codRestricted && (
                        <span className='ml-2 text-[10px] font-bold bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded-full'>COD blocked</span>
                      )}
                    </p>
                    <p className='text-xs text-stone-500 truncate'>{[c.email, c.mobile].filter(Boolean).join(' · ') || 'No contact details'}</p>
                  </div>
                  <div className='text-right flex-shrink-0'>
                    {(c.totalOrders !== undefined || c.orderCount !== undefined) && (
                      <p className='text-xs text-stone-500'>{c.totalOrders ?? c.orderCount} orders</p>
                    )}
                    {(c.totalSpent !== undefined) && (
                      <p className='text-sm font-bold text-[#2f4230]'>{DisplayPriceInRupees(c.totalSpent)}</p>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {totalPages > 1 && !error && (
          <div className='flex items-center justify-between'>
            <p className='text-xs text-stone-500'>Page {page} of {totalPages}</p>
            <div className='flex gap-1'>
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1 || loading}
                className='w-9 h-9 rounded-xl border border-[#E5E8CE] bg-white flex items-center justify-center disabled:opacity-30'
                aria-label='Previous page'
              >
                <FaChevronLeft size={11} />
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages || loading}
                className='w-9 h-9 rounded-xl border border-[#E5E8CE] bg-white flex items-center justify-center disabled:opacity-30'
                aria-label='Next page'
              >
                <FaChevronRight size={11} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default AdminCustomers
