import React, { useEffect, useState, useRef, useCallback } from 'react'
import { FaBell } from 'react-icons/fa'
import { MdClose } from 'react-icons/md'
import { useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { apiErrorMessage, ensureSuccess, safeNotificationTarget } from '../utils/adminHelpers'

const TYPE_STYLES = {
  success: 'bg-green-50 border-green-200 text-green-800',
  error:   'bg-red-50 border-red-200 text-red-800',
  info:    'bg-blue-50 border-blue-200 text-blue-800',
  warning: 'bg-amber-50 border-amber-200 text-amber-800',
}

const TYPE_DOT = {
  success: 'bg-green-500',
  error:   'bg-red-500',
  info:    'bg-blue-500',
  warning: 'bg-amber-500',
}

const formatTime = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const diff = (Date.now() - d) / 1000
  if (diff < 60)    return 'Just now'
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

const NotificationBell = () => {
  const user = useSelector(state => state.user)
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const ref = useRef(null)
  const navigate = useNavigate()
  const pollRef = useRef(null)

  const fetchNotifications = useCallback(async () => {
    if (!user?._id) return
    try {
      const res = await Axios({
        ...SummaryApi.getMyNotifications,
        params: { _t: Date.now() },
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
      })
      const data = ensureSuccess(res, 'Could not load notifications')
      const list = data.data?.notifications || []
      setNotifications(list)
      // Trust the list itself when the count disagrees with it.
      const counted = list.filter(n => !n.read).length
      setUnread(typeof data.data?.unreadCount === 'number' ? Math.max(data.data.unreadCount, counted) : counted)
      setLoadError('')
    } catch (e) {
      setLoadError(apiErrorMessage(e, 'Could not load notifications'))
    }
  }, [user?._id])

  useEffect(() => {
    if (!user?._id) return
    fetchNotifications()
    pollRef.current = setInterval(fetchNotifications, 30000)
    return () => clearInterval(pollRef.current)
  }, [user?._id, fetchNotifications])

  useEffect(() => {
    const handleFocus = () => { if (user?._id) fetchNotifications() }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [user?._id, fetchNotifications])

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleOpen = async () => {
    const opening = !open
    setOpen(opening)
    if (opening) {
      fetchNotifications()
      if (unread > 0) {
        try {
          const res = await Axios({ ...SummaryApi.markAllNotificationsRead })
          ensureSuccess(res, 'Could not mark notifications as read')
          setNotifications(prev => prev.map(n => ({ ...n, read: true })))
          setUnread(0)
        } catch (e) {
          setLoadError(apiErrorMessage(e, 'Could not mark notifications as read'))
        }
      }
    }
  }

  const handleClick = async (n) => {
    if (!n.read) {
      try {
        const res = await Axios({ url: `${SummaryApi.markNotificationRead.url}/${n._id}`, method: 'put' })
        ensureSuccess(res, 'Could not mark as read')
        setNotifications(prev => prev.map(x => x._id === n._id ? { ...x, read: true } : x))
        setUnread(prev => Math.max(0, prev - 1))
      } catch { /* still allow navigation */ }
    }
    setOpen(false)
    const target = safeNotificationTarget(n.link)
    if (target?.internal) navigate(target.internal)
    else if (target?.external) window.open(target.external, '_blank', 'noopener,noreferrer')
  }

  const handleDelete = async (e, notification) => {
    e.stopPropagation()
    try {
      const res = await Axios({ url: `${SummaryApi.deleteNotification.url}/${notification._id}`, method: 'delete' })
      ensureSuccess(res, 'Could not delete this notification')
      setNotifications(prev => prev.filter(n => n._id !== notification._id))
      // Only an unread notification affects the unread count.
      if (!notification.read) setUnread(prev => Math.max(0, prev - 1))
    } catch (err) {
      setLoadError(apiErrorMessage(err, 'Could not delete this notification'))
    }
  }

  const handleClearAll = async () => {
    setLoading(true)
    try {
      const res = await Axios({ ...SummaryApi.clearAllNotifications })
      ensureSuccess(res, 'Could not clear notifications')
      setNotifications([])
      setUnread(0)
      setLoadError('')
    } catch (e) {
      setLoadError(apiErrorMessage(e, 'Could not clear notifications'))
    }
    setLoading(false)
  }

  if (!user?._id) return null

  return (
    <div className='relative' ref={ref}>
      <button
        onClick={handleOpen}
        className='relative flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border border-[#789575]/25 bg-white/80 shadow-[0_4px_14px_rgba(47,66,48,0.08)] transition active:scale-95'
        aria-label='Notifications'
      >
        <FaBell size={16} className='text-[#2f4230]' />
        {unread > 0 && (
          <span className='absolute -top-0.5 -right-0.5 w-4 h-4 bg-[#789575] text-white text-[9px] font-bold rounded-full flex items-center justify-center animate-pulse'>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className='absolute right-0 top-11 w-[calc(100vw-24px)] max-w-xs sm:max-w-sm bg-white border rounded-xl shadow-2xl z-50 overflow-hidden'>
          {/* Header */}
          <div className='px-4 py-3 border-b flex items-center justify-between bg-gray-50'>
            <div className='flex items-center gap-2'>
              <FaBell size={13} className='text-gray-500' />
              <h3 className='font-bold text-sm text-gray-800'>Notifications</h3>
            </div>
            {notifications.length > 0 && (
              <button
                onClick={handleClearAll}
                disabled={loading}
                className='text-[11px] text-gray-400 hover:text-red-500 transition-colors'
              >
                {loading ? 'Clearing...' : 'Clear all'}
              </button>
            )}
          </div>

          {/* List */}
          <div className='max-h-80 overflow-y-auto divide-y divide-gray-50'>
            {loadError && (
              <div className='px-4 py-3 bg-red-50 border-b border-red-100 flex items-center justify-between gap-2'>
                <p className='text-xs text-red-600 font-medium'>{loadError}</p>
                <button onClick={fetchNotifications} className='text-xs font-bold text-[#4f6b4e] hover:underline flex-shrink-0'>Retry</button>
              </div>
            )}
            {notifications.length === 0 ? (
              loadError ? null : (
              <div className='p-8 text-center'>
                <FaBell className='text-gray-200 mx-auto mb-2' size={28} />
                <p className='text-sm font-medium text-gray-400'>You're all caught up!</p>
                <p className='text-xs text-gray-300 mt-1'>No notifications yet</p>
              </div>
              )
            ) : (
              notifications.map(n => (
                <div
                  key={n._id}
                  onClick={() => handleClick(n)}
                  className={`px-4 py-3 flex gap-3 items-start cursor-pointer transition-colors hover:bg-gray-50 ${!n.read ? 'bg-blue-50/40' : ''}`}
                >
                  <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${TYPE_DOT[n.type] || TYPE_DOT.info} ${!n.read ? 'opacity-100' : 'opacity-0'}`} />
                  <div className='flex-1 min-w-0'>
                    <p className={`text-xs leading-snug rounded-lg px-2.5 py-1.5 border ${TYPE_STYLES[n.type] || TYPE_STYLES.info}`}>
                      {n.message}
                    </p>
                    <p className='text-[10px] text-gray-400 mt-1 ml-0.5'>{formatTime(n.createdAt)}</p>
                  </div>
                  <button
                    onClick={(e) => handleDelete(e, n)}
                    className='text-gray-300 hover:text-red-400 mt-1 flex-shrink-0 transition-colors'
                  >
                    <MdClose size={14} />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Footer */}
          {notifications.length > 0 && (
            <div className='px-4 py-2 border-t bg-gray-50 text-center'>
              <p className='text-[10px] text-gray-400'>{notifications.length} notification{notifications.length !== 1 ? 's' : ''} · updates every 30s</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default NotificationBell
