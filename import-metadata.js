import { describe, listIds, saveMetadata } from './storage.js'

if (!process.env.DYNAMODB_TABLE) throw new Error('Set DYNAMODB_TABLE before importing metadata')

let count = 0
for (const id of await listIds()) {
  const image = describe(id)
  if (!image) continue
  await saveMetadata(image)
  count++
}
console.log('Imported metadata for ' + count + ' images.')
