import React, { useState } from 'react'
import { IoClose } from "react-icons/io5";
import uploadImage, { validateMediaFile } from '../utils/UploadImage';
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers';
import Axios from '../utils/Axios';
import SummaryApi from '../common/SummaryApi';
import toast from 'react-hot-toast'

const EditCategory = ({close, fetchData,data : CategoryData}) => {
    const [data,setData] = useState({
        _id : CategoryData._id,
        name : CategoryData.name,
        image : CategoryData.image
    })
    const [loading,setLoading] = useState(false)

    const handleOnChange = (e)=>{
        const { name, value} = e.target

        setData((preve)=>{
            return{
                ...preve,
                [name] : value
            }
        })
    }
    const [uploading,setUploading] = useState(false)

    const handleSubmit = async(e)=>{
        e.preventDefault()
        if (!data.name?.trim()) return toast.error('Category name is required')
        if (!data.image) return toast.error('Please upload a category image')
        if (loading) return
        try {
            setLoading(true)
            const response = await Axios({
                ...SummaryApi.updateCategory,
                data : { ...data, name: data.name.trim() }
            })
            const responseData = ensureSuccess(response, 'Could not update this category')
            toast.success(responseData.message || 'Category updated')
            close()
            fetchData()
        } catch (error) {
            toast.error(apiErrorMessage(error, 'Could not update this category'))
        }finally{
            setLoading(false)
        }
    }
    const handleUploadCategoryImage = async(e)=>{
        const file = e.target.files[0]
        e.target.value = ''
        if(!file) return
        const validationError = validateMediaFile(file, 'image')
        if (validationError) return toast.error(validationError)
        setUploading(true)
        try {
            const response = await uploadImage(file)
            setData((preve)=>({ ...preve, image : response.data.data.url }))
        } catch (error) {
            toast.error(apiErrorMessage(error, 'Image upload failed'))
        } finally {
            setUploading(false)
        }
    }
  return (
    <section className='fixed top-0 bottom-0 left-0 right-0 p-4 bg-neutral-800 bg-opacity-60 flex items-center justify-center'>
    <div className='bg-white max-w-4xl w-full p-4 rounded'>
        <div className='flex items-center justify-between'>
            <h1 className='font-semibold'>Update Category</h1>
            <button onClick={close} className='w-fit block ml-auto'>
                <IoClose size={25}/>
            </button>
        </div>
        <form className='my-3 grid gap-2' onSubmit={handleSubmit}>
            <div className='grid gap-1'>
                <label id='categoryName'>Name</label>
                <input
                    type='text'
                    id='categoryName'
                    placeholder='Enter category name'
                    value={data.name}
                    name='name'
                    onChange={handleOnChange}
                    className='bg-blue-50 p-2 border border-blue-100 focus-within:border-primary-200 outline-none rounded'
                />
            </div>
            <div className='grid gap-1'>
                <p>Image</p>
                <div className='flex gap-4 flex-col lg:flex-row items-center'>
                    <div className='border bg-blue-50 h-36 w-full lg:w-36 flex items-center justify-center rounded'>
                        {
                            data.image ? (
                                <img
                                    alt='category'
                                    src={data.image}
                                    className='w-full h-full object-scale-down'
                                />
                            ) : (
                                <p className='text-sm text-neutral-500'>No Image</p>
                            )
                        }
                        
                    </div>
                    <label htmlFor='uploadCategoryImage'>
                        <div  className={`
                        ${!data.name ? "bg-gray-300" : "border-primary-200 hover:bg-primary-100" }  
                            px-4 py-2 rounded cursor-pointer border font-medium
                        `}>
                            {
                                uploading ? "Uploading…" : "Upload Image"
                            }
                           
                        </div>

                        <input disabled={uploading} accept='image/*' onChange={handleUploadCategoryImage} type='file' id='uploadCategoryImage' className='hidden'/>
                    </label>
                    
                </div>
            </div>

            <button
                disabled={loading || uploading || !data.name?.trim() || !data.image}
                className='bg-[#4f6b4e] hover:bg-[#2f4230] disabled:opacity-50 text-white py-2.5 rounded-xl font-semibold'
            >{loading ? 'Saving…' : 'Update Category'}</button>
        </form>
    </div>
    </section>
  )
}

export default EditCategory
