import AddressModel from "../models/address.model.js";
import UserModel from "../models/user.model.js"; 

export const addAddressController = async(request,response)=>{
    try {
        const userId = request.userId // middleware
        const { name, address_line , city, state, pincode, country,mobile } = request.body
        if (!String(address_line || '').trim() || !String(city || '').trim() || !String(state || '').trim()
            || !/^[1-9]\d{5}$/.test(String(pincode || '').trim())
            || (mobile && !/^[6-9]\d{9}$/.test(String(mobile).replace(/\D/g, '').slice(-10)))) {
            return response.status(400).json({ message: "Please provide a complete address with a valid 6-digit pincode and mobile number", error: true, success: false })
        }

        const createAddress = new AddressModel({
            name : String(name || '').trim().slice(0,100),
            address_line,
            city,
            state,
            country,
            pincode,
            mobile,
            userId : userId 
        })
        const saveAddress = await createAddress.save()

        const addUserAddressId = await UserModel.findByIdAndUpdate(userId,{
            $push : {
                address_details : saveAddress._id
            }
        })

        return response.json({
            message : "Address Created Successfully",
            error : false,
            success : true,
            data : saveAddress
        })

    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const getAddressController = async(request,response)=>{
    try {
        const userId = request.userId // middleware auth

        const data = await AddressModel.find({ userId : userId, status : { $ne : false } }).sort({ createdAt : -1})

        return response.json({
            data : data,
            message : "List of address",
            error : false,
            success : true
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error ,
            error : true,
            success : false
        })
    }
}

export const updateAddressController = async(request,response)=>{
    try {
        const userId = request.userId // middleware auth 
        const { _id, name, address_line,city,state,country,pincode, mobile } = request.body 

        if ((pincode !== undefined && !/^[1-9]\d{5}$/.test(String(pincode).trim()))
            || (mobile && !/^[6-9]\d{9}$/.test(String(mobile).replace(/\D/g, '').slice(-10)))) {
            return response.status(400).json({ message: "Please provide a valid 6-digit pincode and mobile number", error: true, success: false })
        }
        const updateAddress = await AddressModel.updateOne({ _id : _id, userId : userId },{
            ...(name !== undefined ? { name : String(name || '').trim().slice(0,100) } : {}),
            address_line,
            city,
            state,
            country,
            mobile,
            pincode
        })

        if (!updateAddress.matchedCount) {
            return response.status(404).json({ message: "Address not found", error: true, success: false })
        }
        return response.json({
            message : "Address Updated",
            error : false,
            success : true,
            data : updateAddress
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const deleteAddresscontroller = async(request,response)=>{
    try {
        const userId = request.userId // auth middleware    
        const { _id } = request.body 

        const disableAddress = await AddressModel.updateOne({ _id : _id, userId},{
            status : false
        })

        if (!disableAddress.matchedCount) {
            return response.status(404).json({ message: "Address not found", error: true, success: false })
        }
        return response.json({
            message : "Address remove",
            error : false,
            success : true,
            data : disableAddress
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

