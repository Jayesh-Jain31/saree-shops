import React, { useMemo } from 'react'

// Shared, data-driven filters for saree listing pages (search + category).
// Options are derived only from values that already exist on the loaded
// products (more_details, variant names, category names) — nothing is
// invented, and a filter group simply does not appear when the catalogue
// has no data for it.

export const EMPTY_FILTERS = { colour: 'all', fabric: 'all', occasion: 'all', priceBand: 'all' }

export const PRICE_BANDS = [
  { value: 'all', label: 'All prices' },
  { value: 'under-999', label: 'Under ₹999' },
  { value: '999-1999', label: '₹999–₹1,999' },
  { value: 'above-1999', label: 'Above ₹1,999' },
]

const clean = (value) => String(value || '').trim()
const keyOf = (value) => clean(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const detailValue = (item, pattern) => {
  const details = item?.more_details && typeof item.more_details === 'object' ? item.more_details : {}
  const entry = Object.entries(details).find(([k, v]) => pattern.test(k) && clean(v).length > 1)
  return entry ? clean(entry[1]) : ''
}

const categoryNames = (item) => [
  ...(item?.category || []),
  ...(item?.subCategory || []),
].map(c => (typeof c === 'object' ? clean(c?.name) : '')).filter(Boolean)

// Known fabric / occasion words, matched against the product's own
// category and detail text only (e.g. a "Silk Saree" category gives the
// Silk fabric option). No match in the data = no option shown.
const FABRIC_WORDS = ['Banarasi', 'Bandhani', 'Chanderi', 'Chiffon', 'Cotton', 'Georgette', 'Net', 'Organza', 'Satin', 'Silk', 'Tissue', 'Velvet']
const OCCASION_WORDS = ['Bridal', 'Daily Wear', 'Designer', 'Festive', 'Party Wear', 'Wedding']

const wordMatch = (item, words) => {
  const text = keyOf([
    ...categoryNames(item),
    detailValue(item, /fabric|material/i),
    detailValue(item, /occasion|wear|use/i),
    item?.unit,
  ].join(' '))
  return words.filter(word => text.includes(keyOf(word)))
}

export const productColours = (item) => {
  const values = [
    detailValue(item, /colou?r/i),
    ...(item?.variants || []).map(v => clean(v?.name)),
  ].filter(Boolean)
  return [...new Map(values.map(v => [keyOf(v), v])).values()]
}

export const productFabrics = (item) => {
  const explicit = detailValue(item, /fabric|material/i)
  const words = wordMatch(item, FABRIC_WORDS)
  const values = words.length ? words : (explicit ? [explicit] : [])
  return [...new Map(values.map(v => [keyOf(v), v])).values()]
}

export const productOccasions = (item) => {
  const explicit = detailValue(item, /occasion/i)
  const words = wordMatch(item, OCCASION_WORDS)
  const values = words.length ? words : (explicit ? [explicit] : [])
  return [...new Map(values.map(v => [keyOf(v), v])).values()]
}

export const sellingPrice = (item) => {
  const price = Number(item?.price) || 0
  return price - (price * (Number(item?.discount) || 0) / 100)
}

const collectOptions = (data, getter) => {
  const map = new Map()
  ;(data || []).forEach(item => getter(item).forEach(value => {
    const key = keyOf(value)
    if (key && !map.has(key)) map.set(key, value)
  }))
  return [...map.values()].sort((a, b) => a.localeCompare(b))
}

export const getFilterOptions = (data) => ({
  colour: collectOptions(data, productColours),
  fabric: collectOptions(data, productFabrics),
  occasion: collectOptions(data, productOccasions),
})

const matchesValue = (values, selected) =>
  selected === 'all' || values.some(v => keyOf(v) === keyOf(selected))

export const matchesProductFilters = (item, filters) => {
  if (!matchesValue(productColours(item), filters.colour)) return false
  if (!matchesValue(productFabrics(item), filters.fabric)) return false
  if (!matchesValue(productOccasions(item), filters.occasion)) return false
  const price = sellingPrice(item)
  if (filters.priceBand === 'under-999') return price < 999
  if (filters.priceBand === '999-1999') return price >= 999 && price <= 1999
  if (filters.priceBand === 'above-1999') return price > 1999
  return true
}

const selectClass = 'min-h-11 max-w-full rounded-full bg-white border border-[#789575]/40 px-3.5 py-2 text-sm font-semibold text-[#2f4230] shadow-sm outline-none focus:border-[#789575] focus:ring-2 focus:ring-[#789575]/30'

const FilterSelect = ({ label, value, options, onChange }) => {
  if (!options.length) return null
  return (
    <label className='flex min-w-0 flex-col gap-1 text-[11px] font-bold uppercase tracking-wide text-[#5f7f5e]'>
      {label}
      <select value={value} onChange={e => onChange(e.target.value)} aria-label={`Filter by ${label.toLowerCase()}`} className={selectClass}>
        <option value='all'>All {label.toLowerCase()}s</option>
        {options.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  )
}

const ProductFilters = ({ data, filters, onChange }) => {
  const options = useMemo(() => getFilterOptions(data), [data])
  const activeCount = Object.values(filters).filter(v => v !== 'all').length
  const set = (name) => (value) => onChange({ ...filters, [name]: value })

  return (
    <div className='w-full rounded-3xl border border-[#789575]/25 bg-[#E5E8CE]/50 px-4 py-3.5'>
      <div className='flex flex-wrap items-end gap-3'>
        <FilterSelect label='Colour' value={filters.colour} options={options.colour} onChange={set('colour')} />
        <FilterSelect label='Fabric' value={filters.fabric} options={options.fabric} onChange={set('fabric')} />
        <FilterSelect label='Occasion' value={filters.occasion} options={options.occasion} onChange={set('occasion')} />
        <label className='flex min-w-0 flex-col gap-1 text-[11px] font-bold uppercase tracking-wide text-[#5f7f5e]'>
          Price
          <select value={filters.priceBand} onChange={e => set('priceBand')(e.target.value)} aria-label='Filter by price' className={selectClass}>
            {PRICE_BANDS.map(band => <option key={band.value} value={band.value}>{band.label}</option>)}
          </select>
        </label>
        {activeCount > 0 && (
          <button
            type='button'
            onClick={() => onChange({ ...EMPTY_FILTERS })}
            className='min-h-11 rounded-full border border-[#789575]/50 bg-white px-4 py-2 text-sm font-bold text-[#2f4230] hover:bg-[#E5E8CE] transition-colors'
          >
            Clear filters ({activeCount})
          </button>
        )}
      </div>
    </div>
  )
}

export default ProductFilters
