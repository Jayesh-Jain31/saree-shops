import React, { useState } from 'react'
import EditProductAdmin from './EditProductAdmin'
import AdminConfirmModal from './AdminConfirmModal'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers'
import SummaryApi from '../common/SummaryApi'
import Axios from '../utils/Axios'
import toast from 'react-hot-toast'

const ProductCardAdmin = ({ data, fetchProductData }) => {
  const [editOpen,setEditOpen]= useState(false)
  const [openDelete,setOpenDelete] = useState(false)
  const [deleting,setDeleting] = useState(false)

  const handleDeleteCancel  = ()=>{
      setOpenDelete(false)
  }

  const handleDelete = async()=>{
    if (deleting) return
    setDeleting(true)
    try {
      const response = await Axios({
        ...SummaryApi.deleteProduct,
        data : { _id : data._id }
      })
      const responseData = ensureSuccess(response, 'Could not delete this product')
      toast.success(responseData.message || 'Product deleted')
      setOpenDelete(false)
      if(fetchProductData) fetchProductData()
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not delete this product'))
    } finally {
      setDeleting(false)
    }
  }
  return (
    <div className='w-full p-3 bg-white rounded-2xl border border-[#E5E8CE] shadow-sm'>
        <div>
            <img
               src={data?.image[0]}  
               alt={data?.name}
               className='w-full h-full object-scale-down'
            />
        </div>
        <p className='text-ellipsis line-clamp-2 font-medium text-sm'>{data?.name}</p>
        <p className='text-slate-400 text-xs'>{data?.unit}</p>
        <p className='mt-1 text-sm font-bold text-[#2f4230]'>
          {DisplayPriceInRupees(pricewithDiscount(data?.price || 0, data?.discount || 0))}
          {data?.discount > 0 && <span className='ml-1 text-[11px] font-semibold text-[#789575]'>{data.discount}% off</span>}
        </p>
        <p className={`text-[11px] font-semibold ${!data?.stock ? 'text-red-500' : data.stock <= 5 ? 'text-amber-600' : 'text-[#789575]'}`}>
          {!data?.stock ? 'Out of stock' : data.stock <= 5 ? `Only ${data.stock} left` : `Stock: ${data.stock}`}
        </p>
        <div className='grid grid-cols-2 gap-3 py-2'>
          <button onClick={()=>setEditOpen(true)} className='border px-1 py-1 text-sm border-green-600 bg-green-100 text-green-800 hover:bg-green-200 rounded'>Edit</button>
          <button onClick={()=>setOpenDelete(true)} className='border px-1 py-1 text-sm border-red-600 bg-red-100 text-red-600 hover:bg-red-200 rounded'>Delete</button>
        </div>

        {
          editOpen && (
            <EditProductAdmin fetchProductData={fetchProductData} data={data} close={()=>setEditOpen(false)}/>
          )
        }

        <AdminConfirmModal
          open={openDelete}
          title='Delete this product?'
          message={`“${data?.name || 'This product'}” will be permanently removed from the shop. This cannot be undone.`}
          confirmLabel='Delete product'
          danger
          busy={deleting}
          onCancel={handleDeleteCancel}
          onConfirm={handleDelete}
        />
    </div>
  )
}

export default ProductCardAdmin
