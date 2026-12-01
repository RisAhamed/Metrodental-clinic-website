import { apiHandler, webhookHandler } from '../../portal/server/http.js'

export const config = { api: { bodyParser: { sizeLimit: '8mb' } } }

export default function handler(req, res) {
  if (req.url?.split('?')[0] === '/api/payments/razorpay/webhook') {
    return webhookHandler(req, res)
  }
  return apiHandler(req, res)
}
