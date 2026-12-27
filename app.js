const byId = id => document.getElementById(id)
const gallery = byId('gallery')
const status = byId('status')
const drop = byId('drop')
const picker = byId('files')
const dialog = document.querySelector('dialog')
const images = []
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
let ready = false

async function request(options) {
  const response = await fetch('/api/images', options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

function preview(image) {
  const url = '/images/' + image.id
  byId('preview').src = url
  byId('preview').alt = image.name
  byId('caption').textContent = image.name
  byId('details').textContent = date.format(image.date) + ' · ' + Math.ceil(image.size / 1024).toLocaleString() + ' KB'
  byId('download').href = url
  byId('download').download = image.name
  dialog.showModal()
}

function render() {
  const search = byId('query').value.trim().toLowerCase()
  const results = images.filter(image => image.name.toLowerCase().includes(search))
  byId('count').textContent = results.length
  byId('empty').hidden = results.length > 0 || !ready
  byId('message').textContent = search ? 'No matching images' : 'No images yet'
  byId('hint').textContent = search ? 'Try another filename.' : 'Your uploaded images will appear here.'
  gallery.replaceChildren(...results.map(image => {
    const card = document.createElement('button')
    const thumb = document.createElement('img')
    thumb.loading = 'lazy'
    thumb.src = '/images/' + image.id
    thumb.alt = ''
    const title = document.createElement('strong')
    title.textContent = image.name
    const info = document.createElement('small')
    info.textContent = date.format(image.date)
    card.append(thumb, title, info)
    card.onclick = () => preview(image)
    return card
  }))
}

async function upload(files) {
  if (!files.length) return
  const errors = []
  let saved = 0
  for (const file of files) {
    status.textContent = 'Uploading ' + file.name + '…'
    try {
      if (file.size > 10485760) throw new Error('Maximum size is 10 MB')
      const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Cannot read this image') })
      bitmap.close()
      const name = btoa(String.fromCharCode(...new TextEncoder().encode(file.name)))
      const image = await request({ method: 'POST', headers: { 'X-Image-Name': name }, body: file })
      images.unshift(image)
      saved++
      byId('query').value = ''
      render()
    } catch (error) {
      errors.push(file.name + ' — ' + error.message)
    }
  }
  status.textContent = [saved ? saved + (saved === 1 ? ' image uploaded' : ' images uploaded') : '', ...errors].filter(Boolean).join('\n')
}

let queue = Promise.resolve()
function enqueue(files) {
  const batch = Array.from(files)
  queue = queue.then(() => upload(batch))
}

byId('browse').onclick = () => picker.click()
picker.onchange = () => {
  enqueue(picker.files)
  picker.value = ''
}
byId('query').oninput = render
byId('close').onclick = () => dialog.close()
dialog.onclick = event => { if (event.target === dialog) dialog.close() }
document.ondragover = event => {
  event.preventDefault()
  drop.classList.toggle('active', drop.contains(event.target))
}
document.ondragleave = event => {
  if (!event.relatedTarget) drop.classList.remove('active')
}
document.ondrop = event => {
  event.preventDefault()
  drop.classList.remove('active')
  if (drop.contains(event.target)) enqueue(event.dataTransfer.files)
}

queue = request().then(data => {
  byId('storage').textContent = data.cloud ? 'Amazon S3' : 'Local storage'
  byId('storage').classList.toggle('cloud', data.cloud)
  images.push(...data.images)
  ready = true
  render()
}).catch(error => {
  byId('storage').textContent = 'Storage unavailable'
  status.textContent = error.message
})
