import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  paginateListObjectsV2
} from '@aws-sdk/client-s3'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, PutCommand, paginateQuery } from '@aws-sdk/lib-dynamodb'

const { S3_BUCKET: bucket, AWS_REGION: region, DYNAMODB_TABLE: table } = process.env
export const cloud = Boolean(bucket)
const directory = fileURLToPath(new URL('./uploads/', import.meta.url))
const prefix = 'images/'
const gallery = 'main'

if (table && !cloud) throw new Error('Set S3_BUCKET to use DynamoDB metadata')
if (cloud && !region) throw new Error('Set AWS_REGION to the S3 bucket region in .env')
if (!cloud) await mkdir(directory, { recursive: true })

const client = cloud ? new S3Client({ region }) : null
const database = table ? DynamoDBDocumentClient.from(new DynamoDBClient({ region })) : null

export function describe(id) {
  const match = /^(\d{13})-([a-f0-9-]{36})-(\d{1,8})-([A-Za-z0-9_-]{1,400})\.(png|jpeg|webp|gif)$/.exec(id)
  if (!match) return
  return {
    id, date: Number(match[1]), size: Number(match[3]),
    name: Buffer.from(match[4], 'base64url').toString(), type: 'image/' + match[5]
  }
}

export async function saveMetadata(image) {
  if (!database) throw new Error('Set DYNAMODB_TABLE to import metadata')
  try {
    await database.send(new PutCommand({
      TableName: table,
      Item: { gallery, ...image, s3Key: prefix + image.id }
    }))
  } catch (error) {
    console.error('Metadata write failed for ' + image.id + '. Run npm run import:metadata to retry.')
    throw error
  }
}

export async function save(image, bytes) {
  const { id, type } = image
  if (!cloud) return writeFile(join(directory, id), bytes, { flag: 'wx' })

  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: prefix + id,
    Body: bytes,
    ContentType: type
  }))
  if (database) await saveMetadata(image)
}

export async function load(id) {
  if (!cloud) return readFile(join(directory, id))

  const { Body } = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: prefix + id
  }))
  return Buffer.from(await Body.transformToByteArray())
}

export async function listIds() {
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

export async function listImages() {
  if (!database) {
    return (await listIds()).map(describe).filter(Boolean).sort((a, b) => b.date - a.date)
  }

  const images = []
  const pages = paginateQuery({ client: database }, {
    TableName: table,
    KeyConditionExpression: '#gallery = :gallery',
    ExpressionAttributeNames: { '#gallery': 'gallery' },
    ExpressionAttributeValues: { ':gallery': gallery },
    ScanIndexForward: false,
    ConsistentRead: true
  })
  for await (const page of pages) {
    for (const { id, date, size, name, type } of page.Items ?? []) {
      images.push({ id, date, size, name, type })
    }
  }
  return images
}
