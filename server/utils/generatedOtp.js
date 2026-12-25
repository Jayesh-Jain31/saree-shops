import crypto from 'crypto'

const generatedOtp = () => String(crypto.randomInt(100000, 1000000))
export default generatedOtp
