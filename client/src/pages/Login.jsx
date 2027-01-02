import React, { useState } from 'react'
import { FaRegEyeSlash } from "react-icons/fa6";
import { FaRegEye } from "react-icons/fa6";
import toast from 'react-hot-toast';
import Axios from '../utils/Axios';
import SummaryApi from '../common/SummaryApi';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import fetchUserDetails from '../utils/fetchUserDetails';
import { useDispatch } from 'react-redux';
import { setUserDetails } from '../store/userSlice';
import { GoogleLogin } from '@react-oauth/google';

const loginErrorMessage = (error, fallback = 'Login failed. Please try again.') => {
    if (error?.response?.status === 429) {
        return error.response?.data?.message || 'Too many login attempts. Please wait a few minutes and try again.'
    }
    if (!error?.response && error?.request) {
        return 'Could not reach the store. Check your internet connection and try again.'
    }
    return error?.response?.data?.message || error?.message || fallback
}

const Login = () => {
    const [data, setData] = useState({
        email: "",
        password: "",
    })
    const [showPassword, setShowPassword] = useState(false)
    const [agreedToTerms, setAgreedToTerms] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [formError, setFormError] = useState('')
    const navigate = useNavigate()
    const [searchParams] = useSearchParams()
    const requestedReturn = searchParams.get('return') || '/'
    const returnTo = requestedReturn.startsWith('/') && !requestedReturn.startsWith('//') && !requestedReturn.includes('\\') ? requestedReturn : '/'
    const dispatch = useDispatch()

    const handleChange = (e) => {
        const { name, value } = e.target
        setFormError('')
        setData((preve) => ({ ...preve, [name]: value }))
    }

    const valideValue = Object.values(data).every(el => el) && agreedToTerms && !submitting

    // Shared completion for password and Google login. Tokens are only kept
    // once the profile has loaded successfully; otherwise the half-finished
    // session is cleared and a clear inline error is shown instead of
    // navigating with an undefined user.
    const completeLogin = async (responseData, successMessage) => {
        const accesstoken = responseData?.data?.accesstoken
        const refreshToken = responseData?.data?.refreshToken
        if (!responseData?.success || !accesstoken || !refreshToken) {
            throw new Error(responseData?.message || 'Login failed. Please try again.')
        }

        localStorage.setItem('accesstoken', accesstoken)
        localStorage.setItem('refreshToken', refreshToken)

        const clearFailedSession = async () => {
            // Also clear the httpOnly cookies / server refresh token set by
            // the login response, not just localStorage, so a failed profile
            // load cannot silently resurrect as a logged-in session.
            try { await Axios({ ...SummaryApi.logout }) } catch { /* best effort */ }
            localStorage.removeItem('accesstoken')
            localStorage.removeItem('refreshToken')
        }

        let userDetails = null
        try {
            userDetails = await fetchUserDetails()
        } catch (error) {
            await clearFailedSession()
            throw new Error(loginErrorMessage(error, 'Login succeeded, but your profile could not be loaded. Please try again.'))
        }

        if (!userDetails?.data?._id) {
            await clearFailedSession()
            throw new Error('Login succeeded, but your profile could not be loaded. Please try again.')
        }

        dispatch(setUserDetails(userDetails.data))
        toast.success(successMessage || responseData.message || 'Login successful')
        setData({ email: "", password: "" })
        navigate(returnTo)
    }

    const handleSubmit = async (e) => {
        e.preventDefault()
        if (submitting) return
        setSubmitting(true)
        setFormError('')
        try {
            const response = await Axios({
                ...SummaryApi.login,
                data: {
                    email: data.email.trim().toLowerCase(),
                    password: data.password,
                }
            })
            await completeLogin(response.data)
        } catch (error) {
            setFormError(loginErrorMessage(error, 'Invalid email or password. Please try again.'))
        } finally {
            setSubmitting(false)
        }
    }

    const handleGoogleSuccess = async (credentialResponse) => {
        if (submitting) return
        setSubmitting(true)
        setFormError('')
        try {
            const response = await Axios({
                ...SummaryApi.googleLogin,
                data: { credential: credentialResponse?.credential }
            })
            await completeLogin(response.data, 'Login successful')
        } catch (error) {
            setFormError(loginErrorMessage(error, 'Google login failed. Please try again.'))
        } finally {
            setSubmitting(false)
        }
    }

    const handleGoogleError = () => {
        if (!submitting) setFormError('Google login could not open. Please try again, or login with email and password below.')
    }

    return (
        <section className='ak-page w-full px-4 py-10 sm:py-16'>
            <div className='ak-card w-full min-w-0 max-w-lg mx-auto p-5 sm:p-10'><p className='ak-eyebrow'>Akshara Collection</p><h1 className='font-serif text-4xl font-semibold text-stone-950 mt-2'>Welcome back</h1><p className='text-sm text-stone-500 mt-2'>Login to manage your bag, orders and wishlist.</p>

                <form className='grid gap-4 py-4' onSubmit={handleSubmit} noValidate>
                    {formError && (
                        <div id='login-error' role='alert' className='rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800'>
                            {formError}
                        </div>
                    )}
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
                            autoComplete='email'
                            disabled={submitting}
                            aria-invalid={!!formError}
                            aria-describedby={formError ? 'login-error' : undefined}
                        />
                    </div>
                    <div className='grid gap-1'>
                        <label htmlFor='password'>Password :</label>
                        <div className='ak-input flex items-center gap-2'>
                            <input
                                type={showPassword ? "text" : "password"}
                                id='password'
                                className='w-full min-w-0 outline-none bg-transparent'
                                name='password'
                                value={data.password}
                                onChange={handleChange}
                                placeholder='Enter your password'
                                autoComplete='current-password'
                                disabled={submitting}
                                aria-invalid={!!formError}
                                aria-describedby={formError ? 'login-error' : undefined}
                            />
                            <button
                                type='button'
                                onClick={() => setShowPassword(preve => !preve)}
                                className='flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center'
                                disabled={submitting}
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                            >
                                {showPassword ? <FaRegEye /> : <FaRegEyeSlash />}
                            </button>
                        </div>
                        <Link to={"/forgot-password"} className='block ml-auto hover:text-rose-800'>Forgot password ?</Link>
                    </div>

                    <div className='flex items-start gap-2 mt-1'>
                        <input
                            type='checkbox'
                            id='terms'
                            checked={agreedToTerms}
                            onChange={e => { setFormError(''); setAgreedToTerms(e.target.checked) }}
                            className='mt-1 accent-rose-800 cursor-pointer'
                            disabled={submitting}
                        />
                        <label htmlFor='terms' className='text-sm text-gray-600 cursor-pointer'>
                            I agree to the{' '}
                            <Link to='/page/terms' target='_blank' className='text-rose-800 font-semibold underline hover:text-rose-950'>Terms & Conditions</Link>
                            {' and '}
                            <Link to='/page/privacy-policy' target='_blank' className='text-rose-800 font-semibold underline hover:text-rose-950'>Privacy Policy</Link>
                        </label>
                    </div>
                    <button type='submit' disabled={!valideValue} className={`ak-btn-primary w-full py-3.5 my-3 tracking-wide ${valideValue ? "" : "opacity-50"}`}>
                        {submitting ? 'Logging in…' : 'Login'}
                    </button>
                </form>

                <div className='flex items-center gap-3 my-2'>
                    <div className='flex-1 h-px bg-gray-200'></div>
                    <span className='text-gray-400 text-sm'>OR</span>
                    <div className='flex-1 h-px bg-gray-200'></div>
                </div>

                <div className={`flex max-w-full justify-center overflow-hidden mt-3 ${submitting ? 'pointer-events-none opacity-50' : ''}`} aria-disabled={submitting}>
                    {import.meta.env.VITE_GOOGLE_CLIENT_ID ? (
                    <GoogleLogin
                        onSuccess={handleGoogleSuccess}
                        onError={handleGoogleError}
                        width="300"
                        text="signin_with"
                        shape="rectangular"
                        logo_alignment="center"
                    />
                    ) : (
                        <p className='text-sm text-gray-500 text-center'>Google login is not set up yet. Please use email and password.</p>
                    )}
                </div>

                <p className='mt-5'>
                    Don't have account? <Link to={"/register"} className='font-semibold text-rose-800 hover:text-rose-950'>Register</Link>
                </p>
            </div>
        </section>
    )
}

export default Login
