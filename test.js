import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { get } from 'node:http'
import { after, before, test } from 'node:test'
import { server } from './server.js'
import { createFilm, LENGTH } from './public/welcome.js'
import { spot } from './public/globe.js'
import { herePlace } from './public/place.js'
import { qr } from './public/qr.js'
import { createHash } from 'node:crypto'
import { deriveKey, randomId, randomPin, roomFor, seal, unseal } from './public/crypto.js'

let base
before(() => new Promise(resolve => server.listen(0, () => {
  base = `http://localhost:${server.address().port}`
  resolve()
})))
after(() => { server.closeAllConnections(); server.close() })

const signal = (query, options) => fetch(`${base}/signal?${new URLSearchParams(query)}`, options)
async function listen(query) {
  const abort = new AbortController()
  const res = await signal(query, { signal: abort.signal })
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let text = ''
  const next = async () => {
    while (!/^data: .*\n\n/m.test(text)) text += (await reader.read()).value
    const [message, data] = text.match(/^data: (.*)\n\n/m)
    text = text.slice(text.indexOf(message) + message.length)
    return JSON.parse(data)
  }
  assert.ok((await next()).iceServers)
  return { next, reader, close: () => abort.abort() }
}

test('a sealed handshake opens only with the same secret and PIN, and not after tampering', async () => {
  const secret = randomId(), key = await deriveKey(secret, '012345')
  const box = await seal(key, { sdp: 'é' })
  assert.deepEqual(await unseal(await deriveKey(secret, '012345'), box), { sdp: 'é' })
  await assert.rejects(unseal(await deriveKey(secret, '012346'), box))
  await assert.rejects(unseal(await deriveKey(secret), box))
  await assert.rejects(unseal(key, box.slice(0, -4) + (box.endsWith('AAAA') ? 'BBBB' : 'AAAA')))
  assert.match(randomPin(), /^\d{6}$/)
  assert.ok(!(await roomFor(secret)).includes(secret))
})

test('messages go only between the sender and the named receiver', async () => {
  const room = randomId(), host = randomId(), ann = randomId(), bob = randomId()
  assert.equal((await signal({ room, id: ann })).status, 404)
  const h = await listen({ room, id: host, host: 1 })
  assert.equal((await signal({ room, id: ann, host: 1 })).status, 409)
  const a = await listen({ room, id: ann }), b = await listen({ room, id: bob })

  await signal({ room, id: ann }, { method: 'POST', body: 'one\n\ntwo' })
  assert.deepEqual(await h.next(), { msg: 'one\n\ntwo', from: ann })
  await signal({ room, id: host, to: bob }, { method: 'POST', body: 'reply' })
  assert.deepEqual(await b.next(), { msg: 'reply' }) // the sender's id stays private

  assert.equal((await signal({ room, id: ann, to: bob }, { method: 'POST', body: 'x' })).status, 404)
  assert.equal((await signal({ room, id: randomId() }, { method: 'POST', body: 'x' })).status, 404)
  assert.equal((await signal({ room, id: ann }, { method: 'POST', body: 'x'.repeat(70_000) })).status, 413)

  h.close() // the sender's page went quiet: receivers wait, newcomers are turned away, the sender can come back
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal((await signal({ room, id: randomId() })).status, 404)
  assert.equal((await signal({ room, id: ann }, { method: 'POST', body: 'x' })).status, 404)
  const back = await listen({ room, id: host, host: 1 })
  await signal({ room, id: ann }, { method: 'POST', body: 'still here' })
  assert.deepEqual(await back.next(), { msg: 'still here', from: ann })

  assert.equal((await signal({ room, id: ann, bye: 1 }, { method: 'POST' })).status, 404) // only the sender can end it
  assert.equal((await signal({ room, id: host, bye: 1 }, { method: 'POST' })).status, 204)
  assert.deepEqual(await a.next(), { msg: '{"bye":1}' })
  assert.equal((await a.reader.read()).done, true)
  assert.equal((await signal({ room, id: ann })).status, 404)
  back.close()
  b.close()
})

test('only files in public are served', async () => {
  assert.equal((await fetch(base)).status, 200)
  for (const name of readdirSync(new URL('./public/', import.meta.url))) assert.equal((await fetch(`${base}/${name}`)).status, 200, name)
  for (const path of ['/server.js', '/..%2fserver.js', '/dl/x']) assert.equal((await fetch(base + path)).status, 404)
  // fetch would tidy this path up, so send it raw.
  const malformed = await new Promise(resolve => get({ port: server.address().port, path: '//' }, resolve))
  assert.equal(malformed.statusCode, 400)
})

test('the video can be fetched in parts', async () => {
  const part = async range => {
    const res = await fetch(`${base}/demo.mp4`, { headers: { range } })
    return [res.status, res.headers.get('content-range'), (await res.arrayBuffer()).byteLength]
  }
  const size = (await (await fetch(`${base}/demo.mp4`)).arrayBuffer()).byteLength
  assert.deepEqual(await part('bytes=0-1'), [206, `bytes 0-1/${size}`, 2])
  assert.deepEqual(await part(`bytes=${size - 5}-`), [206, `bytes ${size - 5}-${size - 1}/${size}`, 5])
  assert.deepEqual(await part(`bytes=${size}-`), [416, `bytes */${size}`, 0])
})

test('the welcome film never jumps and shows each city facing the viewer', () => {
  const film = createFilm({ city: 'Kolkata', country: 'India', lat: 22.57, lon: 88.36 }), seen = new Set()
  let before
  for (let time = 0; time < LENGTH * 4; time += .05) {
    const shot = film.at(time, 16 / 9)
    if (before) for (const key of ['x', 'y', 'size', 'yaw', 'pitch']) assert.ok(Math.abs(shot[key] - before[key]) < .12, `${key} jumps at ${time}`)
    if (before) assert.ok(shot.yaw >= before.yaw, 'the Earth turns one way')
    before = shot
    const place = shot[shot.caption]
    if (!place) continue
    seen.add(place.city)
    // the same turns as globe.rotation.set(pitch, yaw, 0)
    const { x, y, z } = spot(place.lat, place.lon), side = x * Math.sin(-shot.yaw) + z * Math.cos(shot.yaw)
    assert.ok(y * Math.sin(shot.pitch) + side * Math.cos(shot.pitch) > .35, `${place.city} is in view`)
  }
  assert.ok(seen.size >= 5) // another city each round
})

test('a city saved on this device is used instead of the time zone guess', async () => {
  const kyoto = { city: 'Kyoto', country: 'Japan', lat: 35.01, lon: 135.77 }
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => JSON.stringify(kyoto) }, configurable: true })
  try { assert.deepEqual(await herePlace(), kyoto) } finally { delete globalThis.localStorage }
})

test('the QR code of a link matches one that two scanners read back correctly', () => {
  // Checked with the macOS Vision and Core Image readers, as were all sizes 1 to 10 and all eight masks.
  const code = qr('https://drop-it-5z9f.onrender.com/#Xk3_pQ9vL2mN8rT4wY6zA1')
  assert.equal(code.length, 33)
  assert.equal(createHash('sha256').update(code.map(row => row.map(Number).join('')).join('\n')).digest('hex'), '4c093d556901c8252124e6efbef369b6d71b3c9270b29d20eddc1a887375c0be')
  assert.equal(qr('x'.repeat(213)).length, 57)
  assert.throws(() => qr('x'.repeat(214)))
})
