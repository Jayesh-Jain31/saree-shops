import React, { useCallback, useEffect, useState } from 'react'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers'
import { AdminEmptyState, AdminErrorState } from '../components/AdminConfirmModal'
import { FaHistory, FaSearch, FaChevronLeft, FaChevronRight } from 'react-icons/fa'

const PAGE_SIZE = 30

const listFrom = (data) => {
  if (Array.isArray(data)) return { rows: data, totalPages: 1, totalCount: data.length }
  const rows = data?.logs || data?.auditLogs || data?.data || []
  return {
    rows: Array.isArray(rows) ? rows : [],
    totalPages: data?.totalPages || data?.pagination?.totalPages || 1,
    totalCount: data?.totalCount ?? data?.total ?? data?.pagination?.total ?? rows.length,
  }
}

const fmt = (d) => d
  ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : ''

const describe = (log) => {
  const parts = [
    log.action,
    log.entityType || log.entity,
    log.entityId ? `#${String(log.entityId).slice(-8)}` : '',
  ].filter(Boolean)
  return parts.join(' · ') || 'Admin action'
}

const AdminAuditLogs = () => {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await Axios({
        ...SummaryApi.getAdminAuditLogs,
        params: { search: search || undefined, page, limit: PAGE_SIZE },
      })
      const data = ensureSuccess(res, 'Could not load the audit log')
      const { rows, totalPages: tp, totalCount: tc } = listFrom(data.data)
      setLogs(rows)
      setTotalPages(Math.max(1, tp))
      setTotalCount(tc)
    } catch (e) {
      setError(apiErrorMessage(e, 'Could not load the audit log'))
      setLogs([])
    } finally {
      setLoading(false)
    }
  }, [page, search])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  const handleSearch = (e) => {
    e.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  return (
    <div className='min-h-screen bg-[#f7f8ec] p-4'>
      <div className='max-w-4xl mx-auto space-y-4'>
        <div className='flex items-center gap-3'>
          <div className='w-10 h-10 bg-[#E5E8CE] rounded-xl flex items-center justify-center'>
            <FaHistory className='text-[#4f6b4e]' size={16} />
          </div>
          <div>
            <h1 className='font-bold text-xl text-[#2f4230]'>Audit Log</h1>
            <p className='text-xs text-stone-500'>{totalCount} recorded admin action{totalCount === 1 ? '' : 's'}</p>
          </div>
        </div>

        <form onSubmit={handleSearch} className='relative'>
          <FaSearch className='absolute left-3 top-1/2 -translate-y-1/2 text-stone-400' size={12} />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder='Search action, admin, order or customer…'
            className='w-full pl-8 pr-3 py-2.5 border border-[#E5E8CE] rounded-xl text-sm focus:outline-none focus:border-[#789575] bg-white'
          />
        </form>

        {loading ? (
          <div className='flex justify-center py-16'>
            <div className='w-9 h-9 border-4 border-[#E5E8CE] border-t-[#789575] rounded-full animate-spin' />
          </div>
        ) : error ? (
          <AdminErrorState message={error} onRetry={fetchLogs} />
        ) : logs.length === 0 ? (
          <AdminEmptyState title='No audit entries found' hint='Admin actions will appear here as they are recorded.' />
        ) : (
          <div className='bg-white border border-[#E5E8CE] rounded-2xl divide-y divide-[#f7f8ec] overflow-hidden'>
            {logs.map((log, i) => (
              <div key={log._id || i} className='p-4'>
                <div className='flex items-start justify-between gap-3'>
                  <p className='text-sm font-semibold text-gray-800'>{describe(log)}</p>
                  <p className='text-[11px] text-stone-400 flex-shrink-0'>{fmt(log.createdAt)}</p>
                </div>
                {(log.message || log.description || log.details) && (
                  <p className='text-xs text-stone-500 mt-1 leading-relaxed'>
                    {typeof (log.message || log.description || log.details) === 'string'
                      ? (log.message || log.description || log.details)
                      : JSON.stringify(log.details)}
                  </p>
                )}
                <p className='text-[11px] text-[#789575] mt-1'>
                  {log.admin?.name || log.adminName || log.performedBy?.name || log.user?.name || 'Admin'}
                  {(log.admin?.email || log.performedBy?.email) ? ` · ${log.admin?.email || log.performedBy?.email}` : ''}
                  {log.reason ? ` · Reason: ${log.reason}` : ''}
                </p>
              </div>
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

export default AdminAuditLogs
