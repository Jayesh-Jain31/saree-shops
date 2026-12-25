import jwt from 'jsonwebtoken'

const generatedAccessToken = async (userId) => jwt.sign(
    { id: String(userId), purpose: 'access' },
    process.env.ACCESS_TOKEN_SECRET_KEY || process.env.SECRET_KEY_ACCESS_TOKEN,
    { expiresIn: '5h' }
)

export default generatedAccessToken
