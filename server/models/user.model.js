import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    name : {
        type : String,
        required : [true,"Provide name"]
    },
    email : {
        type : String,
        required : [true, "provide email"],
        unique : true
    },
    password : {
        type : String,
        default : null
    },
    googleId : {
        type : String,
        default : null
    },
    avatar : {
        type : String,
        default : ""
    },
    mobile : {
        type : Number,
        default : null
    },
    refresh_token : {
        type : String,
        default : ""
    },
    verify_email : {
        type : Boolean,
        default : false
    },
    last_login_date : {
        type : Date,
        default : ""
    },
    status : {
        type : String,
        enum : ["Active","Inactive","Suspended"],
        default : "Active"
    },
    address_details : [
        {
            type : mongoose.Schema.ObjectId,
            ref : 'address'
        }
    ],
    shopping_cart : [
        {
            type : mongoose.Schema.ObjectId,
            ref : 'cartProduct'
        }
    ],
    orderHistory : [
        {
            type : mongoose.Schema.ObjectId,
            ref : 'order'
        }
    ],
    forgot_password_otp : {
        type : String,
        default : null
    },
    forgot_password_expiry : {
        type : Date,
        default : null
    },
    forgot_password_attempts : { type: Number, default: 0 },
    forgot_password_last_sent_at : { type: Date, default: null },
    email_verify_token_hash : { type: String, default: '' },
    email_verify_expiry : { type: Date, default: null },
    role : {
        type : String,
        enum : ['ADMIN',"USER"],
        default : "USER"
    },
    codRestricted : {
        type : Boolean,
        default : false
    },
    // Set by fraud review (fraud.controller). Previously the fraud controller
    // wrote this field but it was not in the schema, so Mongoose silently
    // stripped it and "blocked" customers could still place COD orders.
    isFraudBlocked : {
        type : Boolean,
        default : false
    },
    fraudBlockedAt : {
        type : Date,
        default : null
    },
    fraudBlockReason : {
        type : String,
        default : "",
        maxlength : 500
    },
    referralCode : {
        type : String,
        default : null,
        unique : true,
        sparse : true
    },
    referredBy : {
        type : mongoose.Schema.ObjectId,
        ref : 'User',
        default : null
    },
    referralRewardGiven : {
        type : Boolean,
        default : false
    }
},{
    timestamps : true
})

userSchema.index({ role: 1, status: 1 })
userSchema.index({ mobile: 1 })
userSchema.index({ isFraudBlocked: 1 })

const UserModel = mongoose.model("User",userSchema)

export default UserModel
