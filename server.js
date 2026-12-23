// Serves the page and introduces browsers to each other. Files never pass through here.
import { createServer } from 'node:http'
import { readdirSync, readFileSync } from 'node:fs'
import { extname } from 'node:path'

const MAX_MESSAGE = 64 * 1024
const MAX_PEERS = 100
const AWAY = 5 * 60_000 // how long a room waits for a sender whose page went quiet, as when a phone switches apps
const ID = /^[\w-]{22}$/
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp4': 'video/mp4',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
}
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-cache',
}

// STUN only tells a browser its public address. Add a TURN server here for networks that block direct connections.
const iceServers = JSON.parse(process.env.ICE_SERVERS
  ?? '[{"urls":["stun:stun.cloudflare.com:3478","stun:stun.l.google.com:19302"]}]')

// Read once at startup, so a request path can never reach another file on disk.
const dir = new URL('./public/', import.meta.url)
const files = new Map(readdirSync(dir).map(name =>
  ['/' + name, { body: readFileSync(new URL(name, dir)), type: TYPES[extname(name)] ?? 'application/octet-stream' }]))
files.set('/', files.get('/index.html'))

// shortcut: rooms live in this process's memory, move them to shared storage before running several instances.
const rooms = new Map()

const write = (res, text) => res.writableEnded || res.write(text)
const emit = (res, data) => write(res, `data: ${JSON.stringify(data)}\n\n`)
const fail = (res, code) => res.writeHead(code, HEADERS).end()

function listen(res, room, id, isHost) {
  let r = rooms.get(room)
  if (isHost) {
    if (r && r.hostId !== id) return fail(res, 409)
    if (!r) rooms.set(room, r = { hostId: id, peers: new Map() })
    clearTimeout(r.away)
    r.host?.end()
    r.host = res
  } else {
    if (!r?.host) return fail(res, 404)
    if (r.peers.size >= MAX_PEERS) return fail(res, 429)
    r.peers.get(id)?.end()
    r.peers.set(id, res)
  }
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
  write(res, 'retry: 1000\n')
  emit(res, { iceServers })
  const heartbeat = setInterval(() => write(res, ':\n\n'), 15_000)
  res.on('close', () => {
    clearInterval(heartbeat)
    if (r.host === res) {
      r.host = null
      r.away = setTimeout(() => close(room, r), AWAY).unref() // a room waiting for its sender doesn't keep a stopped server running
    } else if (r.peers.get(id) === res) r.peers.delete(id)
  })
}

// The sender's page said goodbye, or never came back: tell everyone and forget the room.
function close(room, r, bye) {
  if (rooms.get(room) !== r) return
  rooms.delete(room)
  clearTimeout(r.away)
  r.host?.end()
  r.host = null
  for (const peer of r.peers.values()) {
    if (bye) emit(peer, { msg: '{"bye":1}' })
    peer.end()
  }
}

async function relay(req, res, room, id, to) {
  let msg = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    msg += part
    if (msg.length > MAX_MESSAGE) return fail(res, 413)
  }
  const r = rooms.get(room)
  if (to && r?.hostId === id && r.peers.has(to)) emit(r.peers.get(to), { msg })
  else if (!to && r?.host && r.peers.has(id)) emit(r.host, { msg, from: id })
  else return fail(res, 404)
  fail(res, 204)
}

function sendFile(req, res, { body, type }) {
  const headers = { ...HEADERS, 'Content-Type': type, 'Accept-Ranges': 'bytes' }
  if (type === 'video/mp4' || type === 'image/jpeg') headers['Cache-Control'] = 'public, max-age=86400'
  // Safari plays a video only if the server can send parts of it.
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  if (!range) return res.writeHead(200, headers).end(body)
  const from = Number(range[1]), to = Math.min(Number(range[2] || Infinity), body.length - 1)
  if (from > to) return res.writeHead(416, { ...headers, 'Content-Range': `bytes */${body.length}` }).end()
  res.writeHead(206, { ...headers, 'Content-Range': `bytes ${from}-${to}/${body.length}` }).end(body.subarray(from, to + 1))
}

export const server = createServer((req, res) => {
  if (!URL.canParse(req.url, 'http://localhost')) return fail(res, 400)
  const { pathname, searchParams: q } = new URL(req.url, 'http://localhost')
  if (pathname === '/signal') {
    const room = q.get('room'), id = q.get('id')
    if (!ID.test(room) || !ID.test(id)) return fail(res, 400)
    if (req.method === 'GET') return listen(res, room, id, q.has('host'))
    if (req.method === 'POST' && q.has('bye')) {
      const r = rooms.get(room)
      if (r?.hostId !== id) return fail(res, 404) // only the sender knows its own id
      close(room, r, true)
      return fail(res, 204)
    }
    if (req.method === 'POST') return relay(req, res, room, id, q.get('to')).catch(() => res.destroy())
    return fail(res, 405)
  }
  const file = files.get(pathname)
  if (!file) return fail(res, 404)
  sendFile(req, res, file)
})

if (import.meta.main ?? process.argv[1]?.endsWith('server.js')) {
  const port = process.env.PORT ?? 3000
  server.listen(port, () => console.log(`Drop-it is running at http://localhost:${port}`))
}
