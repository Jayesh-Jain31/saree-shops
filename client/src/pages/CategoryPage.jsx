import React, { useEffect, useState } from 'react'
import UploadCategoryModel from '../components/UploadCategoryModel'
import Loading from '../components/Loading'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import EditCategory from '../components/EditCategory'
import AdminConfirmModal, { AdminEmptyState, AdminErrorState } from '../components/AdminConfirmModal'
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers'
import toast from 'react-hot-toast'

const CategoryPage = () => {
    const [openUploadCategory, setOpenUploadCategory] = useState(false)
    const [loading, setLoading] = useState(false)
    const [categoryData, setCategoryData] = useState([])
    const [openEdit, setOpenEdit] = useState(false)
    const [editData, setEditData] = useState({ name: "", image: "" })
    const [openConfimBoxDelete, setOpenConfirmBoxDelete] = useState(false)
    const [deleteCategory, setDeleteCategory] = useState({ _id: "" })
    const [loadError, setLoadError] = useState('')
    const [deleting, setDeleting] = useState(false)

    const fetchCategory = async () => {
        try {
            setLoading(true)
            setLoadError('')
            const response = await Axios({ ...SummaryApi.getCategory })
            const responseData = ensureSuccess(response, 'Could not load categories')
            setCategoryData(responseData.data || [])
        } catch (error) {
            setLoadError(apiErrorMessage(error, 'Could not load categories'))
            setCategoryData([])
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        fetchCategory()
    }, [])

    const handleDeleteCategory = async () => {
        if (deleting) return
        setDeleting(true)
        try {
            const response = await Axios({
                ...SummaryApi.deleteCategory,
                data: { _id: deleteCategory._id }
            })
            const responseData = ensureSuccess(response, 'Could not delete this category')
            toast.success(responseData.message || 'Category deleted')
            setOpenConfirmBoxDelete(false)
            fetchCategory()
        } catch (error) {
            toast.error(apiErrorMessage(error, 'Could not delete this category'))
        } finally {
            setDeleting(false)
        }
    }

    return (
        <section>
            <div className='p-2 bg-white shadow-md flex items-center justify-between'>
                <h2 className='font-semibold'>Category</h2>
                <button
                    onClick={() => setOpenUploadCategory(true)}
                    className='text-sm border border-primary-200 hover:bg-primary-200 px-3 py-1 rounded'
                >
                    Add Category
                </button>
            </div>

            <div className='p-4 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3'>
                {categoryData.map((category) => {
                    return (
                        <div className='rounded-lg shadow-md bg-white overflow-hidden' key={category._id}>
                            <div className='relative'>
                                <img
                                    alt={category.name}
                                    src={category.image}
                                    className='w-full h-28 object-cover'
                                />
                            </div>
                            <div className='p-2'>
                                <p className='text-sm font-semibold text-gray-700 mb-2 line-clamp-1'>{category.name}</p>

                                <p className='text-[11px] leading-snug text-[#5f7f5e] bg-[#E5E8CE]/60 border border-[#789575]/25 rounded px-2 py-1.5 mb-1.5'>
                                    Shows on Home automatically when it has published sarees.
                                </p>

                                <div className='flex gap-1'>
                                    <button
                                        onClick={() => { setOpenEdit(true); setEditData(category) }}
                                        className='flex-1 bg-green-100 hover:bg-green-200 text-green-700 text-xs font-medium py-1 rounded'
                                    >
                                        Edit
                                    </button>
                                    <button
                                        onClick={() => { setOpenConfirmBoxDelete(true); setDeleteCategory(category) }}
                                        className='flex-1 bg-red-100 hover:bg-red-200 text-red-600 text-xs font-medium py-1 rounded'
                                    >
                                        Delete
                                    </button>
                                </div>
                            </div>
                        </div>
                    )
                })}
            </div>

            {loading && <Loading />}
            {!loading && loadError && (
                <div className='p-4'><AdminErrorState message={loadError} onRetry={fetchCategory} /></div>
            )}
            {!loading && !loadError && categoryData.length === 0 && (
                <div className='p-4'><AdminEmptyState title='No categories yet' hint='Add your first category to organise products.' /></div>
            )}

            {openUploadCategory && (
                <UploadCategoryModel fetchData={fetchCategory} close={() => setOpenUploadCategory(false)} />
            )}

            {openEdit && (
                <EditCategory data={editData} close={() => setOpenEdit(false)} fetchData={fetchCategory} />
            )}

            <AdminConfirmModal
                open={openConfimBoxDelete}
                title='Delete this category?'
                message={`“${deleteCategory.name || 'This category'}” will be permanently removed. Products in it may lose their category.`}
                confirmLabel='Delete category'
                danger
                busy={deleting}
                onCancel={() => setOpenConfirmBoxDelete(false)}
                onConfirm={handleDeleteCategory}
            />
        </section>
    )
}

export default CategoryPage
