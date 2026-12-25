import Axios from './Axios'

// Shared helpers for the admin panel: one place that turns API failures
// (including HTTP 200 responses with success:false) into readable errors,
// and one CSV downloader for the backend export endpoints.

export const apiErrorMessage = (error, fallback = 'Something went wrong. Please try again.') => {
  if (!error) return fallback
  if (typeof error === 'string') return error
  return (
    error?.response?.data?.message ||
    error?.data?.message ||
    error?.message ||
    fallback
  )
}

// Throws with the server's message when the API reports success:false,
// so callers can use a single try/catch instead of silently doing nothing.
export const ensureSuccess = (response, fallback = 'Request failed. Please try again.') => {
  const data = response?.data
  if (!data || data.success === false) {
    throw new Error(data?.message || fallback)
  }
  return data
}

// Download a CSV export endpoint as a file. The backend streams text/csv;
// if it instead returns a JSON error (even with HTTP 200), surface that
// message instead of saving a broken "csv".
export const downloadCsv = async (apiEntry, filename, params) => {
  const response = await Axios({
    ...apiEntry,
    params,
    responseType: 'blob',
  })
  const blob = response?.data
  const contentType = String(response?.headers?.['content-type'] || blob?.type || '')
  if (!blob || contentType.includes('application/json')) {
    let message = 'Export failed. Please try again.'
    try {
      const parsed = JSON.parse(await blob.text())
      if (parsed?.message) message = parsed.message
    } catch { /* keep fallback message */ }
    throw new Error(message)
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// Notification links must stay inside the store (path starting with a
// single "/") or be a plain https:// URL. Anything else (javascript:,
// protocol-relative //evil, http:, data:) is rejected.
export const safeNotificationTarget = (link) => {
  if (!link || typeof link !== 'string') return null
  const trimmed = link.trim()
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return { internal: trimmed }
  }
  try {
    const url = new URL(trimmed)
    if (url.protocol === 'https:') return { external: url.href }
  } catch { /* not a URL */ }
  return null
}
