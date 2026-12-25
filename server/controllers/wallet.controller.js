import WalletModel from '../models/wallet.model.js'
import { isObjectId, money } from '../utils/security.js'

const ensureWallet = async (userId) => {
    await WalletModel.updateOne({ userId }, { $setOnInsert: { userId, balance: 0, transactions: [] } }, { upsert: true })
}

const applyWalletChange = async (userId, rawAmount, type, description, reference = '') => {
    const amount = money(rawAmount)
    if (!isObjectId(String(userId || '')) || !Number.isFinite(amount) || amount <= 0 || amount > 1000000) throw new Error('Invalid wallet amount')
    await ensureWallet(userId)
    const delta = type === 'credit' ? amount : -amount
    const filter = type === 'debit' ? { userId, balance: { $gte: amount } } : { userId }
    const wallet = await WalletModel.findOneAndUpdate(filter, [
        { $set: { balance: { $round: [{ $add: ['$balance', delta] }, 2] } } },
        { $set: { transactions: { $slice: [{ $concatArrays: [[{
            type, amount,
            description: String(description || (type === 'credit' ? 'Wallet credit' : 'Order payment')).slice(0, 300),
            reference: String(reference || '').slice(0, 120),
            balanceAfter: '$balance',
            createdAt: new Date(), updatedAt: new Date(),
        }], '$transactions'] }, 500] } } },
    ], { new: true })
    if (!wallet) throw new Error('Insufficient wallet balance')
    return wallet
}

export const creditWalletInternal = (userId, amount, description, reference = '') => applyWalletChange(userId, amount, 'credit', description, reference)
export const debitWalletInternal = (userId, amount, description, reference = '') => applyWalletChange(userId, amount, 'debit', description, reference)

export const getWallet = async (req, res) => {
    try {
        await ensureWallet(req.userId)
        const wallet = await WalletModel.findOne({ userId: req.userId }).lean()
        return res.json({ data: wallet, error: false, success: true })
    } catch { return res.status(500).json({ message: 'Unable to load wallet', error: true, success: false }) }
}

export const creditWallet = async (req, res) => {
    try {
        const userId = String(req.body?.userId || '')
        const amount = money(req.body?.amount)
        if (!isObjectId(userId) || !Number.isFinite(amount) || amount <= 0 || amount > 100000) return res.status(400).json({ message: 'Invalid credit request', error: true, success: false })
        const wallet = await creditWalletInternal(userId, amount, req.body?.description || 'Wallet credit', req.body?.reference || '')
        return res.json({ message: 'Wallet credited', data: wallet, error: false, success: true })
    } catch { return res.status(500).json({ message: 'Unable to credit wallet', error: true, success: false }) }
}

// Direct customer wallet debit is disabled: wallet money may only move as
// part of a server-priced order, refund, or admin credit.
export const debitWallet = async (req, res) => res.status(410).json({ message: 'Wallet balance is applied automatically at checkout', error: true, success: false })

export const getWalletAdmin = async (req, res) => {
    try {
        if (!isObjectId(String(req.params.userId || ''))) return res.status(400).json({ message: 'Invalid user', error: true, success: false })
        const wallet = await WalletModel.findOne({ userId: req.params.userId }).lean()
        return res.json({ data: wallet || { balance: 0, transactions: [] }, error: false, success: true })
    } catch { return res.status(500).json({ message: 'Unable to load wallet', error: true, success: false }) }
}
