import ProductModel from "../models/product.model.js";
import CategoryModel from "../models/category.model.js";
import SubCategoryModel from "../models/subCategory.model.js";
import { cleanString, isObjectId, isPlainObject } from "../utils/security.js";
import { logAdminAction } from "../utils/auditLog.js";

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const badRequest = (response, message) => response.status(400).json({ message, error: true, success: false })
const isHttpsOrInternal = (value) => {
    const url = cleanString(value, 1000)
    if (!url) return false
    if (url.startsWith('/') && !url.startsWith('//')) return true
    try { return new URL(url).protocol === 'https:' } catch { return false }
}
const validStock = (value) => value === null || value === undefined || value === '' ||
    (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 1000000)
const validDiscount = (value) => value === null || value === undefined || value === '' ||
    (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100)

function validateVariants(variants) {
    if (!Array.isArray(variants) || variants.length > 50) return null
    const seen = new Set()
    const cleaned = []
    for (const variant of variants) {
        if (!isPlainObject(variant)) return null
        const name = cleanString(variant.name, 120)
        if (!name || seen.has(name.toLowerCase())) return null
        seen.add(name.toLowerCase())
        if (variant.price !== undefined && variant.price !== null && variant.price !== '' &&
            !(Number(variant.price) > 0 && Number(variant.price) <= 10000000)) return null
        if (!validStock(variant.stock) || !validDiscount(variant.discount)) return null
        if (variant.image && !isHttpsOrInternal(variant.image)) return null
        cleaned.push({
            ...variant,
            name,
            ...(variant.price !== undefined && variant.price !== null && variant.price !== '' ? { price: Number(variant.price) } : {}),
            ...(variant.stock !== undefined && variant.stock !== '' ? { stock: variant.stock === null ? null : Number(variant.stock) } : {}),
            ...(variant.discount !== undefined && variant.discount !== '' ? { discount: variant.discount === null ? null : Number(variant.discount) } : {}),
            ...(variant.image ? { image: cleanString(variant.image, 1000) } : {}),
        })
    }
    return cleaned
}

function normalizeIdList(value, { required = false, label = 'category' } = {}) {
    if (value === undefined || value === null) {
        return required ? { error: `Select at least one valid ${label}` } : { ids: [] }
    }
    const items = Array.isArray(value) ? value : [value]
    if (items.length > 20) return { error: `Select at most 20 ${label === 'category' ? 'categories' : 'sub-categories'}` }
    const ids = []
    for (const item of items) {
        let raw = item
        if (isPlainObject(raw)) raw = raw._id ?? raw.id ?? raw.$oid
        if (isPlainObject(raw)) raw = raw.$oid ?? raw._id ?? raw.id
        const id = typeof raw === 'string' ? raw.trim() : ''
        if (!isObjectId(id)) return { error: `One or more selected ${label === 'category' ? 'categories' : 'sub-categories'} are invalid` }
        ids.push(id)
    }
    const deduped = [...new Set(ids)]
    if (required && !deduped.length) return { error: `Select at least one valid ${label}` }
    return { ids: deduped }
}

// Returns { fields } with only validated, allowlisted values, or { error }.
// partial=true validates only the fields present (for updates).
function productFields(body = {}, { partial = false } = {}) {
    const fields = {}
    const present = (key) => body[key] !== undefined
    if (!partial || present('name')) {
        fields.name = cleanString(body.name, 200)
        if (!fields.name) return { error: 'Product name is required' }
    }
    if (!partial || present('image')) {
        if (!Array.isArray(body.image) || !body.image.length || body.image.length > 20 ||
            !body.image.every(isHttpsOrInternal)) {
            return { error: 'Add 1-20 product images (https URLs)' }
        }
        fields.image = body.image.map(url => cleanString(url, 1000))
    }
    for (const key of ['video', 'videoPoster']) {
        if (present(key)) {
            const value = cleanString(body[key], 1000)
            if (value && !isHttpsOrInternal(value)) return { error: `${key} must be an https URL` }
            fields[key] = value
        }
    }
    if (!partial || present('category')) {
        const { ids, error } = normalizeIdList(body.category, { required: true, label: 'category' })
        if (error) return { error }
        fields.category = ids
    }
    if (!partial || present('subCategory')) {
        const { ids, error } = normalizeIdList(body.subCategory, { required: false, label: 'sub-category' })
        if (error) return { error }
        fields.subCategory = ids
    }
    if (!partial || present('unit')) {
        fields.unit = cleanString(body.unit, 60)
        if (!fields.unit) return { error: 'Unit is required' }
    }
    if (!partial || present('description')) {
        fields.description = cleanString(body.description, 10000)
        if (!fields.description) return { error: 'Description is required' }
    }
    if (!partial || present('price')) {
        const price = Number(body.price)
        if (!Number.isFinite(price) || price <= 0 || price > 10000000) return { error: 'Price must be above zero' }
        fields.price = price
    }
    if (present('stock')) {
        if (!validStock(body.stock)) return { error: 'Stock must be a whole number of zero or more' }
        fields.stock = body.stock === null || body.stock === '' ? null : Number(body.stock)
    }
    if (present('discount')) {
        if (!validDiscount(body.discount)) return { error: 'Discount must be between 0 and 100 percent' }
        fields.discount = body.discount === null || body.discount === '' ? null : Number(body.discount)
    }
    if (present('publish')) {
        if (typeof body.publish !== 'boolean') return { error: 'publish must be true or false' }
        fields.publish = body.publish
    }
    if (present('variants')) {
        const variants = validateVariants(body.variants)
        if (!variants) return { error: 'Check the product variants (unique names, valid price/stock/discount)' }
        fields.variants = variants
    }
    const moreDetails = body.more_details !== undefined ? body.more_details : body.moreDetails
    if (moreDetails !== undefined) {
        if (!isPlainObject(moreDetails) || JSON.stringify(moreDetails).length > 20000) {
            return { error: 'Product details are invalid' }
        }
        fields.more_details = moreDetails
    }
    return { fields }
}

async function categoryRefsExist(fields) {
    if (fields.category) {
        const count = await CategoryModel.countDocuments({ _id: { $in: fields.category } })
        if (count !== fields.category.length) return 'One or more categories do not exist'
    }
    if (fields.subCategory) {
        const count = await SubCategoryModel.countDocuments({ _id: { $in: fields.subCategory } })
        if (count !== fields.subCategory.length) return 'One or more sub-categories do not exist'
    }
    return null
}

export const createProductController = async(request,response)=>{
    try {
        const { fields, error } = productFields(request.body || {})
        if (error) return badRequest(response, error)
        const refError = await categoryRefsExist(fields)
        if (refError) return badRequest(response, refError)

        const saveProduct = await new ProductModel(fields).save()
        audit(request, 'product.create', 'product', String(saveProduct._id),
            `Created product "${fields.name}"`, { price: fields.price, publish: fields.publish !== false })

        return response.json({
            message : "Product Created Successfully",
            data : saveProduct,
            error : false,
            success : true
        })
    } catch (error) {
        return response.status(500).json({ message : "Unable to create product", error : true, success : false })
    }
}

export const getProductController = async(request,response)=>{
    try {
        
        let { page, limit, search } = { ...request.query, ...(request.body || {}) } 

        page = Math.max(1, parseInt(page, 10) || 1)
        limit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10))
        const query = { publish: { $ne: false } }
        if (search) query.$text = { $search: String(search).slice(0, 100) }

        const skip = (page - 1) * limit

        const [data,totalCount] = await Promise.all([
            ProductModel.find(query).sort({createdAt : -1 }).skip(skip).limit(limit).populate('category subCategory').lean(),
            ProductModel.countDocuments(query)
        ])

        return response.json({
            message : "Product data",
            error : false,
            success : true,
            totalCount : totalCount,
            totalNoPage : Math.ceil( totalCount / limit),
            data : data
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

// One homepage request: newest products plus one section for every category
// that has published products. Sections are ordered by their newest product,
// so a newly added saree's category (e.g. Party wear) appears first instead
// of being hidden behind a stale showOnHome flag or a fixed category list.
export const getHomepageProducts = async(request,response)=>{
    try {
        const productCard = {
            _id : '$_id',
            name : '$name',
            image : '$image',
            price : '$price',
            discount : '$discount',
            stock : '$stock',
            unit : '$unit',
            avgRating : '$avgRating',
            reviewCount : '$reviewCount',
            createdAt : '$createdAt',
            category : '$originalCategoryIds',
        }
        const [result] = await ProductModel.aggregate([
            { $match : { publish : { $ne : false } } },
            { $sort : { createdAt : -1, _id : -1 } },
            { $addFields : {
                categoryIds : { $ifNull : ['$category', []] },
                originalCategoryIds : { $ifNull : ['$category', []] },
            } },
            {
                $facet : {
                    newArrivals : [
                        { $limit : 8 },
                        { $project : productCard },
                    ],
                    categorySections : [
                        { $match : { 'categoryIds.0' : { $exists : true } } },
                        { $unwind : '$categoryIds' },
                        {
                            $group : {
                                _id : '$categoryIds',
                                total : { $sum : 1 },
                                newestAt : { $first : '$createdAt' },
                                products : { $push : productCard },
                            },
                        },
                        {
                            $lookup : {
                                from : CategoryModel.collection.name,
                                localField : '_id',
                                foreignField : '_id',
                                as : 'categoryDetails',
                            },
                        },
                        { $match : { 'categoryDetails.0' : { $exists : true } } },
                        {
                            $project : {
                                _id : 0,
                                category : { $arrayElemAt : ['$categoryDetails', 0] },
                                total : 1,
                                newestAt : 1,
                                products : { $slice : ['$products', 10] },
                            },
                        },
                        { $sort : { newestAt : -1, 'category.name' : 1 } },
                    ],
                },
            },
        ])

        return response.json({
            message : 'homepage products',
            data : {
                newArrivals : result?.newArrivals || [],
                categorySections : result?.categorySections || [],
            },
            error : false,
            success : true,
        })
    } catch (error) {
        return response.status(500).json({
            message : 'Unable to load homepage products',
            error : true,
            success : false,
        })
    }
}

export const getProductByCategory = async(request,response)=>{
    try {
        const ids = (Array.isArray(request.body?.id) ? request.body.id : [request.body?.id])
            .map(String).filter(isObjectId)
        if(!ids.length){
            return response.status(400).json({
                message : "provide category id",
                error : true,
                success : false
            })
        }
        const limit = Math.min(100, Math.max(1, parseInt(request.body?.limit) || 15))
        const query = { category : { $in : ids }, publish : { $ne : false } }
        const [product, total] = await Promise.all([
            ProductModel.find(query).sort({ createdAt: -1 }).limit(limit).lean(),
            ProductModel.countDocuments(query),
        ])

        return response.json({
            message : "category product list",
            data : product,
            total,
            error : false,
            success : true
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const getProductByCategoryAndSubCategory  = async(request,response)=>{
    try {
        const { categoryId, subCategoryId } = request.body
        let { page, limit } = request.body

        const isValidId = (id) => id && id !== 'undefined' && id !== 'null' && /^[a-f\d]{24}$/i.test(id)

        if(!isValidId(categoryId) || !isValidId(subCategoryId)){
            return response.status(200).json({
                message : 'Category not found',
                data : [],
                totalCount : 0,
                page : 1,
                limit : 10,
                success : true,
                error : false
            })
        }

        page = Math.max(1, parseInt(page, 10) || 1)
        limit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10))

        const query = {
            category : { $in :categoryId  },
            subCategory : { $in : subCategoryId },
            publish : { $ne : false }
        }

        const skip = (page - 1) * limit

        const [data,dataCount] = await Promise.all([
            ProductModel.find(query).sort({createdAt : -1 }).skip(skip).limit(limit).lean(),
            ProductModel.countDocuments(query)
        ])

        return response.json({
            message : "Product list",
            data : data,
            totalCount : dataCount,
            page : page,
            limit : limit,
            success : true,
            error : false
        })

    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const getProductDetails = async(request,response)=>{
    try {
        const { productId } = request.body

        if (!/^[a-f\d]{24}$/i.test(productId || '')) {
            return response.status(404).json({
                message : "Product not found",
                data : null,
                error : true,
                success : false
            })
        }

        const product = await ProductModel.findOne({ _id : productId, publish : { $ne : false } }).populate('category subCategory')

        if (!product) {
            return response.status(404).json({
                message : "Product not found",
                data : null,
                error : true,
                success : false
            })
        }

        return response.json({
            message : "product details",
            data : product,
            error : false,
            success : true
        })

    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

//update product
export const updateProductDetails = async(request,response)=>{
    try {
        const { _id } = request.body || {}
        if(!isObjectId(String(_id || ''))){
            return badRequest(response, "provide valid product _id")
        }
        const { fields, error } = productFields(request.body || {}, { partial: true })
        if (error) return badRequest(response, error)
        if (!Object.keys(fields).length) return badRequest(response, "Nothing to update")
        const refError = await categoryRefsExist(fields)
        if (refError) return badRequest(response, refError)

        const oldProduct = fields.stock !== undefined
            ? await ProductModel.findById(_id).select('stock publish').lean() : null
        const updateProduct = await ProductModel.updateOne({ _id : _id }, fields)
        if (!updateProduct.matchedCount) {
            return response.status(404).json({ message: "Product not found", error: true, success: false })
        }
        audit(request, 'product.update', 'product', String(_id),
            `Updated product ${fields.name || _id}`, { fields: Object.keys(fields) })

        if (oldProduct && fields.stock > 0 && (oldProduct.stock === 0 || oldProduct.stock === null) &&
            fields.publish !== false && oldProduct.publish !== false) {
            try {
                const product = await ProductModel.findById(_id).select('name').lean()
                const { notifyBackInStockSubscribers } = await import('./marketing.controller.js')
                notifyBackInStockSubscribers(_id, product?.name || 'Product').catch(() => {})
            } catch {}
        }

        return response.json({
            message : "updated successfully",
            data : updateProduct,
            error : false,
            success : true
        })
    } catch (error) {
        return response.status(500).json({ message : "Unable to update product", error : true, success : false })
    }
}

//delete product
export const deleteProductDetails = async(request,response)=>{
    try {
        const { _id } = request.body || {}
        if(!isObjectId(String(_id || ''))){
            return badRequest(response, "provide valid _id")
        }
        const deleteProduct = await ProductModel.deleteOne({_id : _id })
        if (!deleteProduct.deletedCount) {
            return response.status(404).json({ message: "Product not found", error: true, success: false })
        }
        audit(request, 'product.delete', 'product', String(_id), 'Deleted product', {})

        return response.json({
            message : "Delete successfully",
            error : false,
            success : true,
            data : deleteProduct
        })
    } catch (error) {
        return response.status(500).json({ message : "Unable to delete product", error : true, success : false })
    }
}

//search product
export const searchProduct = async(request,response)=>{
    try {
        let { search, page , limit } = request.body || {}
        page = Math.min(10000, Math.max(1, parseInt(page, 10) || 1))
        limit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10))

        const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const tokens = String(search || '').slice(0, 200).trim().split(/\s+/).filter(Boolean).slice(0, 10)
        let query = { publish : { $ne : false } }

        if (tokens.length) {
            const tokenRegexes = tokens.map(token => new RegExp(escapeRegex(token), 'i'))
            const [matchingCategories, matchingSubCategories] = await Promise.all([
                CategoryModel.find({ name : { $in : tokenRegexes } }).select('_id').lean(),
                SubCategoryModel.find({ name : { $in : tokenRegexes } }).select('_id').lean(),
            ])
            query = {
                publish : { $ne : false },
                $and : tokens.map(token => {
                    const regex = new RegExp(escapeRegex(token), 'i')
                    return {
                        $or : [
                            { name : regex },
                            { description : regex },
                            { unit : regex },
                            { category : { $in : matchingCategories.map(c => c._id) } },
                            { subCategory : { $in : matchingSubCategories.map(c => c._id) } },
                        ]
                    }
                })
            }
        }

        const skip = ( page - 1) * limit

        const [data,dataCount] = await Promise.all([
            ProductModel.find(query).sort({ createdAt  : -1 }).skip(skip).limit(limit).populate('category subCategory').lean(),
            ProductModel.countDocuments(query)
        ])

        return response.json({
            message : "Product data",
            error : false,
            success : true,
            data : data,
            totalCount :dataCount,
            totalPage : Math.ceil(dataCount/limit),
            page : page,
            limit : limit 
        })


    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const bulkImportProductController = async (request, response) => {
    try {
        const { products } = request.body
        if (!products || !Array.isArray(products) || products.length === 0) {
            return response.status(400).json({ message: 'No products provided', error: true, success: false })
        }
        if (products.length > 500) {
            return response.status(400).json({ message: 'Max 500 products per import', error: true, success: false })
        }

        const [allCategories, allSubCategories] = await Promise.all([
            CategoryModel.find({}, 'name _id').lean(),
            SubCategoryModel.find({}, 'name _id').lean()
        ])

        const catMap = {}
        allCategories.forEach(c => { catMap[c.name.toLowerCase().trim()] = c._id })
        const subCatMap = {}
        allSubCategories.forEach(s => { subCatMap[s.name.toLowerCase().trim()] = s._id })

        const succeeded = []
        const failed = []

        for (let i = 0; i < products.length; i++) {
            const row = products[i]
            const rowNum = i + 2
            try {
                if (!row.name || !row.price || !row.unit || !row.description) {
                    failed.push({ row: rowNum, name: row.name || '(empty)', reason: 'Missing required fields: name, price, unit, description' })
                    continue
                }
                const price = parseFloat(row.price)
                if (!Number.isFinite(price) || price <= 0 || price > 10000000) {
                    failed.push({ row: rowNum, name: row.name, reason: 'Invalid price' })
                    continue
                }
                const discount = row.discount === undefined || row.discount === '' ? 0 : parseFloat(row.discount)
                if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
                    failed.push({ row: rowNum, name: row.name, reason: 'Discount must be between 0 and 100' })
                    continue
                }
                const stock = row.stock === undefined || row.stock === '' ? null : Number(row.stock)
                if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 1000000)) {
                    failed.push({ row: rowNum, name: row.name, reason: 'Stock must be a whole number of zero or more' })
                    continue
                }
                const categoryIds = []
                if (row.category) {
                    row.category.split('|').map(n => n.trim().toLowerCase()).forEach(n => { if (catMap[n]) categoryIds.push(catMap[n]) })
                }
                const subCategoryIds = []
                if (row.subCategory) {
                    row.subCategory.split('|').map(n => n.trim().toLowerCase()).forEach(n => { if (subCatMap[n]) subCategoryIds.push(subCatMap[n]) })
                }
                const images = row.image ? String(row.image).split('|').map(u => u.trim()).filter(Boolean).slice(0, 20) : []
                if (images.some(url => !isHttpsOrInternal(url))) {
                    failed.push({ row: rowNum, name: row.name, reason: 'Images must be https URLs' })
                    continue
                }

                const product = await ProductModel.create({
                    name: String(row.name).trim().slice(0, 200),
                    price,
                    discount,
                    stock,
                    unit: String(row.unit).trim().slice(0, 60),
                    description: String(row.description).trim().slice(0, 10000),
                    category: categoryIds,
                    subCategory: subCategoryIds,
                    image: images,
                    publish: row.publish === 'false' ? false : true,
                })
                succeeded.push({ row: rowNum, name: row.name, id: product._id })
            } catch (err) {
                failed.push({ row: rowNum, name: row.name || '(empty)', reason: err.message })
            }
        }

        audit(request, 'product.bulk_import', 'product', '',
            `Bulk import: ${succeeded.length} created, ${failed.length} failed`,
            { succeeded: succeeded.length, failed: failed.length })
        return response.json({
            message: `Import complete: ${succeeded.length} created, ${failed.length} failed`,
            data: { succeeded: succeeded.length, failed: failed.length, failedRows: failed },
            error: false,
            success: true
        })
    } catch (error) {
        return response.status(500).json({ message: error.message || error, error: true, success: false })
    }
}

export const getRecommendations = async (req, res) => {
    try {
        const { productId } = req.params
        if (!isObjectId(String(productId || ''))) return res.status(404).json({ message: 'Product not found', error: true, success: false })
        const limit = Math.min(24, Math.max(1, parseInt(req.query.limit) || 8))

        const product = await ProductModel.findById(productId).select('category subCategory').lean()
        if (!product) return res.status(404).json({ message: 'Product not found', error: true, success: false })

        const categoryIds = product.category || []
        const subCategoryIds = product.subCategory || []

        let products = []
        if (subCategoryIds.length) {
            products = await ProductModel.find({
                _id: { $ne: productId },
                publish: true,
                stock: { $gt: 0 },
                subCategory: { $in: subCategoryIds }
            }).select('name image price discount category subCategory avgRating reviewCount stock').sort({ avgRating: -1, reviewCount: -1 }).limit(limit).lean()
        }

        if (products.length < limit && categoryIds.length) {
            const existingIds = products.map(p => p._id)
            const more = await ProductModel.find({
                _id: { $ne: productId, $nin: existingIds },
                publish: true,
                stock: { $gt: 0 },
                category: { $in: categoryIds }
            }).select('name image price discount category subCategory avgRating reviewCount stock').sort({ avgRating: -1 }).limit(limit - products.length).lean()
            products = [...products, ...more]
        }

        return res.json({ data: products, error: false, success: true })
    } catch (e) {
        return res.status(500).json({ message: e.message, error: true, success: false })
    }
}
