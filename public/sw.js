// Turns a running transfer into a normal browser download, so large files go to disk and not into memory.
const downloads = new Map()

self.oninstall = () => self.skipWaiting()
self.onactivate = e => e.waitUntil(self.clients.claim())

self.onmessage = ({ data, ports: [port] }) => {
  if (!port) return // keep-alive ping
  const queue = []
  let wake
  port.onmessage = e => { queue.push(e.data); wake?.() }
  const body = new ReadableStream({
    async pull(controller) {
      while (!queue.length) await new Promise(resolve => { wake = resolve })
      const item = queue.shift()
      if (item === 'end') return controller.close()
      if (item === 'abort') return controller.error(new Error('Transfer interrupted'))
      const size = item.byteLength
      controller.enqueue(new Uint8Array(item))
      port.postMessage(size)
    },
    cancel() { port.postMessage('cancel') },
  })
  downloads.set(data.id, { body, name: data.name, size: data.size })
  port.postMessage('ready')
}

self.onfetch = e => {
  const id = new URL(e.request.url).pathname.split('/dl/')[1]
  const file = downloads.get(id)
  if (!file) return
  downloads.delete(id)
  const name = encodeURIComponent(file.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))
  // Always an attachment with a neutral type: a received file must never run as a page on this site.
  e.respondWith(new Response(file.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${name}`,
      'Content-Length': file.size,
    },
  }))
}
