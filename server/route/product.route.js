import { Router } from 'express'
import auth from '../middleware/auth.js'
import { createProductController, deleteProductDetails, getHomepageProducts, getProductByCategory, getProductByCategoryAndSubCategory, getProductController, getProductDetails, searchProduct, updateProductDetails, bulkImportProductController, getRecommendations } from '../controllers/product.controller.js'
import { generateAiModelImage } from '../controllers/aiModelImage.controller.js'
import { admin } from '../middleware/Admin.js'

const productRouter = Router()

productRouter.post("/create",auth,admin,createProductController)
productRouter.get('/get', getProductController)
productRouter.get('/homepage', getHomepageProducts)
productRouter.post("/get-product-by-category",getProductByCategory)
productRouter.post('/get-pruduct-by-category-and-subcategory',getProductByCategoryAndSubCategory)
productRouter.post('/get-product-details',getProductDetails)

//update product
productRouter.put('/update-product-details',auth,admin,updateProductDetails)

//delete product
productRouter.delete('/delete-product',auth,admin,deleteProductDetails)

//search product
productRouter.post('/search-product',searchProduct)

//bulk import
productRouter.post('/bulk-import',auth,admin,bulkImportProductController)

// recommendations
productRouter.get('/recommendations/:productId', getRecommendations)

// AI model image generation
productRouter.post('/ai-model-image', auth, admin, generateAiModelImage)

export default productRouter
