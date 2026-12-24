import React, { useEffect, useState } from 'react'
import CardLoading from '../components/CardLoading'
import SummaryApi from '../common/SummaryApi'
import Axios from '../utils/Axios'
import AxiosToastError from '../utils/AxiosToastError'
import CardProduct from '../components/CardProduct'
import InfiniteScroll from 'react-infinite-scroll-component'
import { Link, useLocation } from 'react-router-dom'
import noDataImage from '../assets/nothing here yet.webp'


const SearchPage = () => {
  const [data,setData] = useState([])
  const [loading,setLoading] = useState(true)
  const loadingArrayCard = new Array(10).fill(null)
  const [page,setPage] = useState(1)
  const [totalPage,setTotalPage] = useState(1)
  const params = useLocation()
  const searchText = (() => { const raw = params?.search?.slice(3) || ''; try { return decodeURIComponent(raw.replace(/\+/g, ' ')) } catch { return raw } })()
  const [sortBy, setSortBy] = useState('featured')
  const [inStockOnly, setInStockOnly] = useState(false)

  const fetchData = async() => {
    try {
      setLoading(true)
        const response = await Axios({
            ...SummaryApi.searchProduct,
            data : {
              search : searchText ,
              page : page,
            }
        })

        const { data : responseData } = response

        if(responseData.success){
            if(responseData.page == 1){
              setData(responseData.data)
            }else{
              setData((preve)=>{
                return[
                  ...preve,
                  ...responseData.data
                ]
              })
            }
            setTotalPage(responseData.totalPage)
            }
    } catch (error) {
        AxiosToastError(error)
    }finally{
      setLoading(false)
    }
  }

  useEffect(()=>{ setPage(1); setData([]) },[searchText])

  useEffect(()=>{
    fetchData()
  },[page,searchText])


  const handleFetchMore = ()=>{
    if(totalPage > page){
      setPage(preve => preve + 1)
    }
  }

  const visibleData = [...data]
    .filter(item => !inStockOnly || item.stock > 0)
    .sort((a,b) => {
      const price = item => item.price - (item.price * (item.discount || 0) / 100)
      if (sortBy === 'price-low') return price(a) - price(b)
      if (sortBy === 'price-high') return price(b) - price(a)
      if (sortBy === 'rating') return (b.avgRating || 0) - (a.avgRating || 0)
      return 0
    })

  return (
    <section className='ak-page'>
      <div className='container mx-auto px-4 py-8 sm:py-12'>

        <p className='ak-eyebrow'>Akshara Collection</p>
        <div className='flex flex-col md:flex-row md:items-end md:justify-between gap-4 mt-2'>
          <div>
            <h1 className='font-serif text-4xl sm:text-5xl font-semibold text-stone-950'>{searchText ? `Results for “${searchText}”` : 'Search sarees'}</h1>
            <p className='text-sm text-stone-500 mt-2'>{visibleData.length} saree{visibleData.length === 1 ? '' : 's'} found · Actual prices shown</p>
          </div>
          <div className='flex flex-wrap items-center gap-3'>
            <label className='inline-flex items-center gap-2 rounded-full bg-white border border-amber-200 px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm cursor-pointer'>
              <input type='checkbox' checked={inStockOnly} onChange={e => setInStockOnly(e.target.checked)} className='accent-rose-800' /> In stock only
            </label>
            <select value={sortBy} onChange={e => setSortBy(e.target.value)} className='rounded-full bg-white border border-amber-200 px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm outline-none focus:border-rose-700'>
              <option value='featured'>Featured</option>
              <option value='price-low'>Price: Low to High</option>
              <option value='price-high'>Price: High to Low</option>
              <option value='rating'>Top Rated</option>
            </select>
          </div>
        </div>

        <InfiniteScroll
              dataLength={visibleData.length}
              hasMore={true}
              next={handleFetchMore}
        >
        <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 py-7 gap-3 sm:gap-5'>
              {
                visibleData.map((p,index)=>{
                  return(
                    <CardProduct data={p} key={p?._id+"searchProduct"+index}/>
                  )
                })
              }

            {/***loading data */}
            {
              loading && (
                loadingArrayCard.map((_,index)=>{
                  return(
                    <CardLoading key={"loadingsearchpage"+index}/>
                  )
                })
              )
            }
        </div>
        </InfiniteScroll>

              {
                //no data
                !visibleData[0] && !loading && (
                  <div className='ak-card flex flex-col justify-center items-center w-full max-w-2xl mx-auto px-6 py-12 text-center'>
                    <img src={noDataImage} alt='' className='w-full max-w-[220px] block opacity-80' />
                    <h2 className='font-serif text-3xl font-semibold text-stone-950 mt-4'>No sarees found</h2>
                    <p className='text-sm text-stone-500 leading-relaxed mt-2 max-w-md'>Try silk, cotton, Banarasi, Bandhani or festive. You can also explore all categories.</p>
                    <div className='flex flex-wrap justify-center gap-3 mt-6'>
                      <Link to='/categories' className='ak-btn-primary px-6 py-3 text-sm'>Explore Categories</Link>
                      <Link to='/' className='rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800'>Go Home</Link>
                    </div>
                  </div>
                )
              }
      </div>
    </section>
  )
}

export default SearchPage
