import React, { useEffect, useRef, useState } from 'react'
import { IoClose } from 'react-icons/io5'

// Shared confirmation dialog for money / destructive admin actions.
// - Busy state disables every button (no double-submit).
// - Optional reason field; when required, Confirm stays disabled until
//   a non-empty reason is typed. onConfirm receives the trimmed reason.
const AdminConfirmModal = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  requireReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Write the reason…',
  initialReason = '',
  onCancel,
  onConfirm,
}) => {
  const [reason, setReason] = useState(initialReason)
  const confirmRef = useRef(null)

  useEffect(() => {
    if (open) {
      setReason(initialReason || '')
      const t = setTimeout(() => confirmRef.current?.focus(), 50)
      return () => clearTimeout(t)
    }
  }, [open, initialReason])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])

  if (!open) return null

  const reasonMissing = requireReason && !reason.trim()

  return (
    <div
      className='fixed inset-0 z-[70] bg-[#2f4230]/60 p-4 flex items-end sm:items-center justify-center'
      onClick={() => { if (!busy) onCancel?.() }}
      role='dialog'
      aria-modal='true'
      aria-label={title}
    >
      <div
        className='bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden'
        onClick={(e) => e.stopPropagation()}
      >
        <div className='flex items-start justify-between gap-3 px-5 pt-5'>
          <h2 className='font-bold text-gray-800 text-base'>{title}</h2>
          <button
            type='button'
            onClick={onCancel}
            disabled={busy}
            aria-label='Close'
            className='w-8 h-8 -mt-1 rounded-full flex items-center justify-center text-gray-400 hover:bg-[#E5E8CE] hover:text-[#2f4230] disabled:opacity-40 transition'
          >
            <IoClose size={18} />
          </button>
        </div>

        <div className='px-5 pb-5 pt-2 space-y-4'>
          {message && <p className='text-sm text-gray-600 leading-relaxed'>{message}</p>}

          {requireReason && (
            <div>
              <label className='block text-xs font-semibold text-gray-600 mb-1'>
                {reasonLabel} <span className='text-red-500'>*</span>
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={reasonPlaceholder}
                rows={3}
                maxLength={500}
                disabled={busy}
                className='w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#789575] focus:ring-2 focus:ring-[#E5E8CE] resize-none disabled:opacity-60'
              />
            </div>
          )}

          <div className='flex gap-3 pt-1'>
            <button
              type='button'
              onClick={onCancel}
              disabled={busy}
              className='flex-1 border border-gray-200 text-gray-700 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#f7f8ec] disabled:opacity-50 transition'
            >
              {cancelLabel}
            </button>
            <button
              ref={confirmRef}
              type='button'
              onClick={() => onConfirm?.(reason.trim())}
              disabled={busy || reasonMissing}
              className={`flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center gap-2 ${
                danger ? 'bg-red-600 hover:bg-red-700' : 'bg-[#4f6b4e] hover:bg-[#2f4230]'
              }`}
            >
              {busy && <span className='w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin' />}
              {busy ? 'Working…' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// Inline error box with a Retry button — used so a failed load never
// looks like an empty list.
export const AdminErrorState = ({ message = 'Could not load this. Please try again.', onRetry }) => (
  <div className='bg-red-50 border border-red-200 rounded-2xl p-5 text-center space-y-3'>
    <p className='text-sm font-semibold text-red-700'>{message}</p>
    {onRetry && (
      <button
        type='button'
        onClick={onRetry}
        className='px-4 py-2 bg-[#4f6b4e] hover:bg-[#2f4230] text-white rounded-xl text-sm font-semibold transition'
      >
        Try again
      </button>
    )}
  </div>
)

export const AdminEmptyState = ({ title = 'Nothing here yet', hint }) => (
  <div className='bg-white border border-[#E5E8CE] rounded-2xl p-8 text-center'>
    <p className='text-sm font-semibold text-gray-600'>{title}</p>
    {hint && <p className='text-xs text-gray-400 mt-1'>{hint}</p>}
  </div>
)

export default AdminConfirmModal
