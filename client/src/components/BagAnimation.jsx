import React, { useEffect, useRef, useState } from 'react'
import { FaCheck, FaShoppingBag } from 'react-icons/fa'

const BagAnimation = () => {
  const [item, setItem] = useState(null)
  const timerRef = useRef(null)

  useEffect(() => {
    const handleAdd = (event) => {
      window.clearTimeout(timerRef.current)
      setItem({ ...event.detail, key: Date.now() })
      timerRef.current = window.setTimeout(() => setItem(null), 2600)
    }
    window.addEventListener('akshara:add-to-bag', handleAdd)
    return () => {
      window.removeEventListener('akshara:add-to-bag', handleAdd)
      window.clearTimeout(timerRef.current)
    }
  }, [])

  if (!item) return null

  return (
    <div key={item.key} className='ak-bag-stage' aria-live='polite' aria-label={`${item.name || 'Saree'} added to your bag`}>
      <div className='ak-bag-glow' />
      {item.image ? (
        <img src={item.image} alt='' className='ak-bag-product' />
      ) : (
        <div className='ak-bag-product ak-bag-product-fallback'>Akshara</div>
      )}
      <div className='ak-bag-spark ak-bag-spark-one' />
      <div className='ak-bag-spark ak-bag-spark-two' />
      <div className='ak-bag-spark ak-bag-spark-three' />
      <div className='ak-shopping-bag'>
        <div className='ak-shopping-bag-handle' />
        <FaShoppingBag className='ak-shopping-bag-icon' />
        <p>AKSHARA</p>
        <span>COLLECTION</span>
        <div className='ak-bag-check'><FaCheck /></div>
      </div>
      <div className='ak-bag-message'>
        <strong>Added to your bag</strong>
        {item.name && <span>{item.name}</span>}
      </div>
    </div>
  )
}

export default BagAnimation
