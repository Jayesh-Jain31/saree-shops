import CartProductModel from "../models/cartproduct.model.js";
import UserModel from "../models/user.model.js";
import ProductModel from "../models/product.model.js";
import { cleanString, isObjectId, money } from "../utils/security.js";
import { computeBundleOffers, offerPrice } from "../utils/checkoutPricing.js";

export const addToCartItemController = async(request,response)=>{
    try {
        const  userId = request.userId
        const productId = String(request.body?.productId || '')
        const variant = request.body?.variant && typeof request.body.variant === 'object' && !Array.isArray(request.body.variant) ? request.body.variant : null

        if(!isObjectId(productId)){
            return response.status(402).json({
                message : "Provide productId",
                error : true,
                success : false
            })
        }

        // Build variant match query: same product + same variant name (or no variant)
        const variantName = cleanString(variant?.name, 100) || null
        const matchQuery = {
            userId : userId,
            productId : productId,
            'variant.name': variantName || { $in: [null, ''] }
        }

        const checkItemCart = await CartProductModel.findOne(matchQuery)

        if(checkItemCart){
            return response.status(400).json({
                message : "Item already in cart"
            })
        }

        // Check stock: use variant stock if variant selected, else product stock
        const product = await ProductModel.findOne({ _id: productId, publish: { $ne: false } })
        if (!product) {
            return response.status(404).json({
                message : "Product not found",
                error : true,
                success : false
            })
        }

        let stockToCheck = product.stock
        let matchedVariant = null
        if (variantName) {
            matchedVariant = (product.variants || []).find(v => v.name === variantName) || null
            if (!matchedVariant) {
                return response.status(400).json({ message: 'Selected variant is not available', error: true, success: false })
            }
            if (matchedVariant.stock !== undefined && matchedVariant.stock !== null) stockToCheck = matchedVariant.stock
        }

        if (stockToCheck <= 0) {
            return response.status(400).json({
                message : "Product is out of stock",
                error : true,
                success : false
            })
        }

        const cartItem = new CartProductModel({
            quantity : 1,
            userId : userId,
            productId : productId,
            variant: matchedVariant ? {
                name: matchedVariant.name || '',
                price: matchedVariant.price ?? null,
                image: matchedVariant.image || ''
            } : null
        })
        const save = await cartItem.save()

        const updateCartUser = await UserModel.updateOne({ _id : userId},{
            $push : {
                shopping_cart : productId
            }
        })

        return response.json({
            data : save,
            message : "Item add successfully",
            error : false,
            success : true
        })


    } catch (error) {
        return response.status(500).json({
            message : 'Unable to update your bag',
            error : true,
            success : false
        })
    }
}

export const getCartItemController = async(request,response)=>{
    try {
        const userId = request.userId

        const cartItem =  await CartProductModel.find({
            userId : userId
        }).populate('productId').lean()

        const pricedItems = cartItem
            .filter(item => item.productId)
            .map(item => ({
                productId: item.productId._id,
                variant: { name: item.variant?.name || '' },
                quantity: item.quantity || 1,
                offerPrice: offerPrice(item.variant?.price ?? item.productId.price, item.productId.discount),
                isFreeGift: false,
            }))
        const subTotalAmt = money(pricedItems.reduce((sum, item) => sum + item.offerPrice * item.quantity, 0))
        const { bundleDiscount, bundleOffers } = await computeBundleOffers(pricedItems)

        return response.json({
            data : cartItem,
            subTotalAmt,
            bundleDiscount,
            bundleOffers,
            totalAmt: money(Math.max(0, subTotalAmt - bundleDiscount)),
            error : false,
            success : true
        })

    } catch (error) {
        return response.status(500).json({
            message : 'Unable to update your bag',
            error : true,
            success : false
        })
    }
}

export const updateCartItemQtyController = async(request,response)=>{
    try {
        const userId = request.userId
        const _id = String(request.body?._id || '')
        const qty = Number(request.body?.qty)

        if(!isObjectId(_id) || !Number.isInteger(qty) || qty < 1 || qty > 20){
            return response.status(400).json({
                message : "provide _id, qty"
            })
        }

        // Validate qty against available stock (variant-aware)
        const cartItemDoc = await CartProductModel.findOne({ _id, userId }).populate('productId')
        if (cartItemDoc && cartItemDoc.productId) {
            const product = cartItemDoc.productId
            let maxStock = product.stock ?? Infinity
            if (cartItemDoc.variant?.name && product.variants && product.variants.length > 0) {
                const matchedVariant = product.variants.find(v => v.name === cartItemDoc.variant.name)
                if (matchedVariant && matchedVariant.stock !== undefined && matchedVariant.stock !== null) {
                    maxStock = matchedVariant.stock
                }
            }
            if (qty > maxStock) {
                return response.status(400).json({
                    message : `Only ${maxStock} item(s) available in stock`,
                    error : true,
                    success : false
                })
            }
        }

        const updateCartitem = await CartProductModel.updateOne({
            _id : _id,
            userId : userId
        },{
            quantity : qty
        })

        return response.json({
            message : "Update cart",
            success : true,
            error : false,
            data : updateCartitem
        })

    } catch (error) {
        return response.status(500).json({
            message : 'Unable to update your bag',
            error : true,
            success : false
        })
    }
}

export const deleteCartItemQtyController = async(request,response)=>{
    try {
      const userId = request.userId
      const { _id } = request.body

      if(!_id){
        return response.status(400).json({
            message : "Provide _id",
            error : true,
            success : false
        })
      }

      const deleteCartItem  = await CartProductModel.deleteOne({_id : _id, userId : userId })

      return response.json({
        message : "Item remove",
        error : false,
        success : true,
        data : deleteCartItem
      })

    } catch (error) {
        return response.status(500).json({
            message : 'Unable to update your bag',
            error : true,
            success : false
        })
    }
}
