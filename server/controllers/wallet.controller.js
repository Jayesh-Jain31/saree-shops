import WalletModel from "../models/wallet.model.js"

export const getWallet = async (req, res) => {
    try {
        const userId = req.userId
        let wallet = await WalletModel.findOne({ userId })
        if (!wallet) {
            wallet = await WalletModel.create({ userId, balance: 0, transactions: [] })
        }
        return res.json({ data: wallet, error: false, success: true })
    } catch (err) {
        return res.status(500).json({ message: err.message || err, error: true, success: false })
    }
}

export const creditWallet = async (req, res) => {
    try {
        const { userId, description, reference } = req.body
        const amount = Number(req.body.amount)
        if (!userId || !Number.isFinite(amount) || amount <= 0 || amount > 100000) {
            return res.status(400).json({ message: "Invalid credit request", error: true, success: false })
        }
        let wallet = await WalletModel.findOne({ userId })
        if (!wallet) wallet = await WalletModel.create({ userId, balance: 0, transactions: [] })

        wallet.balance += amount
        wallet.transactions.unshift({
            type: 'credit',
            amount,
            description: description || 'Wallet credit',
            reference: reference || '',
            balanceAfter: wallet.balance
        })
        await wallet.save()
        return res.json({ message: "Wallet credited", data: wallet, error: false, success: true })
    } catch (err) {
        return res.status(500).json({ message: err.message || err, error: true, success: false })
    }
}

export const debitWalletInternal = async (userId, rawAmount, description, reference = '') => {
    const amount = Number(rawAmount)
    if (!Number.isFinite(amount) || amount <= 0) return
    const wallet = await WalletModel.findOne({ userId })
    if (!wallet || wallet.balance < amount) throw new Error('Insufficient wallet balance')
    wallet.balance = parseFloat((wallet.balance - amount).toFixed(2))
    wallet.transactions.unshift({
        type: 'debit',
        amount,
        description: description || 'Order payment',
        reference,
        balanceAfter: wallet.balance
    })
    await wallet.save()
}

export const debitWallet = async (req, res) => {
    try {
        const userId = req.userId
        const amount = Number(req.body.amount)
        const { description } = req.body
        if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ message: 'Invalid debit amount', error: true, success: false })
        const wallet = await WalletModel.findOne({ userId })
        if (!wallet || wallet.balance < amount) {
            return res.status(400).json({ message: "Insufficient wallet balance", error: true, success: false })
        }
        wallet.balance = parseFloat((wallet.balance - amount).toFixed(2))
        wallet.transactions.unshift({
            type: 'debit',
            amount,
            description: description || 'Wallet payment',
            reference: '',
            balanceAfter: wallet.balance
        })
        await wallet.save()
        return res.json({ message: "Wallet debited", data: wallet, error: false, success: true })
    } catch (err) {
        return res.status(500).json({ message: err.message || err, error: true, success: false })
    }
}

export const getWalletAdmin = async (req, res) => {
    try {
        const { userId } = req.params
        let wallet = await WalletModel.findOne({ userId })
        if (!wallet) wallet = { balance: 0, transactions: [] }
        return res.json({ data: wallet, error: false, success: true })
    } catch (err) {
        return res.status(500).json({ message: err.message || err, error: true, success: false })
    }
}
