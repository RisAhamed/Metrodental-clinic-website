import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, CreditCard, RotateCcw } from 'lucide-react'
import toast from 'react-hot-toast'
import api, { errorMessage } from '../lib/api'
import { usePaymentFlow } from '../hooks/usePaymentFlow'
import { useAuth } from '../context/AuthContext'
import { formatDateTime, money } from '../lib/format'
import { ErrorState, Modal, ProductImage, Spinner, StatusBadge } from '../components/ui'
import OrderTimeline from '../components/OrderTimeline'

export default function OrderDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelForm, setCancelForm] = useState({ reason: 'NOT_NEEDED', details: '', refundMethod: 'RAZORPAY' })
  const [cancelling, setCancelling] = useState(false)

  const load = useCallback(() => {
    setError('')
    return api
      .get(`/api/orders/${id}`)
      .then((res) => setOrder(res.data))
      .catch((e) => setError(e.response?.status === 404 ? 'We could not find this order.' : errorMessage(e)))
      .finally(() => setLoading(false))
  }, [id])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  const { paying, failure, startPayment, clearFailure } = usePaymentFlow({
    user,
    onPaid: async (polledOrder, meta) => {
      if (meta?.response) {
        try {
          await api.post(`/api/orders/${id}/verify-payment`, {
            razorpayOrderId: meta.response.razorpay_order_id,
            razorpayPaymentId: meta.response.razorpay_payment_id,
            razorpaySignature: meta.response.razorpay_signature,
          })
          toast.success('Payment successful. Thank you!')
        } catch (err) {
          toast.error(errorMessage(err, 'We could not confirm your payment yet.'))
        }
      } else if (polledOrder?.status === 'PAID') {
        toast.success('Payment received. Thank you!')
      }
      await load()
    },
    onDismissed: () => toast('Payment not completed. You can retry payment for this order.', { icon: 'ℹ️' }),
  })

  const completePayment = async (e) => {
    e?.preventDefault?.()
    clearFailure()
    try {
      const res = await api.post(`/api/orders/${id}/pay`)
      await startPayment({ orderId: id, payment: res.data, description: `Order #${id}` })
      // The retry flips the DB row back to PENDING_PAYMENT; reflect that in the UI.
      await load()
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const requestCancellation = async (e) => {
    e.preventDefault()
    setCancelling(true)
    try {
      const res = await api.post(`/api/orders/${id}/cancel`, cancelForm)
      setOrder(res.data)
      setCancelOpen(false)
      toast.success('Cancellation requested. Refunds are processed within 2 banking days.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCancelling(false)
    }
  }

  if (loading) return <Spinner label="Loading your order..." />
  if (error) {
    return (
      <div className="container-x py-16">
        <ErrorState message={error} onRetry={load} />
        <p className="mt-6 text-center"><Link to="/orders" className="btn-outline">My orders</Link></p>
      </div>
    )
  }

  const s = order.shipping
  const failedReason = failure || (order.status === 'FAILED' ? order.failureReason : '')

  return (
    <div className="container-x py-10">
      <Link to="/orders" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-500 hover:text-brand-700">
        <ArrowLeft size={16} /> All orders
      </Link>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">Order #{order.id}</h1>
          <p className="mt-1 text-sm text-ink-500">Placed {formatDateTime(order.createdAt)}</p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {order.paymentStatus === 'PENDING' && order.status !== 'FAILED' && (
        <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center">
          <div>
            <p className="font-semibold text-amber-900">Payment pending</p>
            <p className="text-sm text-amber-800">Your order is confirmed only after payment is completed.</p>
          </div>
          <button onClick={completePayment} disabled={paying} className="btn-primary">
            <CreditCard size={16} /> {paying ? 'Opening...' : `Pay ${money(order.totalAmount)}`}
          </button>
        </div>
      )}

      {failedReason && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5">
          <p className="flex items-center gap-2 font-semibold text-red-800"><AlertCircle size={18} /> Payment failed</p>
          <p className="mt-1 text-sm leading-relaxed text-red-700">{failedReason}</p>
          <button onClick={completePayment} disabled={paying} className="btn-primary mt-4 inline-flex">
            <RotateCcw size={16} /> {paying ? 'Retrying...' : 'Retry Payment'}
          </button>
        </div>
      )}

      {order.paymentStatus === 'REFUNDED' && (
        <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5">
          <p className="font-semibold text-red-800">Payment failed - money refunded</p>
          <p className="text-sm text-red-700">
            Your payment could not be confirmed, so this order was not placed. The full amount is being returned to your
            original payment method (5-7 working days). Please place the order again.
          </p>
          <Link to="/shop" className="btn-primary mt-4 inline-flex">Shop again</Link>
        </div>
      )}

      {['PAID', 'PROCESSING'].includes(order.status) && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-red-200 bg-red-50 p-5">
          <div>
            <p className="font-semibold text-red-900">Need to cancel this order?</p>
            <p className="text-sm text-red-700">Tell us why and choose how you want the refund handled.</p>
          </div>
          <button onClick={() => setCancelOpen(true)} className="btn-danger">Request cancellation</button>
        </div>
      )}

      {order.status === 'CANCELLATION_REQUESTED' && (
        <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-semibold">Cancellation requested</p>
          <p className="mt-1">The clinic is reviewing your request. Once approved, your refund should reach you within 2 banking days.</p>
        </div>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.2fr,1fr]">
        <div className="space-y-8">
          <section className="card p-6 sm:p-8">
            <h2 className="text-xl font-semibold">Tracking</h2>
            <div className="mt-6"><OrderTimeline order={order} /></div>
          </section>
        </div>

        <div className="space-y-8">
          <section className="card p-6">
            <h2 className="text-xl font-semibold">Items</h2>
            <ul className="mt-5 divide-y divide-sand-200">
              {order.items.map((i) => (
                <li key={`${i.productId}-${i.productName}`} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <ProductImage src={i.imageUrl} alt={i.productName} width={120} className="h-14 w-14 shrink-0 rounded-xl" />
                  <div className="flex-1 text-sm">
                    <p className="font-semibold leading-snug">{i.productName}</p>
                    <p className="text-ink-500">{money(i.unitPrice)} x {i.quantity}</p>
                  </div>
                  <p className="font-semibold">{money(i.unitPrice * i.quantity)}</p>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex justify-between border-t border-sand-200 pt-4">
              <span className="font-semibold">Total</span>
              <span className="text-lg font-bold">{money(order.totalAmount)}</span>
            </div>
          </section>

          <section className="card p-6 text-sm">
            <h2 className="text-xl font-semibold">Delivery address</h2>
            <p className="mt-4 font-semibold">{s.fullName}</p>
            <p className="mt-1 leading-relaxed text-ink-700">{s.addressLine}<br />{s.city}, {s.state} {s.pincode}</p>
            <p className="mt-2 text-ink-500">Phone: {s.phone}</p>
            <h3 className="mt-6 font-semibold">Payment</h3>
            <p className="mt-1 text-ink-700">
              {order.paymentStatus === 'PAID'
                ? `Paid online on ${formatDateTime(order.paidAt)}`
                : order.paymentStatus === 'REFUNDED'
                  ? 'Payment failed - amount refunded'
                  : order.status === 'FAILED'
                    ? 'Payment failed - you can retry'
                    : 'Not paid yet'}
            </p>
          </section>
        </div>
      </div>

      {cancelOpen && (
        <Modal title="Request cancellation and refund" onClose={() => !cancelling && setCancelOpen(false)}>
          <form onSubmit={requestCancellation} className="space-y-5">
            <div>
              <label htmlFor="cancel-reason" className="label">Why are you cancelling?</label>
              <select id="cancel-reason" value={cancelForm.reason} onChange={(e) => setCancelForm((f) => ({ ...f, reason: e.target.value }))} className="input">
                <option value="NOT_NEEDED">I no longer need the product</option>
                <option value="BOUGHT_ELSEWHERE">I bought it from someone else</option>
                <option value="WRONG_PRODUCT">The product is wrong</option>
                <option value="OTHER">Other reason</option>
              </select>
            </div>
            <div>
              <label htmlFor="cancel-details" className="label">Additional details</label>
              <textarea id="cancel-details" maxLength={500} value={cancelForm.details} onChange={(e) => setCancelForm((f) => ({ ...f, details: e.target.value }))} className="input" rows={3} />
            </div>
            <div>
              <label htmlFor="refund-method" className="label">Preferred refund method</label>
              <select id="refund-method" value={cancelForm.refundMethod} onChange={(e) => setCancelForm((f) => ({ ...f, refundMethod: e.target.value }))} className="input">
                <option value="RAZORPAY">Original Razorpay payment</option>
                <option value="GPAY">GPay / UPI</option>
                <option value="BANK">Bank transfer</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <p className="rounded-xl bg-sand-50 px-4 py-3 text-xs text-ink-600">Refunds are reviewed by the clinic and normally reach you within 2 banking days after approval.</p>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setCancelOpen(false)} className="btn-outline">Keep order</button>
              <button disabled={cancelling} className="btn-danger">{cancelling ? 'Sending...' : 'Send request'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
