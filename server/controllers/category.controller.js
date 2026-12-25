import CategoryModel from "../models/category.model.js";
import SubCategoryModel from "../models/subCategory.model.js";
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

function categoryFields(body = {}, { partial = false } = {}) {
    const fields = {}
    if (!partial || body.name !== undefined) {
        fields.name = cleanString(body.name, 120)
        if (!fields.name) return { error: 'Category name is required' }
    }
    if (!partial || body.image !== undefined) {
        fields.image = validImage(body.image)
        if (!fields.image) return { error: 'Category image must be an https URL' }
    }
    if (body.showOnHome !== undefined) {
        if (typeof body.showOnHome !== 'boolean') return { error: 'showOnHome must be true or false' }
        fields.showOnHome = body.showOnHome
    } else if (!partial) {
        fields.showOnHome = true
    }
    return { fields }
}

const duplicateName = (name, excludeId) => CategoryModel.findOne({
    name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
}).lean()

export const AddCategoryController = async(request,response)=>{
    try {
        const { fields, error } = categoryFields(request.body || {})
        if (error) return fail(response, 400, error)
        if (await duplicateName(fields.name)) return fail(response, 409, 'A category with this name already exists')

        const saveCategory = await new CategoryModel(fields).save()
        audit(request, 'category.create', 'category', String(saveCategory._id),
            `Created category "${fields.name}"`, { showOnHome: fields.showOnHome })
        return response.json({ message : "Add Category", data : saveCategory, success : true, error : false })
    } catch {
        return fail(response, 500, 'Unable to add category')
    }
}

export const getCategoryController = async(request,response)=>{
    try {
        const search = cleanString(request.query.search, 100)
        const filter = search ? { name: { $regex: escapeRegex(search), $options: 'i' } } : {}
        const hasPaging = request.query.page !== undefined || request.query.limit !== undefined
        const page = Math.min(10000, Math.max(1, parseInt(request.query.page) || 1))
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit) || 50))
        const query = CategoryModel.find(filter).sort({ createdAt : -1 })
        if (hasPaging) query.skip((page - 1) * limit).limit(limit)
        const [data, total] = await Promise.all([query.lean(), CategoryModel.countDocuments(filter)])
        return response.json({ data, total, page, limit, error : false, success : true })
    } catch {
        return fail(response, 500, 'Unable to load categories')
    }
}

export const updateCategoryController = async(request,response)=>{
    try {
        const { _id } = request.body || {}
        if (!isObjectId(String(_id || ''))) return fail(response, 400, 'Valid category _id is required')
        const { fields, error } = categoryFields(request.body || {}, { partial: true })
        if (error) return fail(response, 400, error)
        if (!Object.keys(fields).length) return fail(response, 400, 'Nothing to update')
        if (fields.name && await duplicateName(fields.name, _id)) {
            return fail(response, 409, 'A category with this name already exists')
        }
        const update = await CategoryModel.updateOne({ _id }, fields)
        if (!update.matchedCount) return fail(response, 404, 'Category not found')
        audit(request, 'category.update', 'category', String(_id),
            `Updated category ${fields.name || _id}`, { fields: Object.keys(fields) })
        return response.json({ message : "Updated Category", success : true, error : false, data : update })
    } catch {
        return fail(response, 500, 'Unable to update category')
    }
}

export const deleteCategoryController = async(request,response)=>{
    try {
        const { _id } = request.body || {}
        if (!isObjectId(String(_id || ''))) return fail(response, 400, 'Valid category _id is required')

        const [checkSubCategory, checkProduct] = await Promise.all([
            SubCategoryModel.countDocuments({ category : { "$in" : [ _id ] } }),
            ProductModel.countDocuments({ category : { "$in" : [ _id ] } }),
        ])
        if(checkSubCategory > 0 || checkProduct > 0){
            return fail(response, 400, "Category is already in use, can't delete")
        }
        const deleteCategory = await CategoryModel.deleteOne({ _id })
        if (!deleteCategory.deletedCount) return fail(response, 404, 'Category not found')
        audit(request, 'category.delete', 'category', String(_id), 'Deleted category', {})
        return response.json({ message : "Delete category successfully", data : deleteCategory, error : false, success : true })
    } catch {
        return fail(response, 500, 'Unable to delete category')
    }
}
