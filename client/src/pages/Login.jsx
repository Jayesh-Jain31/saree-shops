import React, { useState } from 'react'
import { FaRegEyeSlash } from "react-icons/fa6";
import { FaRegEye } from "react-icons/fa6";
import toast from 'react-hot-toast';
import Axios from '../utils/Axios';
import SummaryApi from '../common/SummaryApi';
import AxiosToastError from '../utils/AxiosToastError';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import fetchUserDetails from '../utils/fetchUserDetails';
import { useDispatch } from 'react-redux';
import { setUserDetails } from '../store/userSlice';
import { GoogleLogin } from '@react-oauth/google';

const Login = () => {
    const [data, setData] = useState({
        email: "",
        password: "",
    })
    const [showPassword, setShowPassword] = useState(false)
    const [agreedToTerms, setAgreedToTerms] = useState(false)
    const navigate = useNavigate()
    const [searchParams] = useSearchParams()
    const requestedReturn = searchParams.get('return') || '/'
    const returnTo = requestedReturn.startsWith('/') && !requestedReturn.startsWith('//') && !requestedReturn.includes('\\') ? requestedReturn : '/'
    const dispatch = useDispatch()

    const handleChange = (e) => {
        const { name, value } = e.target
        setData((preve) => ({ ...preve, [name]: value }))
    }

    const valideValue = Object.values(data).every(el => el) && agreedToTerms

    const handleSubmit = async(e)=>{
        e.preventDefault()
        try {
            const response = await Axios({
                ...SummaryApi.login,
                data : data
            })
            
            if(response.data.error){
                toast.error(response.data.message)
            }

            if(response.data.success){
                toast.success(response.data.message)
                localStorage.setItem('accesstoken',response.data.data.accesstoken)
                localStorage.setItem('refreshToken',response.data.data.refreshToken)

                const userDetails = await fetchUserDetails()
                dispatch(setUserDetails(userDetails.data))

                setData({ email : "", password : "" })
                navigate(returnTo)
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
                toast.success("Login successful")
                localStorage.setItem('accesstoken', response.data.data.accesstoken)
                localStorage.setItem('refreshToken', response.data.data.refreshToken)

                const details = await fetchUserDetails()
                dispatch(setUserDetails(details.data))
                navigate(returnTo)
            } else {
                toast.error(response.data.message)
            }
        } catch (error) {
            AxiosToastError(error)
        }
    }

    return (
        <section className='ak-page w-full px-4 py-10 sm:py-16'>
            <div className='ak-card w-full max-w-lg mx-auto p-7 sm:p-10'><p className='ak-eyebrow'>Akshara Collection</p><h1 className='font-serif text-4xl font-semibold text-stone-950 mt-2'>Welcome back</h1><p className='text-sm text-stone-500 mt-2'>Login to manage your bag, orders and wishlist.</p>

                <form className='grid gap-4 py-4' onSubmit={handleSubmit}>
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
                        <Link to={"/forgot-password"} className='block ml-auto hover:text-rose-800'>Forgot password ?</Link>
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
                            {' and '}
                            <Link to='/page/privacy-policy' target='_blank' className='text-rose-800 font-semibold underline hover:text-rose-950'>Privacy Policy</Link>
                        </label>
                    </div>
                    <button disabled={!valideValue} className={`ak-btn-primary w-full py-3.5 my-3 tracking-wide ${valideValue ? "" : "opacity-50"}`}>Login</button>
                </form>

                <div className='flex items-center gap-3 my-2'>
                    <div className='flex-1 h-px bg-gray-200'></div>
                    <span className='text-gray-400 text-sm'>OR</span>
                    <div className='flex-1 h-px bg-gray-200'></div>
                </div>

                <div className='flex justify-center mt-3'>
                    <GoogleLogin
                        onSuccess={handleGoogleSuccess}
                        onError={() => toast.error("Google login failed. Please try again.")}
                        width="380"
                        text="signin_with"
                        shape="rectangular"
                        logo_alignment="center"
                    />
                </div>

                <p className='mt-5'>
                    Don't have account? <Link to={"/register"} className='font-semibold text-rose-800 hover:text-rose-950'>Register</Link>
                </p>
            </div>
        </section>
    )
}

export default Login
