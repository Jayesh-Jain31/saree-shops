import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import AxiosToastError from '../utils/AxiosToastError'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import CardLoading from './CardLoading'
import CardProduct from './CardProduct'
import { FaAngleLeft, FaAngleRight } from "react-icons/fa6"
import { useSelector } from 'react-redux'
import { valideURLConvert } from '../utils/valideURLConvert'

const dedupeProducts = (products = []) => {
    const seen = new Set()
    return products.filter(product => {
        const id = String(product?._id || '')
        if (!id || seen.has(id)) return false
        seen.add(id)
        return true
    })
}

// Homepage passes `products` from the single /api/product/homepage response,
// so rendering every category section causes no per-category requests.
// The fetch path remains for any older standalone use.
const CategoryWiseProductDisplay = ({
    id,
    name,
    products: providedProducts,
    eyebrow = 'Akshara edit',
    viewAllUrl,
    viewAllLabel = 'View all',
    layout = 'rail',
}) => {
    const [fetchedData, setFetchedData] = useState([])
    const [loading, setLoading] = useState(false)
    const containerRef = useRef()
    const subCategoryData = useSelector(state => state.product.allSubCategory)
    const loadingCardNumber = new Array(6).fill(null)
    const hasProvidedProducts = Array.isArray(providedProducts)
    const data = useMemo(
        () => dedupeProducts(hasProvidedProducts ? providedProducts : fetchedData),
        [hasProvidedProducts, providedProducts, fetchedData]
    )

    useEffect(() => {
        if (hasProvidedProducts || !id) return
        let cancelled = false
        const fetchCategoryWiseProduct = async () => {
            try {
                setLoading(true)
                const response = await Axios({
                    ...SummaryApi.getProductByCategory,
                    data: { id, limit: 10 },
                })
                if (!cancelled && response.data.success) {
                    setFetchedData(response.data.data || [])
                }
            } catch (error) {
                if (!cancelled) AxiosToastError(error)
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        fetchCategoryWiseProduct()
        return () => { cancelled = true }
    }, [hasProvidedProducts, id])

    const scrollBy = (amount) => {
        containerRef.current?.scrollBy({ left: amount, behavior: 'smooth' })
    }

    const redirectURL = useMemo(() => {
        if (viewAllUrl) return viewAllUrl
        if (id) return `/categories?category=${encodeURIComponent(id)}`
        const subcategory = subCategoryData.find(sub =>
            sub.category?.some(c => String(c?._id || c) === String(id))
        )
        if (!subcategory) return `/search?q=${encodeURIComponent(name || '')}`
        return `/${valideURLConvert(name)}-${id}/${valideURLConvert(subcategory.name)}-${subcategory._id}`
    }, [viewAllUrl, id, name, subCategoryData])

    if (!loading && data.length === 0) return null

    return (
        <section aria-label={name}>
            <div className='container mx-auto px-4 pt-9 pb-3.5 flex items-end justify-between gap-4'>
                <div>
                    <p className='text-[10px] font-semibold tracking-[0.24em] uppercase text-[#5f7f5e]'>{eyebrow}</p>
                    <h3 className='font-serif font-semibold text-2xl md:text-3xl text-[#1e2d20] mt-1.5'>{name}</h3>
                </div>
                {redirectURL && (
                    <Link
                        to={redirectURL}
                        className='shrink-0 text-xs sm:text-sm font-semibold tracking-wide text-[#2f4230] hover:text-[#5f7f5e] border-b-2 border-[#789575]/60 pb-0.5'
                    >
                        {viewAllLabel}
                    </Link>
                )}
            </div>
            {layout === 'grid' ? (
                <div className='container mx-auto grid grid-cols-2 gap-3.5 px-4 pb-5 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4'>
                    {loading && loadingCardNumber.map((_, index) => (
                        <CardLoading key={"CategorywiseProductGrid" + index} />
                    ))}
                    {data.map((p) => (
                        <CardProduct
                            grid
                            data={p}
                            key={p._id + "CategorywiseProductGrid"}
                        />
                    ))}
                </div>
            ) : (
            <div className='relative flex items-center'>
                <div
                    className='flex gap-4 md:gap-6 container mx-auto px-4 pb-5 overflow-x-scroll scrollbar-none scroll-smooth'
                    ref={containerRef}
                >
                    {loading && loadingCardNumber.map((_, index) => (
                        <CardLoading key={"CategorywiseProductDisplay123" + index} />
                    ))}
                    {data.map((p) => (
                        <CardProduct
                            data={p}
                            key={p._id + "CategorywiseProductDisplay"}
                        />
                    ))}
                </div>
                {data.length > 3 && (
                    <div className='w-full left-0 right-0 container mx-auto px-2 absolute hidden lg:flex justify-between pointer-events-none'>
                        <button
                            type='button'
                            onClick={() => scrollBy(-320)}
                            aria-label={`Scroll ${name} left`}
                            className='pointer-events-auto z-10 relative bg-white/95 hover:bg-[#f7f8ec] shadow-xl border border-[#789575]/25 text-[#2f4230] text-lg p-2.5 rounded-full'
                        >
                            <FaAngleLeft />
                        </button>
                        <button
                            type='button'
                            onClick={() => scrollBy(320)}
                            aria-label={`Scroll ${name} right`}
                            className='pointer-events-auto z-10 relative bg-white/95 hover:bg-[#f7f8ec] shadow-xl border border-[#789575]/25 text-[#2f4230] text-lg p-2.5 rounded-full'
                        >
                            <FaAngleRight />
                        </button>
                    </div>
                )}
            </div>
            )}
        </section>
    )
}

export default CategoryWiseProductDisplay
