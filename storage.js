import { createHash, createHmac } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { S3_BUCKET: bucket, AWS_REGION: region, AWS_ACCESS_KEY_ID: access,
  AWS_SECRET_ACCESS_KEY: secret, AWS_SESSION_TOKEN: token } = process.env
export const cloud = Boolean(bucket)
const directory = fileURLToPath(new URL('./uploads/', import.meta.url))
if (cloud) {
  if (!access || !secret || !/^[a-z0-9-]+$/.test(region) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('Check the S3 bucket, AWS region and credentials in .env')
  }
} else {
  if (access || secret || token || region) throw new Error('Set S3_BUCKET to enable cloud storage')
  await mkdir(directory, { recursive: true })
}

const hash = data => createHash('sha256').update(data).digest('hex')
const sign = (key, data) => createHmac('sha256', key).update(data).digest()
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())

async function request(method, key = '', body, type, query = '') {
  const host = bucket + '.s3.' + region + '.amazonaws.com'
  const path = '/' + key
  const time = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
  const date = time.slice(0, 8)
  const scope = date + '/' + region + '/s3/aws4_request'
  const headers = {
    host,
    'x-amz-date': time,
    'x-amz-content-sha256': hash(body || '')
  }
  if (token) headers['x-amz-security-token'] = token
  if (type) headers['content-type'] = type
  const names = Object.keys(headers).sort()
  const canonical = [method, path, query, names.map(name => name + ':' + headers[name] + '\n').join(''),
    names.join(';'), headers['x-amz-content-sha256']].join('\n')
  const signingKey = [date, region, 's3', 'aws4_request'].reduce(sign, 'AWS4' + secret)
  const signature = sign(signingKey, ['AWS4-HMAC-SHA256', time, scope, hash(canonical)].join('\n')).toString('hex')
  headers.authorization = 'AWS4-HMAC-SHA256 Credential=' + access + '/' + scope +
    ', SignedHeaders=' + names.join(';') + ', Signature=' + signature
  const response = await fetch('https://' + host + path + (query ? '?' + query : ''), {
    method, headers, body, redirect: 'error', signal: AbortSignal.timeout(30000)
  })
  if (!response.ok) {
    await response.body.cancel()
    throw new Error('S3 returned ' + response.status)
  }
  return response
}

export async function save(id, bytes, type) {
  if (!cloud) return writeFile(join(directory, id), bytes, { flag: 'wx' })
  const response = await request('PUT', 'images/' + id, bytes, type)
  await response.body.cancel()
}

export async function load(id) {
  if (!cloud) return readFile(join(directory, id))
  const response = await request('GET', 'images/' + id)
  return Buffer.from(await response.arrayBuffer())
}

export async function list() {
  if (!cloud) return readdir(directory)
  const ids = []
  let cursor = ''
  do {
    const query = cursor + 'list-type=2&prefix=images%2F'
    const xml = await (await request('GET', '', undefined, undefined, query)).text()
    for (const match of xml.matchAll(/<Key>images\/([^<]+)<\/Key>/g)) ids.push(match[1])
    const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)
    cursor = next ? 'continuation-token=' + encode(next[1].replaceAll('&amp;', '&')) + '&' : ''
  } while (cursor)
  return ids
}
