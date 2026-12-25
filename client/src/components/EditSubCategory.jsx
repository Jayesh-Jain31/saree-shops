import React, { useState } from 'react'
import { IoClose } from "react-icons/io5";
import uploadImage, { validateMediaFile } from '../utils/UploadImage';
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers';
import { useSelector } from 'react-redux';
import Axios from '../utils/Axios';
import SummaryApi from '../common/SummaryApi';
import toast from 'react-hot-toast';

const EditSubCategory = ({close,data,fetchData}) => {
    const [subCategoryData,setSubCategoryData] = useState({
        _id : data._id,
        name : data.name,
        image : data.image,
        category : data.category || []
    })
    const allCategory = useSelector(state => state.product.allCategory)


    const handleChange = (e)=>{
        const { name, value} = e.target 

        setSubCategoryData((preve)=>{
            return{
                ...preve,
                [name] : value
            }
        })
    }

    const [uploading,setUploading] = useState(false)
    const [saving,setSaving] = useState(false)

    const handleUploadSubCategoryImage = async(e)=>{
        const file = e.target.files[0]
        e.target.value = ''
        if(!file) return
        const validationError = validateMediaFile(file, 'image')
        if (validationError) return toast.error(validationError)
        setUploading(true)
        try {
            const response = await uploadImage(file)
            setSubCategoryData((preve)=>({ ...preve, image : response.data.data.url }))
        } catch (error) {
            toast.error(apiErrorMessage(error, 'Image upload failed'))
        } finally {
            setUploading(false)
        }
    }

    const handleRemoveCategorySelected = (categoryId)=>{
        setSubCategoryData((preve)=>({
            ...preve,
            category : preve.category.filter(el => el._id !== categoryId)
        }))
    }

    const handleSubmitSubCategory = async(e)=>{
        e.preventDefault()
        if (!subCategoryData.name?.trim()) return toast.error('Sub category name is required')
        if (!subCategoryData.image) return toast.error('Please upload an image')
        if (!subCategoryData.category.length) return toast.error('Select at least one category')
        if (saving) return
        setSaving(true)
        try {
            const response = await Axios({
                ...SummaryApi.updateSubCategory,
                data : { ...subCategoryData, name: subCategoryData.name.trim() }
            })
            const responseData = ensureSuccess(response, 'Could not update this sub category')
            toast.success(responseData.message || 'Sub category saved')
            if(close) close()
            if(fetchData) fetchData()
        } catch (error) {
            toast.error(apiErrorMessage(error, 'Could not update this sub category'))
        } finally {
            setSaving(false)
        }
    }

  return (
    <section className='fixed top-0 right-0 bottom-0 left-0 bg-neutral-800 bg-opacity-70 z-50 flex items-center justify-center p-4'>
        <div className='w-full max-w-5xl bg-white p-4 rounded'>
            <div className='flex items-center justify-between gap-3'>
                <h1 className='font-semibold'>Edit Sub Category</h1>
                <button onClick={close}>
                    <IoClose size={25}/>
                </button>
            </div>
            <form className='my-3 grid gap-3' onSubmit={handleSubmitSubCategory}>
                    <div className='grid gap-1'>
                        <label htmlFor='name'>Name</label>
                        <input 
                            id='name'
                            name='name'
                            value={subCategoryData.name}
                            onChange={handleChange}
                            className='p-3 bg-blue-50 border outline-none focus-within:border-primary-200 rounded '
                        />
                    </div>
                    <div className='grid gap-1'>
                        <p>Image</p>
                        <div className='flex flex-col lg:flex-row items-center gap-3'>
                            <div className='border h-36 w-full lg:w-36 bg-blue-50 flex items-center justify-center'>
                                {
                                    !subCategoryData.image ? (
                                        <p className='text-sm text-neutral-400'>No Image</p>
                                    ) : (
                                        <img
                                            alt='subCategory'
                                            src={subCategoryData.image}
                                            className='w-full h-full object-scale-down'
                                        />
                                    )
                                }
                            </div>
                            <label htmlFor='uploadSubCategoryImage'>
                                <div className='px-4 py-1 border border-primary-100 text-primary-200 rounded hover:bg-primary-200 hover:text-neutral-900 cursor-pointer  '>
                                    Upload Image
                                </div>
                                <input 
                                    type='file'
                                    accept='image/*'
                                    disabled={uploading}
                                    id='uploadSubCategoryImage'
                                    className='hidden'
                                    onChange={handleUploadSubCategoryImage}
                                />
                            </label>
                            
                        </div>
                    </div>
                    <div className='grid gap-1'>
                        <label>Select Category</label>
                        <div className='border focus-within:border-primary-200 rounded'>
                            {/*display value**/}
                            <div className='flex flex-wrap gap-2'>
                                {
                                    subCategoryData.category.map((cat,index)=>{
                                        return(
                                            <p key={cat._id+"selectedValue"} className='bg-white shadow-md px-1 m-1 flex items-center gap-2'>
                                                {cat.name}
                                                <div className='cursor-pointer hover:text-red-600' onClick={()=>handleRemoveCategorySelected(cat._id)}>
                                                    <IoClose size={20}/>
                                                </div>
                                            </p>
                                        )
                                    })
                                }
                            </div>

                            {/*select category**/}
                            <select
                                className='w-full p-2 bg-transparent outline-none border'
                                value=""
                                onChange={(e)=>{
                                    const categoryDetails = allCategory.find(el => el._id === e.target.value)
                                    if (!categoryDetails) return
                                    setSubCategoryData((preve)=> preve.category.some(el => el._id === categoryDetails._id)
                                        ? preve
                                        : { ...preve, category : [...preve.category, categoryDetails] })
                                }}
                            >
                                <option value={""}>Select Category</option>
                                {
                                    allCategory.map((category,index)=>{
                                        return(
                                            <option value={category?._id} key={category._id+"subcategory"}>{category?.name}</option>
                                        )
                                    })
                                }
                            </select>
                        </div>
                    </div>

                    <button
                        disabled={saving || uploading || !subCategoryData?.name?.trim() || !subCategoryData?.image || !subCategoryData?.category?.length}
                        className='px-4 py-2.5 rounded-xl bg-[#4f6b4e] hover:bg-[#2f4230] disabled:opacity-50 text-white font-semibold'
                    >
                        {saving ? 'Saving…' : uploading ? 'Uploading image…' : 'Submit'}
                    </button>
                    
            </form>
        </div>
    </section>
  )
}

export default EditSubCategory

