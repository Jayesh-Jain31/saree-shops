import React, { useEffect, useState } from 'react'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import {
  FaShoppingBag, FaUsers, FaBoxOpen, FaChartLine, FaCrown, FaExclamationTriangle, FaUndoAlt
} from 'react-icons/fa'
import { MdInventory, MdTrendingUp } from 'react-icons/md'
import { apiErrorMessage, ensureSuccess } from '../utils/adminHelpers'
import { AdminErrorState } from '../components/AdminConfirmModal'

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const AdminDashboard = () => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [lowStockProducts, setLowStockProducts] = useState([])
  const [returnData, setReturnData] = useState(null)
  const [loadError, setLoadError] = useState('')

  const fetchAnalytics = async () => {
    try {
      setLoading(true)
      setLoadError('')
      const response = await Axios({ ...SummaryApi.getAnalytics })
      const data = ensureSuccess(response, 'Failed to load analytics')
      setData(data.data)
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'Failed to load analytics'))
    } finally {
      setLoading(false)
    }
  }

  const fetchLowStock = async () => {
    try {
      const res = await Axios({ ...SummaryApi.getProduct, params: { page: 1, limit: 200, search: '' } })
      if (res.data.success) {
        const products = res.data.data.data || res.data.data || []
        const lowStock = products.filter(p => p.stock !== null && p.stock !== undefined && p.stock <= 5)
        setLowStockProducts(lowStock)
      }
    } catch {}
  }

  const fetchReturnAnalytics = async () => {
    try {
      const res = await Axios({ ...SummaryApi.getReturnAnalytics })
      if (res.data.success) setReturnData(res.data.data)
    } catch {}
  }

  useEffect(() => {
    fetchAnalytics()
    fetchLowStock()
    fetchReturnAnalytics()
  }, [])

  if (loading) {
    return (
      <div className='min-h-[60vh] flex items-center justify-center'>
        <div className='w-8 h-8 border-3 border-green-500 border-t-transparent rounded-full animate-spin'></div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className='p-4 max-w-xl mx-auto'>
        <AdminErrorState message={loadError || 'Failed to load analytics'} onRetry={fetchAnalytics} />
      </div>
    )
  }

  // Money figures: prefer explicit collected / COD-due / refund / net fields
  // when the API provides them; otherwise label the legacy total honestly
  // as order value (it includes COD not yet collected).
  const money = data.money || data.revenueBreakdown || {}
  const collected = data.collectedRevenue ?? data.collected ?? money.collected
  const codDue = data.codDue ?? data.codPending ?? money.codDue
  const refunds = data.totalRefunds ?? data.refunds ?? money.refunds
  const net = data.netRevenue ?? money.net ??
    (collected !== undefined && refunds !== undefined ? collected - refunds : undefined)
  const hasMoneyBreakdown = collected !== undefined || codDue !== undefined || refunds !== undefined || net !== undefined

  const statusMap = {}
  data.statusCounts?.forEach(s => { statusMap[s._id] = s.count })

  const paymentMap = {}
  data.paymentCounts?.forEach(p => { paymentMap[p._id] = p.count })

  const maxMonthlyRevenue = Math.max(...(data.monthlyRevenue?.map(m => m.revenue) || [1]))

  return (
    <div className='min-h-screen bg-gray-50 p-4'>
      <div className='max-w-5xl mx-auto'>
        <div className='flex items-center gap-3 mb-6'>
          <div className='w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center'>
            <FaChartLine className='text-green-600' size={18} />
          </div>
          <div>
            <h1 className='font-bold text-xl text-gray-800'>Admin Dashboard</h1>
            <p className='text-xs text-gray-500'>Overview of your store</p>
          </div>
        </div>

        {/* Top Stats */}
        <div className='grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6'>
          <div className='bg-white rounded-xl border p-4'>
            <div className='flex items-center gap-3'>
              <div className='w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center'>
                <MdTrendingUp className='text-green-600' size={20} />
              </div>
              <div>
                <p className='text-[10px] text-gray-400 uppercase tracking-wider font-bold'>{collected !== undefined ? 'Collected' : 'Order value'}</p>
                <p className='text-lg font-bold text-gray-800'>{DisplayPriceInRupees(collected !== undefined ? collected : data.totalRevenue)}</p>
                {collected === undefined && <p className='text-[10px] text-gray-400'>incl. COD not yet collected</p>}
              </div>
            </div>
          </div>
          <div className='bg-white rounded-xl border p-4'>
            <div className='flex items-center gap-3'>
              <div className='w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center'>
                <FaShoppingBag className='text-blue-600' size={16} />
              </div>
              <div>
                <p className='text-[10px] text-gray-400 uppercase tracking-wider font-bold'>Orders</p>
                <p className='text-lg font-bold text-gray-800'>{data.totalOrders}</p>
              </div>
            </div>
          </div>
          <div className='bg-white rounded-xl border p-4'>
            <div className='flex items-center gap-3'>
              <div className='w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center'>
                <FaBoxOpen className='text-purple-600' size={16} />
              </div>
              <div>
                <p className='text-[10px] text-gray-400 uppercase tracking-wider font-bold'>Products</p>
                <p className='text-lg font-bold text-gray-800'>{data.totalProducts}</p>
              </div>
            </div>
          </div>
          <div className='bg-white rounded-xl border p-4'>
            <div className='flex items-center gap-3'>
              <div className='w-10 h-10 bg-orange-100 rounded-lg flex items-center justify-center'>
                <FaUsers className='text-orange-600' size={16} />
              </div>
              <div>
                <p className='text-[10px] text-gray-400 uppercase tracking-wider font-bold'>Users</p>
                <p className='text-lg font-bold text-gray-800'>{data.totalUsers}</p>
              </div>
            </div>
          </div>
        </div>

        {hasMoneyBreakdown && (
          <div className='grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6'>
            {[
              ['Collected', collected],
              ['COD still due', codDue],
              ['Refunds', refunds],
              ['Net (collected − refunds)', net],
            ].filter(([, v]) => v !== undefined && v !== null).map(([label, v]) => (
              <div key={label} className='bg-[#f7f8ec] border border-[#E5E8CE] rounded-xl p-3 text-center'>
                <p className='text-[10px] text-[#789575] uppercase tracking-wider font-bold'>{label}</p>
                <p className='text-base font-bold text-[#2f4230]'>{DisplayPriceInRupees(v)}</p>
              </div>
            ))}
          </div>
        )}

        <div className='grid lg:grid-cols-2 gap-4 mb-6'>
          {/* Order Status */}
          <div className='bg-white rounded-xl border p-4'>
            <h2 className='font-bold text-sm text-gray-800 mb-3'>Order Status</h2>
            <div className='space-y-2'>
              {['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'].map(status => (
                <div key={status} className='flex items-center justify-between'>
                  <span className='text-xs text-gray-600'>{status}</span>
                  <div className='flex items-center gap-2'>
                    <div className='w-24 h-2 bg-gray-100 rounded-full overflow-hidden'>
                      <div
                        className={`h-full rounded-full ${status === 'Delivered' ? 'bg-green-500' : status === 'Cancelled' ? 'bg-red-400' : 'bg-blue-400'}`}
                        style={{ width: `${Math.min(((statusMap[status] || 0) / Math.max(data.totalOrders, 1)) * 100, 100)}%` }}
                      />
                    </div>
                    <span className='text-xs font-bold text-gray-700 w-6 text-right'>{statusMap[status] || 0}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Payment Breakdown */}
          <div className='bg-white rounded-xl border p-4'>
            <h2 className='font-bold text-sm text-gray-800 mb-3'>Payment Methods</h2>
            <div className='space-y-3'>
              <div className='flex items-center justify-between p-3 bg-green-50 rounded-lg'>
                <span className='text-sm text-green-700 font-medium'>Online (Razorpay)</span>
                <span className='text-lg font-bold text-green-700'>{paymentMap['PAID'] || 0}</span>
              </div>
              <div className='flex items-center justify-between p-3 bg-amber-50 rounded-lg'>
                <span className='text-sm text-amber-700 font-medium'>Cash on Delivery (due until delivered)</span>
                <span className='text-lg font-bold text-amber-700'>{(paymentMap['CASH ON DELIVERY'] || 0) + (paymentMap['COD'] || 0)}</span>
              </div>
              {((paymentMap['PARTIAL COD'] || 0) + (paymentMap['PARTIAL_COD'] || 0)) > 0 && (
                <div className='flex items-center justify-between p-3 bg-indigo-50 rounded-lg'>
                  <span className='text-sm text-indigo-700 font-medium'>Partial COD (balance due)</span>
                  <span className='text-lg font-bold text-indigo-700'>{(paymentMap['PARTIAL COD'] || 0) + (paymentMap['PARTIAL_COD'] || 0)}</span>
                </div>
              )}
              {(paymentMap['WALLET'] || 0) > 0 && (
                <div className='flex items-center justify-between p-3 bg-blue-50 rounded-lg'>
                  <span className='text-sm text-blue-700 font-medium'>Wallet</span>
                  <span className='text-lg font-bold text-blue-700'>{paymentMap['WALLET']}</span>
                </div>
              )}
              {(paymentMap['REFUNDED'] || 0) > 0 && (
                <div className='flex items-center justify-between p-3 bg-[#f7f8ec] rounded-lg'>
                  <span className='text-sm text-[#4f6b4e] font-medium'>Refunded</span>
                  <span className='text-lg font-bold text-[#4f6b4e]'>{paymentMap['REFUNDED']}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Monthly Revenue Chart */}
        {data.monthlyRevenue?.length > 0 && (
          <div className='bg-white rounded-xl border p-4 mb-6'>
            <h2 className='font-bold text-sm text-gray-800 mb-4'>Monthly order value</h2>
            <div className='flex items-end gap-2 h-40'>
              {data.monthlyRevenue.slice().reverse().map((m, i) => (
                <div key={i} className='flex-1 flex flex-col items-center gap-1'>
                  <span className='text-[9px] text-gray-500 font-semibold'>
                    {DisplayPriceInRupees(m.revenue)}
                  </span>
                  <div
                    className='w-full bg-green-400 rounded-t-md min-h-[4px]'
                    style={{ height: `${(m.revenue / maxMonthlyRevenue) * 100}%` }}
                  />
                  <span className='text-[10px] text-gray-500'>
                    {months[m._id.month - 1]}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Top Products */}
        {data.topProducts?.length > 0 && (
          <div className='bg-white rounded-xl border p-4 mb-6'>
            <h2 className='font-bold text-sm text-gray-800 mb-3 flex items-center gap-2'>
              <FaCrown className='text-yellow-500' size={14} /> Top Selling Products
            </h2>
            <div className='space-y-2'>
              {data.topProducts.map((p, i) => (
                <div key={i} className='flex items-center gap-3 p-2 rounded-lg hover:bg-gray-50'>
                  <span className='w-6 h-6 rounded-full bg-green-100 text-green-700 text-xs font-bold flex items-center justify-center'>
                    {i + 1}
                  </span>
                  {p.image?.[0] && (
                    <img src={p.image[0]} alt='' className='w-10 h-10 object-contain rounded border bg-gray-50' />
                  )}
                  <div className='flex-1 min-w-0'>
                    <p className='text-sm font-medium text-gray-700 truncate'>{p._id}</p>
                  </div>
                  <span className='text-sm font-bold text-gray-700'>{p.totalQty} sold</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Low Stock Alerts ── */}
        {lowStockProducts.length > 0 && (
          <div className='bg-white rounded-xl border p-4 mb-6 border-orange-200'>
            <h2 className='font-bold text-sm text-gray-800 mb-3 flex items-center gap-2'>
              <FaExclamationTriangle className='text-orange-500' size={14} />
              Low Stock Alerts
              <span className='ml-auto bg-orange-100 text-orange-600 text-xs font-bold px-2 py-0.5 rounded-full'>
                {lowStockProducts.length} product{lowStockProducts.length !== 1 ? 's' : ''}
              </span>
            </h2>
            <div className='space-y-2'>
              {lowStockProducts.map((product) => (
                <div key={product._id} className='flex items-center gap-3 p-2.5 rounded-xl bg-orange-50 border border-orange-100'>
                  {product.image?.[0] && (
                    <img src={product.image[0]} alt='' className='w-10 h-10 object-cover rounded-lg border flex-shrink-0' />
                  )}
                  <div className='flex-1 min-w-0'>
                    <p className='text-sm font-medium text-gray-800 truncate'>{product.name}</p>
                    <p className='text-xs text-gray-400'>{product.unit}</p>
                  </div>
                  <div className='flex-shrink-0 text-right'>
                    <div className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      product.stock === 0 ? 'bg-red-100 text-red-600' : 'bg-orange-100 text-orange-600'
                    }`}>
                      {product.stock === 0 ? 'Out of stock' : `${product.stock} left`}
                    </div>
                    <p className='text-xs text-gray-400 mt-0.5'>{DisplayPriceInRupees(product.price)}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className='text-xs text-orange-500 text-center mt-3 font-medium'>
              ⚠️ Please restock these products to avoid lost sales
            </p>
          </div>
        )}

        {/* Recent Orders */}
        <div className='bg-white rounded-xl border p-4'>
          <h2 className='font-bold text-sm text-gray-800 mb-3'>Recent Orders</h2>
          {/* Desktop table */}
          <div className='hidden sm:block overflow-x-auto'>
            <table className='w-full text-sm'>
              <thead>
                <tr className='border-b text-left'>
                  <th className='pb-2 text-xs text-gray-400 font-semibold'>Order ID</th>
                  <th className='pb-2 text-xs text-gray-400 font-semibold'>Customer</th>
                  <th className='pb-2 text-xs text-gray-400 font-semibold'>Amount</th>
                  <th className='pb-2 text-xs text-gray-400 font-semibold'>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recentOrders?.map((order) => (
                  <tr key={order._id} className='border-b last:border-0 hover:bg-gray-50'>
                    <td className='py-2 font-mono text-xs text-gray-600'>{order.orderId}</td>
                    <td className='py-2 text-xs text-gray-700'>{order.userId?.name || 'N/A'}</td>
                    <td className='py-2 text-xs font-semibold'>{DisplayPriceInRupees(order.totalAmt)}</td>
                    <td className='py-2'>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold
                        ${order.orderStatus === 'Delivered' ? 'bg-green-50 text-green-700' :
                          order.orderStatus === 'Cancelled' ? 'bg-red-50 text-red-700' :
                          'bg-blue-50 text-blue-700'}`}>
                        {order.orderStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Mobile cards */}
          <div className='sm:hidden space-y-2'>
            {data.recentOrders?.map((order) => (
              <div key={order._id} className='border rounded-lg p-3'>
                <div className='flex items-center justify-between mb-1'>
                  <span className='font-mono text-[11px] text-gray-500'>{order.orderId}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold
                    ${order.orderStatus === 'Delivered' ? 'bg-green-50 text-green-700' :
                      order.orderStatus === 'Cancelled' ? 'bg-red-50 text-red-700' :
                      'bg-blue-50 text-blue-700'}`}>
                    {order.orderStatus}
                  </span>
                </div>
                <div className='flex items-center justify-between'>
                  <span className='text-xs text-gray-700'>{order.userId?.name || 'N/A'}</span>
                  <span className='text-xs font-bold text-gray-800'>{DisplayPriceInRupees(order.totalAmt)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        {/* Return Analytics */}
        {returnData && (returnData.totalReturns > 0 || returnData.reasons?.length > 0) && (
          <div className='bg-white rounded-xl border p-4 mt-6'>
            <div className='flex items-center gap-2 mb-4'>
              <FaUndoAlt className='text-orange-500' size={16} />
              <h2 className='font-bold text-sm text-gray-800'>Return Analytics</h2>
              <span className='ml-auto text-xs text-gray-400'>{returnData.totalReturns} total returns</span>
            </div>
            {/* Top reasons bar chart */}
            {returnData.reasons?.length > 0 && (
              <div className='space-y-2'>
                <p className='text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3'>Top Return Reasons</p>
                {returnData.reasons.slice(0, 6).map((r) => {
                  const pct = returnData.totalReturns > 0 ? Math.round((r.count / returnData.totalReturns) * 100) : 0
                  return (
                    <div key={r._id} className='flex items-center gap-3'>
                      <span className='text-xs text-gray-600 w-40 truncate flex-shrink-0'>{r._id || 'Not specified'}</span>
                      <div className='flex-1 h-2 bg-gray-100 rounded-full overflow-hidden'>
                        <div className='h-full bg-orange-400 rounded-full transition-all' style={{ width: `${pct}%` }} />
                      </div>
                      <span className='text-xs text-gray-500 w-12 text-right flex-shrink-0'>{r.count} ({pct}%)</span>
                    </div>
                  )
                })}
              </div>
            )}
            {/* Return statuses */}
            {returnData.statuses?.length > 0 && (
              <div className='mt-4 pt-4 border-t flex flex-wrap gap-2'>
                {returnData.statuses.map(s => (
                  <span key={s._id} className='text-xs bg-gray-50 border rounded-full px-3 py-1'>
                    <span className='font-semibold text-gray-700'>{s.count}</span> <span className='text-gray-400'>{s._id}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  )
}

export default AdminDashboard
