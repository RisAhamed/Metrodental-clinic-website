import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import crypto from 'node:crypto'
import { ApiError, bad } from './util.js'

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
// shortcut: Vercel request bodies are limited, so base64 uploads stay below 3 MB; use multipart/object storage for larger files.
const MAX_BYTES = 3 * 1024 * 1024

let client
function getClient() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !process.env.R2_BUCKET || !process.env.R2_PUBLIC_URL) {
    throw new ApiError(500, 'Image storage is not configured yet.')
  }
  client ??= new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  })
  return client
}

/**
 * Admin-only. The server uploads the photo to Cloudflare R2; the browser never contacts the
 * bucket, so bucket CORS is not required for this flow.
 */
export async function uploadImage({ contentType, size, data }) {
  const ext = TYPES[contentType]
  if (!ext) throw bad('Only JPG, PNG or WebP images are allowed')
  if (!Number.isFinite(size) || size <= 0) throw bad('Please choose an image')
  if (size > MAX_BYTES) throw new ApiError(413, 'Image is too large (max 3 MB)')
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw bad('Invalid image data')
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length !== size) throw bad('Image size did not match the upload')

  const key = `products/${Date.now()}-${crypto.randomBytes(5).toString('hex')}.${ext}`
  await getClient().send(new PutObjectCommand({
    Bucket: process.env.R2_BUCKET,
    Key: key,
    ContentType: contentType,
    Body: bytes,
  }))
  const base = process.env.R2_PUBLIC_URL.replace(/\/+$/, '')
  return { url: `${base}/${key}` }
}
