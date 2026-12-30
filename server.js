import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { loadEnvFile } from 'node:process'
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs'

try {
  loadEnvFile(new URL('./.env', import.meta.url))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const { cloud, save, load, listImages, describe } = await import('./storage.js')
const queueUrl = process.env.SQS_QUEUE_URL
if (queueUrl && (!cloud || !process.env.DYNAMODB_TABLE)) {
  throw new Error('SQS_QUEUE_URL requires S3_BUCKET and DYNAMODB_TABLE')
}
const sqs = queueUrl ? new SQSClient({ region: process.env.AWS_REGION }) : null
const port = Number(process.env.PORT || 80)
const host = process.env.HOST || '127.0.0.1'
const hostNames = ['localhost', '127.0.0.1', process.env.PUBLIC_HOST].filter(Boolean)
const allowedHosts = new Set(hostNames.map(name => name + ':' + port))
if (port === 80) hostNames.forEach(name => allowedHosts.add(name))
const limit = 10 * 1024 * 1024
const assets = new Map()
for (const [path, file, type] of [
  ['/', 'index.html', 'text/html'],
  ['/style.css', 'style.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript']
]) {
  assets.set(path, [type + '; charset=utf-8', await readFile(new URL(file, import.meta.url))])
}

function format(bytes) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png'
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpeg'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'gif'
}

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'")
  function send(status, type, data) {
    res.writeHead(status, { 'Content-Type': type })
    res.end(data)
  }
  const json = (status, data) => send(status, 'application/json', JSON.stringify(data))
  const fail = (status, error) => json(status, { error })
  try {
    if (!allowedHosts.has(req.headers.host)) return fail(403, 'Invalid host')
    if (req.method === 'GET' && assets.has(req.url)) return send(200, ...assets.get(req.url))
    if (req.method === 'GET' && req.url === '/api/images') {
      const images = await listImages()
      return json(200, { cloud, images })
    }
    if (req.method === 'GET' && req.url.startsWith('/images/')) {
      const image = describe(req.url.slice(8))
      if (!image) return fail(404, 'Image unavailable')
      const bytes = await load(image.id)
      if ('image/' + format(bytes) !== image.type) return fail(415, 'Invalid image')
      res.setHeader('Cache-Control', 'private, max-age=3600')
      return send(200, image.type, bytes)
    }
    if (req.method === 'POST' && req.url === '/api/images') {
      if (!req.headers['x-image-name'] || req.headers['sec-fetch-site'] === 'cross-site') return fail(403, 'Invalid upload')
      if (Number(req.headers['content-length']) > limit) return fail(413, 'Maximum size is 10 MB')
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > limit) return fail(413, 'Maximum size is 10 MB')
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      const extension = format(bytes)
      if (!extension) return fail(415, 'Select a JPEG, PNG, GIF or WebP image')
      const name = Buffer.from(req.headers['x-image-name'], 'base64url')
      if (!name.length || name.length > 300) return fail(400, 'Invalid filename')
      const id = [Date.now(), randomUUID(), size, name.toString('base64url')].join('-') + '.' + extension
      const image = describe(id)
      await save(image, bytes)
      if (sqs) {
        try {
          await sqs.send(new SendMessageCommand({
            QueueUrl: queueUrl,
            MessageBody: JSON.stringify({ id: image.id })
          }))
        } catch (error) {
          console.error('Could not confirm conversion job for ' + id, error.message)
          return json(503, { error: 'Image saved, but JPEG conversion could not be confirmed.', id })
        }
      }
      return json(201, image)
    }
    fail(404, 'Page unavailable')
  } catch (error) {
    console.error(error.message)
    fail(503, 'Storage unavailable. Check your connection and settings.')
  }
}).listen(port, host, () => console.log('Frame listening on ' + host + ':' + port + (cloud ? ' (S3)' : ' (local)')))
