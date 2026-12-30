import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  paginateListObjectsV2
} from '@aws-sdk/client-s3'

const { S3_BUCKET: bucket, AWS_REGION: region } = process.env
export const cloud = Boolean(bucket)
const directory = fileURLToPath(new URL('./uploads/', import.meta.url))
const prefix = 'images/'

if (cloud && !region) throw new Error('Set AWS_REGION to the S3 bucket region in .env')
if (!cloud) await mkdir(directory, { recursive: true })

const client = cloud ? new S3Client({ region }) : null

export async function save(id, bytes, type) {
  if (!cloud) return writeFile(join(directory, id), bytes, { flag: 'wx' })

  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: prefix + id,
    Body: bytes,
    ContentType: type
  }))
}

export async function load(id) {
  if (!cloud) return readFile(join(directory, id))

  const { Body } = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: prefix + id
  }))
  return Buffer.from(await Body.transformToByteArray())
}

export async function list() {
  if (!cloud) return readdir(directory)

  const ids = []
  const pages = paginateListObjectsV2({ client }, { Bucket: bucket, Prefix: prefix })
  for await (const page of pages) {
    for (const { Key } of page.Contents ?? []) {
      if (Key?.startsWith(prefix) && Key !== prefix) ids.push(Key.slice(prefix.length))
    }
  }
  return ids
}
