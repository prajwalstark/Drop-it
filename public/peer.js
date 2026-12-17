import { deriveKey, randomId, randomPin, roomFor, seal, unseal } from './crypto.js'

const CHUNK = 64 * 1024 // largest message every browser accepts
const READ = 1024 * 1024
const WINDOW = 8 * READ // unconfirmed bytes in flight, stays under Chrome's 16 MB send buffer
const MAX_WRONG_PINS = 10

function signaling(room, isHost, on) {
  const id = randomId()
  const url = extra => '/signal?' + new URLSearchParams({ room, id, ...extra })
  const link = {
    iceServers: [],
    send: (msg, to) => fetch(url(to && { to }), { method: 'POST', body: JSON.stringify(msg) }),
    close: () => link.events.close(),
  }
  const open = () => {
    link.events = new EventSource(url(isHost && { host: 1 }))
    link.events.onmessage = ({ data }) => {
      const { iceServers, msg, from } = JSON.parse(data)
      if (!iceServers) return on.message(JSON.parse(msg), from)
      link.iceServers = iceServers
      on.ready()
    }
    link.events.onerror = () => {
      const ended = link.events.readyState === EventSource.CLOSED
      if (ended && isHost) setTimeout(open, 3000)
      if (ended || isHost) on.lost()
    }
  }
  open()
  return link
}

// shortcut: sends all network candidates in one message, trickle them if connecting feels slow.
const gathered = pc => new Promise(resolve => {
  if (pc.iceGatheringState === 'complete') return resolve()
  pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && resolve()
  setTimeout(resolve, 3000)
})

const PRIVATE = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd]|fe80)/i

async function findRoute(pc) {
  const stats = await pc.getStats()
  const all = [...stats.values()]
  const pair = stats.get(all.find(s => s.type === 'transport')?.selectedCandidatePairId)
    ?? all.find(s => s.type === 'candidate-pair' && s.selected)
  const local = stats.get(pair?.localCandidateId), remote = stats.get(pair?.remoteCandidateId)
  if (local?.candidateType === 'relay' || remote?.candidateType === 'relay') return 'relay'
  // A host candidate with a hidden address was found by mDNS, which only works inside one network.
  const near = remote?.address ? PRIVATE.test(remote.address) : remote?.candidateType === 'host'
  return near ? 'local' : 'direct'
}

function sendFile(channel, file, job, onchange) {
  let sent = 0, busy = false
  channel.onmessage = async ({ data }) => {
    job.acked = Math.min(Number(data) || 0, sent)
    onchange()
    if (busy) return
    busy = true
    try {
      while (channel.readyState === 'open' && sent < file.size && sent - job.acked < WINDOW) {
        const part = await file.slice(sent, sent + READ).arrayBuffer()
        if (!part.byteLength) throw new Error('File changed on disk')
        for (let at = 0; at < part.byteLength; at += CHUNK) channel.send(part.slice(at, at + CHUNK))
        sent += part.byteLength
      }
    } catch {
      job.failed = channel.readyState === 'open' // the file became unreadable, not the receiver leaving
      channel.close()
    }
    busy = false
  }
  channel.onclose = () => { job.open = false; onchange() }
}

export async function share(files, onchange) {
  const secret = randomId()
  const peers = new Map()
  const newLock = pin => ({ pin, wrong: 0, key: deriveKey(secret, pin) })
  let lock = newLock('')

  const drop = (id, peer) => {
    peer.pc.close()
    if (peers.get(id) === peer) peers.delete(id)
    onchange()
  }
  const list = () => JSON.stringify([...files].map(([id, f]) => ({ id, name: f.name, size: f.size })))

  async function answer(box, id) {
    const tried = lock
    if (tried.wrong >= MAX_WRONG_PINS) return link.send({ locked: true, left: 0 }, id)
    // Count the try before the slow part, so many guesses sent at once cannot slip past the limit.
    if (tried.pin) tried.wrong++
    let offer
    try {
      offer = await unseal(await tried.key, box)
    } catch {
      onchange()
      return link.send({ locked: true, left: MAX_WRONG_PINS - tried.wrong }, id)
    }
    if (tried.pin) tried.wrong--

    if (peers.has(id)) drop(id, peers.get(id))
    const pc = new RTCPeerConnection({ iceServers: link.iceServers })
    const peer = { pc, jobs: [], route: null }
    peers.set(id, peer)
    pc.onconnectionstatechange = async () => {
      if (pc.connectionState === 'failed') drop(id, peer)
      if (pc.connectionState === 'connected') { peer.route = await findRoute(pc); onchange() }
    }
    pc.ondatachannel = ({ channel }) => {
      if (channel.label === 'list') {
        peer.list = channel
        channel.onmessage = () => channel.send(list())
        channel.onclose = () => drop(id, peer)
        return
      }
      const file = files.get(channel.label)
      if (!file) return channel.close()
      const job = { size: file.size, acked: 0, open: true }
      peer.jobs.push(job)
      sendFile(channel, file, job, onchange)
    }
    await pc.setRemoteDescription(offer)
    await pc.setLocalDescription()
    await gathered(pc)
    link.send({ box: await seal(await tried.key, pc.localDescription) }, id)
    onchange()
  }

  // Tell receivers right away. Without this they wait about 15 seconds for the connection to time out.
  addEventListener('pagehide', () => { for (const { pc } of peers.values()) pc.close() })

  const self = {
    secret, peers, online: false,
    get pin() { return lock.pin },
    get blocked() { return lock.wrong >= MAX_WRONG_PINS },
    setPin(on) { lock = newLock(on ? randomPin() : ''); onchange() },
    filesChanged() {
      for (const { list: channel } of peers.values()) if (channel?.readyState === 'open') channel.send(list())
    },
  }
  const link = signaling(await roomFor(secret), true, {
    ready() { self.online = true; onchange() },
    lost() { self.online = false; onchange() },
    message({ hi, box }, id) {
      if (hi) link.send({ locked: !!lock.pin, left: MAX_WRONG_PINS - lock.wrong }, id)
      if (box) answer(box, id).catch(console.error)
    },
  })
  return self
}

async function openDownload({ name, size }) {
  if (!navigator.serviceWorker) throw new Error('no-service-worker')
  await navigator.serviceWorker.register('/sw.js')
  const { active } = await navigator.serviceWorker.ready
  const { port1: port, port2 } = new MessageChannel()
  const id = randomId()
  const ready = new Promise(resolve => { port.onmessage = resolve })
  active.postMessage({ id, name, size }, [port2])
  await ready
  // Browsers stop an idle service worker after about 30 seconds, which would cut a slow download.
  const ping = setInterval(() => active.postMessage('ping'), 10_000)
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.src = '/dl/' + id
  document.body.append(frame)
  return { port, finish(how) { clearInterval(ping); port.postMessage(how) } }
}

// on: pin(triesLeft or null), files(list), route(route), gone(reason)
export async function receive(secret, on) {
  let pc, key, connected = false

  async function connect(pin) {
    key = await deriveKey(secret, pin)
    pc?.close()
    const mine = pc = new RTCPeerConnection({ iceServers: link.iceServers })
    const list = pc.createDataChannel('list')
    list.onopen = () => { connected = true; link.close(); list.send('') }
    list.onmessage = ({ data }) => on.files(JSON.parse(data))
    list.onclose = () => { if (mine === pc && connected) on.gone('closed') }
    pc.onconnectionstatechange = async () => {
      if (mine !== pc) return
      if (pc.connectionState === 'connected') on.route(await findRoute(pc))
      if (pc.connectionState === 'failed') on.gone(connected ? 'closed' : 'blocked')
    }
    await pc.setLocalDescription()
    await gathered(pc)
    link.send({ box: await seal(key, pc.localDescription) })
  }

  let asked = false
  const link = signaling(await roomFor(secret), false, {
    ready() { link.send({ hi: 1 }) },
    lost() { if (!connected) { pc?.close(); on.gone('offline') } },
    async message({ box, locked, left }) {
      if (box) return pc.setRemoteDescription(await unseal(key, box))
      if (!locked) return connect('')
      on.pin(left, asked)
      asked = true
    },
  })

  addEventListener('pagehide', () => pc?.close())

  return {
    enterPin: connect,
    async download(file, onprogress) {
      const { port, finish } = await openDownload(file)
      const channel = pc.createDataChannel(file.id)
      channel.binaryType = 'arraybuffer'
      let got = 0, saved = 0, acked = 0
      try {
        await new Promise((resolve, reject) => {
          if (!file.size) return resolve()
          channel.onopen = () => channel.send('0')
          channel.onclose = () => reject(new Error('interrupted'))
          pc.addEventListener('connectionstatechange', () => pc.connectionState === 'failed' && channel.onclose?.())
          channel.onmessage = ({ data }) => {
            got += data.byteLength
            if (got > file.size) return reject(new Error('interrupted'))
            port.postMessage(data, [data])
          }
          port.onmessage = ({ data }) => {
            if (data === 'cancel') return reject(new Error('cancelled'))
            saved += data
            onprogress(saved)
            if (saved - acked >= READ / 2 || saved === file.size) {
              acked = saved
              if (channel.readyState === 'open') channel.send(String(acked))
            }
            if (saved === file.size) resolve()
          }
        })
        finish('end')
      } catch (error) {
        finish('abort')
        throw error
      } finally {
        channel.onclose = null
        channel.close()
      }
    },
  }
}
