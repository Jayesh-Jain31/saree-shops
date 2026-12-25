const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'cite', 'code', 'dd', 'div', 'dl', 'dt',
  'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p', 'pre',
  'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
])
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'svg', 'math', 'template', 'noscript', 'link', 'meta', 'title', 'textarea', 'button', 'input', 'select', 'option', 'video', 'audio', 'source', 'img'])
const ALLOWED_ATTRS = {
  a: new Set(['href', 'title']),
  abbr: new Set(['title']),
  blockquote: new Set(['cite']),
  q: new Set(['cite']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
}

const safeUrl = (value, { mailto = false } = {}) => {
  const url = String(value || '').trim()
  if (!url || /[\u0000-\u001f\u007f]/.test(url)) return ''
  if (url.startsWith('/') && !url.startsWith('//')) return url
  if (url.startsWith('#')) return url
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href
    if (mailto && parsed.protocol === 'mailto:') return parsed.href
    if (parsed.protocol === 'tel:') return parsed.href
  } catch {}
  return ''
}

export const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

export function sanitizeHtml(html) {
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') return escapeHtml(html)
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html')

  const cleanNode = (node) => {
    ;[...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); return }
      if (child.nodeType !== Node.ELEMENT_NODE) return
      const tag = child.tagName.toLowerCase()
      if (DROP_WITH_CONTENT.has(tag)) { child.remove(); return }
      cleanNode(child)
      if (!ALLOWED_TAGS.has(tag)) {
        child.replaceWith(...child.childNodes)
        return
      }
      ;[...child.attributes].forEach((attr) => {
        const name = attr.name.toLowerCase()
        if (!ALLOWED_ATTRS[tag]?.has(name)) { child.removeAttribute(attr.name); return }
        if (name === 'href' || name === 'cite') {
          const cleaned = safeUrl(attr.value, { mailto: name === 'href' })
          if (!cleaned) child.removeAttribute(attr.name)
          else child.setAttribute(name, cleaned)
        }
        if ((name === 'colspan' || name === 'rowspan') && !/^[1-9]\d?$/.test(attr.value)) child.removeAttribute(attr.name)
        if (name === 'scope' && !['row', 'col', 'rowgroup', 'colgroup'].includes(attr.value)) child.removeAttribute(attr.name)
      })
      if (tag === 'a' && child.getAttribute('href')?.startsWith('http')) {
        child.setAttribute('target', '_blank')
        child.setAttribute('rel', 'noopener noreferrer')
      }
    })
  }

  cleanNode(doc.body)
  return doc.body.innerHTML
}
