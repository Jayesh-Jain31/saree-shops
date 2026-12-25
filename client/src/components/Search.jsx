import React, { useEffect, useState } from 'react'
import { IoSearch } from "react-icons/io5";
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FaArrowLeft } from "react-icons/fa";
import useMobile from '../hooks/useMobile';


const Search = () => {
    const navigate = useNavigate()
    const location = useLocation()
    const [isSearchPage,setIsSearchPage] = useState(false)
    const [value,setValue] = useState('')
    const [ isMobile ] = useMobile()
    const params = useLocation()
    const searchText = (() => { try { return decodeURIComponent(params.search.slice(3).replace(/\+/g, ' ')) } catch { return params.search.slice(3) } })()

    useEffect(()=>{
        const isSearch = location.pathname === "/search"
        setIsSearchPage(isSearch)
        if (isSearch) setValue(searchText)
    },[location.pathname])

    useEffect(()=>{
        if (!isSearchPage) return
        const timer = setTimeout(()=>{
            const url = value ? `/search?q=${encodeURIComponent(value)}` : '/search'
            if (location.pathname + location.search !== url) navigate(url, { replace: true })
        }, 350)
        return () => clearTimeout(timer)
    },[value, isSearchPage])


    const redirectToSearchPage = ()=>{
        navigate("/search")
    }

    const handleOnChange = (e)=> setValue(e.target.value)

  return (
    <div className='w-full min-w-0 lg:min-w-[420px] h-11 lg:h-12 rounded-full border border-amber-200 overflow-hidden flex items-center text-stone-600 bg-white shadow-sm group focus-within:border-rose-700 focus-within:ring-4 focus-within:ring-rose-100 transition'>
        <div>
            {
                (isMobile && isSearchPage ) ? (
                    <Link to={"/"} className='flex justify-center items-center h-full p-2 m-1 group-focus-within:text-primary-200 bg-white rounded-full shadow-md'>
                        <FaArrowLeft size={20}/>
                    </Link>
                ) :(
                    <button type='button' aria-label='Search sarees' onClick={redirectToSearchPage} className='flex justify-center items-center h-full p-3 group-focus-within:text-primary-200'>
                        <IoSearch size={22}/>
                    </button>
                )
            }
        </div>
        <div className='w-full h-full'>
            {
                !isSearchPage ? (
                     <button type='button' onClick={redirectToSearchPage} className='w-full h-full flex items-center text-left' aria-label='Open saree search'>
<span className='text-sm text-stone-500'>Search silk, cotton, Banarasi, festive sarees…</span>
                     </button>
                ) : (
                    <div className='w-full h-full'>
                        <input
                            type='text'
                            placeholder='Search silk, cotton, Banarasi, festive sarees…'
                            autoFocus
                            value={value}
                            aria-label='Search sarees'
                            className='bg-transparent w-full h-full outline-none'
                            onChange={handleOnChange}
                        />
                    </div>
                )
            }
        </div>
        
    </div>
  )
}

export default Search
