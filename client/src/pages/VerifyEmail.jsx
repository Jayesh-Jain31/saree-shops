import React, { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'

const VerifyEmail = () => {
  const [params] = useSearchParams()
  const [state, setState] = useState('checking') // checking | done | failed
  useEffect(() => {
    const code = params.get('code') || ''
    if (!code) { setState('failed'); return }
    Axios({ ...SummaryApi.verifyEmail, data: { code } })
      .then(res => setState(res.data.success ? 'done' : 'failed'))
      .catch(() => setState('failed'))
  }, [params])
  return (
    <section className='container mx-auto px-4 py-16 max-w-md text-center'>
      <h1 className='font-serif text-3xl font-semibold text-[#2f4230] mb-3'>Email verification</h1>
      {state === 'checking' && <p className='text-stone-500'>Verifying your email…</p>}
      {state === 'done' && <p className='text-[#4f6b4e] font-medium'>Your email is verified. Welcome to Akshara Collection.</p>}
      {state === 'failed' && <p className='text-stone-500'>This verification link is invalid or expired. Please login and request a new one from your profile.</p>}
      <Link to='/login' className='ak-btn-primary inline-block mt-6 px-7 py-3 font-semibold text-sm'>Continue to Login</Link>
    </section>
  )
}
export default VerifyEmail
