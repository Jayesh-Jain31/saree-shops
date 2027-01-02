import React, { useState } from 'react'
import { FaRegEyeSlash } from "react-icons/fa6";
import { FaRegEye } from "react-icons/fa6";
import toast from 'react-hot-toast';
import Axios from '../utils/Axios';
import SummaryApi from '../common/SummaryApi';
import AxiosToastError from '../utils/AxiosToastError';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { GoogleLogin } from '@react-oauth/google';
import fetchUserDetails from '../utils/fetchUserDetails';
import { setUserDetails } from '../store/userSlice';

const Register = () => {
    const siteName = useSelector(state => state.site.name)
    const [searchParams] = useSearchParams()
    const refCode = searchParams.get('ref') || ''
    const [data, setData] = useState({
        name: "",
        email: "",
        password: "",
        confirmPassword: ""
    })
    const [showPassword, setShowPassword] = useState(false)
    const [showConfirmPassword, setShowConfirmPassword] = useState(false)
    const [agreedToTerms, setAgreedToTerms] = useState(false)
    const navigate = useNavigate()
    const dispatch = useDispatch()

    const handleChange = (e) => {
        const { name, value } = e.target
        setData((preve) => ({ ...preve, [name]: value }))
    }

    const valideValue = Object.values(data).every(el => el) && agreedToTerms

    const handleSubmit = async(e)=>{
        e.preventDefault()

        if(data.password !== data.confirmPassword){
            toast.error("password and confirm password must be same")
            return
        }

        try {
            const response = await Axios({
                ...SummaryApi.register,
                data : { ...data, referralCode: refCode }
            })

            if(response.data.error){
                toast.error(response.data.message)
            }

            if(response.data.success){
                toast.success(response.data.message)
                setData({ name : "", email : "", password : "", confirmPassword : "" })
                navigate("/login")
            }
        } catch (error) {
            AxiosToastError(error)
        }
    }

    const handleGoogleSuccess = async (credentialResponse) => {
        try {
            const response = await Axios({
                ...SummaryApi.googleLogin,
                data: { credential: credentialResponse.credential }
            })

            if (response.data.success) {
                toast.success("Account created & logged in!")
                localStorage.setItem('accesstoken', response.data.data.accesstoken)
                localStorage.setItem('refreshToken', response.data.data.refreshToken)

                const details = await fetchUserDetails()
                dispatch(setUserDetails(details.data))
                navigate("/")
            } else {
                toast.error(response.data.message)
            }
        } catch (error) {
            AxiosToastError(error)
        }
    }

    return (
        <section className='ak-page w-full px-4 py-10 sm:py-16'>
            <div className='ak-card w-full min-w-0 max-w-lg mx-auto p-5 sm:p-10'><p className='ak-eyebrow'>Akshara Collection</p><h1 className='font-serif text-4xl font-semibold text-stone-950 mt-2'>Join Akshara Collection</h1><p className='text-sm text-stone-500 mt-2'>Create your account for faster checkout and order updates.</p>

                <form className='grid gap-4 mt-6' onSubmit={handleSubmit}>
                    <div className='grid gap-1'>
                        <label htmlFor='name'>Name :</label>
                        <input
                            type='text'
                            id='name'
                            autoFocus
                            className='ak-input'
                            name='name'
                            value={data.name}
                            onChange={handleChange}
                            placeholder='Enter your name'
                        />
                    </div>
                    <div className='grid gap-1'>
                        <label htmlFor='email'>Email :</label>
                        <input
                            type='email'
                            id='email'
                            className='ak-input'
                            name='email'
                            value={data.email}
                            onChange={handleChange}
                            placeholder='Enter your email'
                        />
                    </div>
                    <div className='grid gap-1'>
                        <label htmlFor='password'>Password :</label>
                        <div className='ak-input flex items-center gap-2'>
                            <input
                                type={showPassword ? "text" : "password"}
                                id='password'
                                className='w-full outline-none bg-transparent'
                                name='password'
                                value={data.password}
                                onChange={handleChange}
                                placeholder='Enter your password'
                            />
                            <div onClick={() => setShowPassword(preve => !preve)} className='cursor-pointer'>
                                {showPassword ? <FaRegEye /> : <FaRegEyeSlash />}
                            </div>
                        </div>
                    </div>
                    <div className='grid gap-1'>
                        <label htmlFor='confirmPassword'>Confirm Password :</label>
                        <div className='ak-input flex items-center gap-2'>
                            <input
                                type={showConfirmPassword ? "text" : "password"}
                                id='confirmPassword'
                                className='w-full outline-none bg-transparent'
                                name='confirmPassword'
                                value={data.confirmPassword}
                                onChange={handleChange}
                                placeholder='Enter your confirm password'
                            />
                            <div onClick={() => setShowConfirmPassword(preve => !preve)} className='cursor-pointer'>
                                {showConfirmPassword ? <FaRegEye /> : <FaRegEyeSlash />}
                            </div>
                        </div>
                    </div>

                    <div className='flex items-start gap-2 mt-1'>
                        <input
                            type='checkbox'
                            id='terms'
                            checked={agreedToTerms}
                            onChange={e => setAgreedToTerms(e.target.checked)}
                            className='mt-1 accent-rose-800 cursor-pointer'
                        />
                        <label htmlFor='terms' className='text-sm text-gray-600 cursor-pointer'>
                            I agree to the{' '}
                            <Link to='/page/terms' target='_blank' className='text-rose-800 font-semibold underline hover:text-rose-950'>Terms & Conditions</Link>
                            {', '}
                            <Link to='/page/privacy-policy' target='_blank' className='text-rose-800 font-semibold underline hover:text-rose-950'>Privacy Policy</Link>
                            {' and '}
                            <Link to='/page/refund-policy' target='_blank' className='text-rose-800 font-semibold underline hover:text-rose-950'>Refund Policy</Link>
                        </label>
                    </div>
                    <button disabled={!valideValue} className={`ak-btn-primary w-full py-3.5 my-3 tracking-wide ${valideValue ? "" : "opacity-50"}`}>Register</button>
                </form>

                <div className='flex items-center gap-3 my-2'>
                    <div className='flex-1 h-px bg-gray-200'></div>
                    <span className='text-gray-400 text-sm'>OR</span>
                    <div className='flex-1 h-px bg-gray-200'></div>
                </div>

                <div className='flex max-w-full justify-center overflow-hidden mt-3'>
                    {import.meta.env.VITE_GOOGLE_CLIENT_ID ? (
                    <GoogleLogin
                        onSuccess={handleGoogleSuccess}
                        onError={() => toast.error("Google sign-up could not open. Please register with email and password.")}
                        width="300"
                        text="signup_with"
                        shape="rectangular"
                        logo_alignment="center"
                    />
                    ) : (
                        <p className='text-sm text-gray-500 text-center'>Google login is not set up yet. Please use email and password.</p>
                    )}
                </div>

                <p className='mt-5'>
                    Already have account ? <Link to={"/login"} className='font-semibold text-rose-800 hover:text-rose-950'>Login</Link>
                </p>
            </div>
        </section>
    )
}

export default Register
