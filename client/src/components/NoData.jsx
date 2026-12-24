import React from 'react'
import noDataImage from '../assets/nothing here yet.webp'

const NoData = () => {
  return (
    <div className='ak-card flex flex-col items-center justify-center p-8 gap-2 text-center'>
      <img
        src={noDataImage}
        alt='no data'
        className='w-36'
      />
      <p className='font-serif text-2xl font-semibold text-stone-950'>Nothing here yet</p><p className='text-sm text-stone-500'>Please explore another category.</p>
    </div>
  )
}

export default NoData
