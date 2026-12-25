import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import AxiosToastError from '../utils/AxiosToastError'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import CardLoading from './CardLoading'
import CardProduct from './CardProduct'
import { FaAngleLeft, FaAngleRight } from "react-icons/fa6"
import { useSelector } from 'react-redux'
import { valideURLConvert } from '../utils/valideURLConvert'

const CategoryWiseProductDisplay = ({ id, name }) => {
    const [data, setData] = useState([])
    const [loading, setLoading] = useState(false)
    const containerRef = useRef()
    const subCategoryData = useSelector(state => state.product.allSubCategory)
    const loadingCardNumber = new Array(6).fill(null)

    const fetchCategoryWiseProduct = async () => {
        try {
            setLoading(true)
            const response = await Axios({
  ...SummaryApi.getProductByCategory,
  data: { id }
})
            const { data: responseData } = response
            if (responseData.success) {
                setData(responseData.data)
            }
        } catch (error) {
            AxiosToastError(error)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        fetchCategoryWiseProduct()
    }, [])

    const handleScrollRight = () => {
        containerRef.current.scrollLeft += 200
    }

    const handleScrollLeft = () => {
        containerRef.current.scrollLeft -= 200
    }

    const handleRedirectProductListpage = () => {
        const subcategory = subCategoryData.find(sub => {
            return sub.category.some(c => c._id == id)
        })
        if (!subcategory) return `/search?q=${encodeURIComponent(name)}`
        return `/${valideURLConvert(name)}-${id}/${valideURLConvert(subcategory.name)}-${subcategory._id}`
    }

    const redirectURL = handleRedirectProductListpage()

    if (!loading && data.length === 0) return null

    return (
        <div>
            <div className='container mx-auto px-4 pt-8 pb-3 flex items-end justify-between gap-4'>
                <div>
                    <p className='text-[10px] font-semibold tracking-[0.24em] uppercase text-amber-700'>Akshara edit</p>
                    <h3 className='font-serif font-semibold text-2xl md:text-3xl text-stone-900 mt-1'>{name}</h3>
                </div>
                <Link to={redirectURL} className='text-xs sm:text-sm font-semibold tracking-wide text-rose-800 hover:text-rose-600 border-b border-amber-300 pb-0.5'>Explore collection</Link>
            </div>
            <div className='relative flex items-center'>
                <div
                    className='flex gap-4 md:gap-6 container mx-auto px-4 pb-4 overflow-x-scroll scrollbar-none scroll-smooth'
                    ref={containerRef}
                >
                    {loading && loadingCardNumber.map((_, index) => (
                        <CardLoading key={"CategorywiseProductDisplay123" + index} />
                    ))}
                    {data.map((p, index) => (
                        <CardProduct
                            data={p}
                            key={p._id + "CategorywiseProductDisplay" + index}
                        />
                    ))}
                </div>
                <div className='w-full left-0 right-0 container mx-auto px-2 absolute hidden lg:flex justify-between'>
                    <button onClick={handleScrollLeft} className='z-10 relative bg-white/95 hover:bg-[#f7f8ec] shadow-xl border border-amber-100 text-stone-800 text-lg p-2.5 rounded-full'>
                        <FaAngleLeft />
                    </button>
                    <button onClick={handleScrollRight} className='z-10 relative bg-white hover:bg-gray-100 shadow-lg p-2 text-lg rounded-full'>
                        <FaAngleRight />
                    </button>
                </div>
            </div>
        </div>
    )
}

export default CategoryWiseProductDisplay
