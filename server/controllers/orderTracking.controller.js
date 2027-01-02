import OrderModel from '../models/order.model.js'
import '../models/address.model.js'
import '../models/user.model.js'

// Public order tracking without login.
// The customer must provide BOTH the order ID and the phone number used
// for the order. The response is deliberately minimal: status, dates,
// item names/quantities and the courier AWB when one exists. It never
// returns the delivery address, phone, email, payment ids or amounts.
// "Not found" and "phone does not match" return the exact same generic
// error so order IDs cannot be probed. A dedicated rate limiter for
// this route is mounted in server/index.js.

const GENERIC_ERROR = 'We could not find an order with that Order ID and phone number. Please check both and try again.'

const last10Digits = (value) => String(value || '').replace(/\D/g, '').slice(-10)

const STATUS_STEPS = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered']

export const trackOrderController = async (request, response) => {
    try {
        const orderIdInput = String(request.body?.orderId || '').trim()
        const phone = last10Digits(request.body?.phone)

        if (!orderIdInput || orderIdInput.length > 60 || phone.length !== 10) {
            return response.status(400).json({
                message: 'Please enter your Order ID and the 10-digit phone number used for the order.',
                error: true,
                success: false,
            })
        }

        // Orders are stored as "ORD-<id>"; accept the bare id too, since
        // customers copy it from messages in both forms.
        const normalized = orderIdInput.replace(/\s+/g, '').toUpperCase()
        const candidates = [...new Set([orderIdInput, normalized])]
        if (/^[A-F\d]{24}$/.test(normalized)) candidates.push(`ORD-${normalized.toLowerCase()}`)

        const order = await OrderModel.findOne({ orderId: { $in: candidates } })
            .select('orderId orderStatus items createdAt updatedAt deliveredAt cancelledAt awbCode delivery_address_snapshot.mobile')
            .populate('delivery_address', 'mobile')
            .populate('userId', 'mobile')
            .lean()

        const orderPhones = [
            order?.delivery_address_snapshot?.mobile,
            order?.delivery_address?.mobile,
            order?.userId?.mobile,
        ].map(last10Digits).filter(Boolean)

        if (!order || !orderPhones.includes(phone)) {
            return response.status(404).json({ message: GENERIC_ERROR, error: true, success: false })
        }

        const status = order.orderStatus || 'Pending'
        const currentStep = STATUS_STEPS.indexOf(status)

        return response.json({
            message: 'Order found',
            error: false,
            success: true,
            data: {
                orderId: order.orderId,
                status,
                placedAt: order.createdAt,
                updatedAt: order.updatedAt,
                deliveredAt: order.deliveredAt || null,
                cancelledAt: order.cancelledAt || null,
                awbCode: order.awbCode || '',
                items: (order.items || []).map(item => ({
                    name: item?.product_details?.name || 'Saree',
                    image: Array.isArray(item?.product_details?.image) ? (item.product_details.image[0] || '') : '',
                    variant: item?.variant?.name || '',
                    quantity: item?.quantity || 1,
                })),
                timeline: status === 'Cancelled'
                    ? [{ label: 'Order placed', done: true }, { label: 'Cancelled', done: true }]
                    : STATUS_STEPS.map((label, index) => ({
                        label: label === 'Pending' ? 'Order placed' : label,
                        done: currentStep >= index,
                    })),
            },
        })
    } catch (error) {
        return response.status(500).json({
            message: 'Something went wrong. Please try again in a moment.',
            error: true,
            success: false,
        })
    }
}
