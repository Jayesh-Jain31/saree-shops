import React, { useState } from 'react'
import { FaCloudUploadAlt } from "react-icons/fa";
import uploadImage, { validateMediaFile } from '../utils/UploadImage';
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers';
import Loading from '../components/Loading';
import ViewImage from '../components/ViewImage';
import { MdDelete } from "react-icons/md";
import { useSelector } from 'react-redux'
import { IoClose } from "react-icons/io5";
import AddFieldComponent from '../components/AddFieldComponent';
import Axios from '../utils/Axios';
import SummaryApi from '../common/SummaryApi';
import successAlert from '../utils/SuccessAlert';
import toast from 'react-hot-toast';
import ProductVideoField from '../components/ProductVideoField';
import { useEffect } from 'react';

const UploadProduct = () => {
  const [data,setData] = useState({
      name : "",
      image : [],
      video : "",
      videoPoster : "",
      category : [],
      subCategory : [],
      unit : "",
      stock : "",
      price : "",
      discount : "",
      description : "",
      more_details : {},
  })
  const [imageLoading,setImageLoading] = useState(false)
  const [aiGeneratingIndex, setAiGeneratingIndex] = useState(null)
  const [ViewImageURL,setViewImageURL] = useState("")
  const allCategory = useSelector(state => state.product.allCategory)
  const [selectCategory,setSelectCategory] = useState("")
  const [selectSubCategory,setSelectSubCategory] = useState("")
  const allSubCategory = useSelector(state => state.product.allSubCategory)

  const [openAddField,setOpenAddField] = useState(false)
  const [fieldName,setFieldName] = useState("")


  const handleChange = (e)=>{
    const { name, value} = e.target 

    setData((preve)=>{
      return{
          ...preve,
          [name]  : value
      }
    })
  }

  const handleUploadImage = async(e)=>{
    const file = e.target.files[0]
    e.target.value = ''
    if(!file) return
    const validationError = validateMediaFile(file, 'image')
    if (validationError) { toast.error(validationError); return }
    setImageLoading(true)
    try {
      const response = await uploadImage(file)
      const imageUrl = response.data.data.url
      setData((preve)=>({ ...preve, image : [...preve.image, imageUrl] }))
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Image upload failed'))
    } finally {
      setImageLoading(false)
    }
  }

  const handleDeleteImage = (index)=>{
      setData((preve)=>({ ...preve, image: preve.image.filter((_, i) => i !== index) }))
  }

  const handleAiModelImage = async (imgUrl, index) => {
    setAiGeneratingIndex(index)
    const toastId = toast.loading('✨ AI is generating model image...')
    try {
      const res = await Axios({ ...SummaryApi.generateAiModelImage, data: { imageUrl: imgUrl } })
      const data = ensureSuccess(res, 'AI generation failed')
      setData(prev => ({ ...prev, image: [...prev.image, data.data.url] }))
      toast.success('AI model image added!', { id: toastId })
    } catch (e) {
      toast.error(apiErrorMessage(e, 'AI generation failed'), { id: toastId })
    } finally {
      setAiGeneratingIndex(null)
    }
  }

  const handleRemoveCategory = (index)=>{
    setData((preve)=>({ ...preve, category: preve.category.filter((_, i) => i !== index) }))
  }
  const handleRemoveSubCategory = (index)=>{
      setData((preve)=>({ ...preve, subCategory: preve.subCategory.filter((_, i) => i !== index) }))
  }

  const handleAddField = ()=>{
    setData((preve)=>{
      return{
          ...preve,
          more_details : {
            ...preve.more_details,
            [fieldName] : ""
          }
      }
    })
    setFieldName("")
    setOpenAddField(false)
  }

  const [submitting, setSubmitting] = useState(false)

  const toCategoryIds = (items) => [...new Set((Array.isArray(items) ? items : [])
    .map(item => {
      let raw = typeof item === 'string' ? item : item?._id || item?.id || item?.$oid
      if (raw && typeof raw === 'object') raw = raw.$oid || raw._id || raw.id
      return typeof raw === 'string' ? raw.trim() : ''
    })
    .filter(Boolean))]

  const handleSubmit = async(e)=>{
    e.preventDefault()
    const price = Number(data.price)
    const discount = data.discount === '' ? 0 : Number(data.discount)
    const stock = Number(data.stock)
    const category = toCategoryIds(data.category)
    const subCategory = toCategoryIds(data.subCategory)
    if (!data.name.trim()) return toast.error('Product name is required')
    if (!data.image.length) return toast.error('Add at least one product image')
    if (!category.length) return toast.error('Select at least one category')
    if (Number.isNaN(price) || price < 0) return toast.error('Price must be ₹0 or more')
    if (Number.isNaN(discount) || discount < 0 || discount > 100) return toast.error('Discount must be between 0 and 100%')
    if (!Number.isInteger(stock) || stock < 0) return toast.error('Stock must be a whole number, 0 or more')
    if (submitting) return
    setSubmitting(true)
    try {
      const response = await Axios({
          ...SummaryApi.createProduct,
          data : { ...data, category, subCategory, price, discount, stock }
      })
      const responseData = ensureSuccess(response, 'Could not create this product')
      if(responseData.success){
          successAlert(responseData.message)
          setData({
            name : "",
            image : [],
            video : "",
            videoPoster : "",
            category : [],
            subCategory : [],
            unit : "",
            stock : "",
            price : "",
            discount : "",
            description : "",
            more_details : {},
          })

      }
    } catch (error) {
        toast.error(apiErrorMessage(error, 'Could not create this product'))
    } finally {
        setSubmitting(false)
    }
  }

  // useEffect(()=>{
  //   successAlert("Upload successfully")
  // },[])
  return (
    <section className=''>
        <div className='p-2   bg-white shadow-md flex items-center justify-between'>
            <h2 className='font-semibold'>Upload Product</h2>
        </div>
        <div className='grid p-3'>
            <form className='grid gap-4' onSubmit={handleSubmit}>
                <div className='grid gap-1'>
                  <label htmlFor='name' className='font-medium'>Name</label>
                  <input 
                    id='name'
                    type='text'
                    placeholder='Enter product name'
                    name='name'
                    value={data.name}
                    onChange={handleChange}
                    required
                    className='bg-blue-50 p-2 outline-none border focus-within:border-primary-200 rounded'
                  />
                </div>
                <div className='grid gap-1'>
                  <label htmlFor='description' className='font-medium'>Description</label>
                  <textarea 
                    id='description'
                    type='text'
                    placeholder='Enter product description'
                    name='description'
                    value={data.description}
                    onChange={handleChange}
                    required
                    multiple 
                    rows={3}
                    className='bg-blue-50 p-2 outline-none border focus-within:border-primary-200 rounded resize-none'
                  />
                </div>
                <div>
                    <p className='font-medium'>Image</p>
                    <div>
                      <label htmlFor='productImage' className='bg-blue-50 h-24 border rounded flex justify-center items-center cursor-pointer'>
                          <div className='text-center flex justify-center items-center flex-col'>
                            {
                              imageLoading ?  <Loading/> : (
                                <>
                                   <FaCloudUploadAlt size={35}/>
                                   <p>Upload Image</p>
                                </>
                              )
                            }
                          </div>
                          <input 
                            type='file'
                            id='productImage'
                            className='hidden'
                            accept='image/*'
                            onChange={handleUploadImage}
                          />
                      </label>
                      {/**display uploded image*/}
                      <div className='flex flex-wrap gap-4'>
                        {
                          data.image.map((img,index) =>{
                              return(
                                <div key={img+index} className='mt-1 bg-blue-50 border relative group rounded overflow-hidden flex flex-col'>
                                  <div className='h-20 w-20 min-w-20 relative'>
                                    <img
                                      src={img}
                                      alt={img}
                                      className='w-full h-full object-scale-down cursor-pointer' 
                                      onClick={()=>setViewImageURL(img)}
                                    />
                                    <div onClick={()=>handleDeleteImage(index)} className='absolute bottom-0 right-0 p-1 bg-red-600 hover:bg-red-600 rounded text-white hidden group-hover:block cursor-pointer'>
                                      <MdDelete/>
                                    </div>
                                    {aiGeneratingIndex === index && (
                                      <div className='absolute inset-0 bg-white/80 flex flex-col items-center justify-center'>
                                        <div className='w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin' />
                                        <p className='text-[9px] text-purple-600 font-bold mt-1'>AI Working</p>
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type='button'
                                    onClick={() => handleAiModelImage(img, index)}
                                    disabled={aiGeneratingIndex !== null}
                                    className='w-20 text-[9px] font-bold py-1 bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 disabled:opacity-50 text-white flex items-center justify-center gap-0.5 transition'
                                  >
                                    ✨ AI Model
                                  </button>
                                </div>
                              )
                          })
                        }
                      </div>
                    </div>

                </div>
                <ProductVideoField
                  video={data.video}
                  videoPoster={data.videoPoster}
                  onChange={(field, value) => setData(prev => ({ ...prev, [field]: value }))}
                />
                <div className='grid gap-1'>
                  <label className='font-medium'>Category</label>
                  <div>
                    <select
                      className='bg-blue-50 border w-full p-2 rounded'
                      value={selectCategory}
                      onChange={(e)=>{
                        const category = allCategory.find(el => el._id === e.target.value)
                        if (category) {
                          setData((preve)=> preve.category.some(c => c._id === category._id)
                            ? preve
                            : { ...preve, category : [...preve.category, category] })
                        }
                        setSelectCategory("")
                      }}
                    >
                      <option value={""}>Select Category</option>
                      {
                        allCategory.map((c,index)=>{
                          return(
                            <option value={c?._id}>{c.name}</option>
                          )
                        })
                      }
                    </select>
                    <div className='flex flex-wrap gap-3'>
                      {
                        data.category.map((c,index)=>{
                          return(
                            <div key={c._id+index+"productsection"} className='text-sm flex items-center gap-1 bg-blue-50 mt-2'>
                              <p>{c.name}</p>
                              <div className='hover:text-red-500 cursor-pointer' onClick={()=>handleRemoveCategory(index)}>
                                <IoClose size={20}/>
                              </div>
                            </div>
                          )
                        })
                      }
                    </div>
                  </div>
                </div>
                <div className='grid gap-1'>
                  <label className='font-medium'>Sub Category</label>
                  <div>
                    <select
                      className='bg-blue-50 border w-full p-2 rounded'
                      value={selectSubCategory}
                      onChange={(e)=>{
                        const subCategory = allSubCategory.find(el => el._id === e.target.value)
                        if (subCategory) {
                          setData((preve)=> preve.subCategory.some(c => c._id === subCategory._id)
                            ? preve
                            : { ...preve, subCategory : [...preve.subCategory, subCategory] })
                        }
                        setSelectSubCategory("")
                      }}
                    >
                      <option value={""} className='text-neutral-600'>Select Sub Category</option>
                      {
                        allSubCategory.map((c,index)=>{
                          return(
                            <option value={c?._id}>{c.name}</option>
                          )
                        })
                      }
                    </select>
                    <div className='flex flex-wrap gap-3'>
                      {
                        data.subCategory.map((c,index)=>{
                          return(
                            <div key={c._id+index+"productsection"} className='text-sm flex items-center gap-1 bg-blue-50 mt-2'>
                              <p>{c.name}</p>
                              <div className='hover:text-red-500 cursor-pointer' onClick={()=>handleRemoveSubCategory(index)}>
                                <IoClose size={20}/>
                              </div>
                            </div>
                          )
                        })
                      }
                    </div>
                  </div>
                </div>

                <div className='grid gap-1'>
                  <label htmlFor='unit' className='font-medium'>Unit</label>
                  <input 
                    id='unit'
                    type='text'
                    placeholder='Enter product unit'
                    name='unit'
                    value={data.unit}
                    onChange={handleChange}
                    required
                    className='bg-blue-50 p-2 outline-none border focus-within:border-primary-200 rounded'
                  />
                </div>

                <div className='grid gap-1'>
                  <label htmlFor='stock' className='font-medium'>Number of Stock</label>
                  <input 
                    id='stock'
                    type='number'
                    placeholder='Enter product stock'
                    name='stock'
                    min='0'
                    step='1'
                    value={data.stock}
                    onChange={handleChange}
                    required
                    className='bg-blue-50 p-2 outline-none border focus-within:border-primary-200 rounded'
                  />
                </div>

                <div className='grid gap-1'>
                  <label htmlFor='price' className='font-medium'>Price</label>
                  <input 
                    id='price'
                    type='number'
                    placeholder='Enter product price'
                    name='price'
                    min='0'
                    step='0.01'
                    value={data.price}
                    onChange={handleChange}
                    required
                    className='bg-blue-50 p-2 outline-none border focus-within:border-primary-200 rounded'
                  />
                </div>

                <div className='grid gap-1'>
                  <label htmlFor='discount' className='font-medium'>Discount</label>
                  <input 
                    id='discount'
                    type='number'
                    placeholder='Enter product discount'
                    name='discount'
                    min='0'
                    max='100'
                    step='0.01'
                    value={data.discount}
                    onChange={handleChange}
                    required
                    className='bg-blue-50 p-2 outline-none border focus-within:border-primary-200 rounded'
                  />
                </div>


                {/**add more field**/}
                  {
                    Object?.keys(data?.more_details)?.map((k,index)=>{
                        return(
                          <div className='grid gap-1'>
                            <label htmlFor={k} className='font-medium'>{k}</label>
                            <input 
                              id={k}
                              type='text'
                              value={data?.more_details[k]}
                              onChange={(e)=>{
                                  const value = e.target.value 
                                  setData((preve)=>{
                                    return{
                                        ...preve,
                                        more_details : {
                                          ...preve.more_details,
                                          [k] : value
                                        }
                                    }
                                  })
                              }}
                              required
                              className='bg-blue-50 p-2 outline-none border focus-within:border-primary-200 rounded'
                            />
                          </div>
                        )
                    })
                  }

                <div onClick={()=>setOpenAddField(true)} className=' hover:bg-primary-200 bg-white py-1 px-3 w-32 text-center font-semibold border border-primary-200 hover:text-neutral-900 cursor-pointer rounded'>
                  Add Fields
                </div>

                <button
                  disabled={submitting || imageLoading}
                  className='bg-[#4f6b4e] hover:bg-[#2f4230] disabled:opacity-50 text-white py-2.5 rounded-xl font-semibold'
                >
                  {submitting ? 'Saving…' : 'Submit'}
                </button>
            </form>
        </div>

        {
          ViewImageURL && (
            <ViewImage url={ViewImageURL} close={()=>setViewImageURL("")}/>
          )
        }

        {
          openAddField && (
            <AddFieldComponent 
              value={fieldName}
              onChange={(e)=>setFieldName(e.target.value)}
              submit={handleAddField}
              close={()=>setOpenAddField(false)} 
            />
          )
        }
    </section>
  )
}

export default UploadProduct
