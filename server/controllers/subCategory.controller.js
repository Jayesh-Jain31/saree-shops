import SubCategoryModel from "../models/subCategory.model.js";
import CategoryModel from "../models/category.model.js";
import ProductModel from "../models/product.model.js";
import { cleanString, isObjectId } from "../utils/security.js";
import { logAdminAction } from "../utils/auditLog.js";

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const validImage = (value) => {
    const url = cleanString(value, 1000)
    if (!url) return ''
    if (url.startsWith('/') && !url.startsWith('//')) return url
    try { return new URL(url).protocol === 'https:' ? url : '' } catch { return '' }
}
const fail = (response, status, message) => response.status(status).json({ message, error: true, success: false })

function subCategoryFields(body = {}, { partial = false } = {}) {
    const fields = {}
    if (!partial || body.name !== undefined) {
        fields.name = cleanString(body.name, 120)
        if (!fields.name) return { error: 'Sub-category name is required' }
    }
    if (!partial || body.image !== undefined) {
        fields.image = validImage(body.image)
        if (!fields.image) return { error: 'Sub-category image must be an https URL' }
    }
    if (!partial || body.category !== undefined) {
        const category = Array.isArray(body.category) ? body.category : body.category ? [body.category] : []
        if (!category.length || category.length > 20 || !category.every(id => isObjectId(String(id)))) {
            return { error: 'Select at least one valid parent category' }
        }
        fields.category = [...new Set(category.map(String))]
    }
    return { fields }
}

async function validateParentsAndDuplicate(fields, excludeId) {
    if (fields.category) {
        const count = await CategoryModel.countDocuments({ _id: { $in: fields.category } })
        if (count !== fields.category.length) return 'One or more parent categories do not exist'
    }
    if (fields.name && fields.category) {
        const duplicate = await SubCategoryModel.findOne({
            name: { $regex: `^${escapeRegex(fields.name)}$`, $options: 'i' },
            category: { $in: fields.category },
            ...(excludeId ? { _id: { $ne: excludeId } } : {}),
        }).lean()
        if (duplicate) return 'A sub-category with this name already exists under that category'
    }
    return null
}

export const AddSubCategoryController = async(request,response)=>{
    try {
        const { fields, error } = subCategoryFields(request.body || {})
        if (error) return fail(response, 400, error)
        const problem = await validateParentsAndDuplicate(fields)
        if (problem) return fail(response, problem.includes('already exists') ? 409 : 400, problem)

        const save = await new SubCategoryModel(fields).save()
        audit(request, 'sub_category.create', 'sub_category', String(save._id),
            `Created sub-category "${fields.name}"`, { category: fields.category })
        return response.json({ message : "Sub Category Created", data : save, error : false, success : true })
    } catch {
        return fail(response, 500, 'Unable to create sub-category')
    }
}

export const getSubCategoryController = async(request,response)=>{
    try {
        const search = cleanString(request.query.search, 100)
        const filter = search ? { name: { $regex: escapeRegex(search), $options: 'i' } } : {}
        const hasPaging = request.query.page !== undefined || request.query.limit !== undefined
        const page = Math.min(10000, Math.max(1, parseInt(request.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit) || 50))
        const query = SubCategoryModel.find(filter).sort({createdAt : -1}).populate('category')
        if (hasPaging) query.skip((page - 1) * limit).limit(limit)
        const [data, total] = await Promise.all([query.lean(), SubCategoryModel.countDocuments(filter)])
        return response.json({ message : "Sub Category data", data, total, page, limit, error : false, success : true })
    } catch {
        return fail(response, 500, 'Unable to load sub-categories')
    }
}

export const updateSubCategoryController = async(request,response)=>{
    try {
        const { _id } = request.body || {}
        if (!isObjectId(String(_id || ''))) return fail(response, 400, 'Valid sub-category _id is required')
        const existing = await SubCategoryModel.findById(_id).lean()
        if (!existing) return fail(response, 404, 'Sub-category not found')

        const { fields, error } = subCategoryFields(request.body || {}, { partial: true })
        if (error) return fail(response, 400, error)
        if (!Object.keys(fields).length) return fail(response, 400, 'Nothing to update')
        const merged = {
            name: fields.name ?? existing.name,
            category: fields.category ?? (existing.category || []).map(String),
        }
        const problem = await validateParentsAndDuplicate(merged, _id)
        if (problem) return fail(response, problem.includes('already exists') ? 409 : 400, problem)

        const updateSubCategory = await SubCategoryModel.findByIdAndUpdate(_id, fields, { new: true })
        audit(request, 'sub_category.update', 'sub_category', String(_id),
            `Updated sub-category "${merged.name}"`, { fields: Object.keys(fields) })
        return response.json({ message : 'Updated Successfully', data : updateSubCategory, error : false, success : true })
    } catch {
        return fail(response, 500, 'Unable to update sub-category')
    }
}

export const deleteSubCategoryController = async(request,response)=>{
    try {
        const { _id } = request.body || {}
        if (!isObjectId(String(_id || ''))) return fail(response, 400, 'Valid sub-category _id is required')
        const inUse = await ProductModel.countDocuments({ subCategory: { $in: [_id] } })
        if (inUse > 0) return fail(response, 400, "Sub-category is already in use, can't delete")
        const deleteSub = await SubCategoryModel.findByIdAndDelete(_id)
        if (!deleteSub) return fail(response, 404, 'Sub-category not found')
        audit(request, 'sub_category.delete', 'sub_category', String(_id),
            `Deleted sub-category "${deleteSub.name}"`, {})
        return response.json({ message : "Delete successfully", data : deleteSub, error : false, success : true })
    } catch {
        return fail(response, 500, 'Unable to delete sub-category')
    }
}
