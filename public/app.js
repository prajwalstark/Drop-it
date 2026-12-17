import { randomId } from './crypto.js'
import { liquid } from './liquid.js'
import { receive, share } from './peer.js'

const $ = id => document.getElementById(id)
const scene = liquid($('liquid'), $('drop'))
const ROUTES = {
  local: 'Connected directly on the same network.',
  direct: 'Connected directly over the internet.',
  relay: 'Connected through a relay that can’t read the files.',
}

function formatSize(n) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i++ }
  return `${i && n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}
const count = n => n === 1 ? '1 file' : `${n} files`
const sum = (list, key) => list.reduce((total, item) => total + item[key], 0)

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

let noticeTimer
function notice(text) {
  $('notice').textContent = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { $('notice').textContent = '' }, 6000)
}

let transferring = () => false
addEventListener('beforeunload', e => { if (transferring()) e.preventDefault() })
addEventListener('hashchange', () => { if (location.hash !== '#how') location.reload() })

// A phone that falls asleep drops the connection.
const stayAwake = () => document.hidden || navigator.wakeLock?.request('screen').catch(() => {})

const secret = location.hash.slice(1)
if (/^[\w-]{22}$/.test(secret)) startReceiving()
else startSharing()

function startSharing() {
  const files = new Map()
  let session, queued

  function draw() {
    queued = null
    if (!session) return
    $('share-title').textContent = `${count(files.size)} ready to send`
    $('files').replaceChildren(...[...files].map(([id, file]) => el('li', {},
      el('b', { textContent: file.name }),
      el('small', { textContent: formatSize(file.size) }),
      el('button', {
        type: 'button', className: 'quiet', textContent: 'Remove', ariaLabel: `Remove ${file.name}`,
        onclick() { files.delete(id); session.filesChanged(); draw() },
      }))))

    $('lock').checked = !!session.pin
    $('pin-box').hidden = !session.pin
    $('pin').textContent = session.pin
    $('pin-note').textContent = session.blocked
      ? 'Locked after too many wrong PINs. Make a new PIN to let people in again.'
      : 'Send the PIN separately from the link. Anyone already connected stays connected.'

    const peers = [...session.peers.values()].map((peer, i) => {
      const open = peer.jobs.filter(job => job.open)
      const done = peer.jobs.filter(job => job.size === job.acked).length
      return { name: `Receiver ${i + 1}`, route: peer.route, open, done, failed: peer.jobs.some(job => job.failed),
        progress: open.length ? sum(open, 'acked') / (sum(open, 'size') || 1) : Number(done > 0) }
    })
    $('peers').replaceChildren(...peers.map(peer => {
      const text = !peer.route ? 'connecting'
        : peer.failed ? 'stopped because a file was moved or changed. Remove it and add it again.'
        : peer.open.length ? `receiving, ${Math.floor(peer.progress * 100)}%`
        : peer.done ? `${count(peer.done)} delivered`
        : 'connected'
      return el('li', {}, `${peer.name}: ${text}`,
        ...peer.open.length ? [el('progress', { value: peer.progress, ariaLabel: peer.name })] : [])
    }))
    $('share-status').textContent = !session.online ? 'Reconnecting. New people can’t join until this is back.'
      : peers.length ? 'Keep this tab open until everyone has their files.'
      : 'Waiting for someone to open the link. Keep this tab open.'
    scene.state.peers = peers.map(p => ({ linked: !!p.route, busy: p.open.length > 0, progress: p.progress }))
  }
  const redraw = () => { queued ??= requestAnimationFrame(draw) }
  transferring = () => [...session?.peers.values() ?? []].some(peer => peer.jobs.some(job => job.open))

  async function add(list) {
    if (!list.length) return
    for (const file of list) files.set(randomId(), file)
    scene.splash()
    if (!session) {
      document.body.dataset.view = 'share'
      $('drop-title').textContent = 'Drop more'
      $('drop-action').textContent = 'Add files'
      session = await share(files, redraw)
      $('link').value = `${location.origin}/#${session.secret}`
      stayAwake()
      document.addEventListener('visibilitychange', stayAwake)
    }
    session.filesChanged()
    draw()
  }

  $('picker').onchange = e => { add([...e.target.files]); e.target.value = '' }
  addEventListener('dragover', e => { e.preventDefault(); scene.state.drag = { x: e.clientX, y: e.clientY } })
  addEventListener('dragleave', e => { if (!e.relatedTarget) scene.state.drag = null })
  addEventListener('drop', e => {
    e.preventDefault()
    scene.state.drag = null
    const items = [...e.dataTransfer.items].filter(item => item.kind === 'file')
    const usable = items.filter(item => !item.webkitGetAsEntry?.()?.isDirectory)
    if (usable.length < items.length) notice('Folders can’t be sent as they are. Zip the folder and drop the zip.')
    add(usable.map(item => item.getAsFile()))
  })

  const copy = (button, text) => {
    const label = button.textContent
    navigator.clipboard.writeText(text()).then(() => {
      button.textContent = 'Copied'
      setTimeout(() => { button.textContent = label }, 1500)
    }, () => notice('Your browser blocked copying. Select the text and copy it yourself.'))
  }
  $('copy-link').onclick = e => copy(e.target, () => $('link').value)
  $('copy-pin').onclick = e => copy(e.target, () => session.pin)
  $('link').onfocus = e => e.target.select()
  $('lock').onchange = e => session.setPin(e.target.checked)
  $('new-pin').onclick = () => session.setPin(true)
}

async function startReceiving() {
  document.body.dataset.view = 'receive'
  document.title = 'Files for you on Drop-it'
  const peer = { linked: false, busy: false, inward: true, progress: 0 }
  scene.state.peers = [peer]
  const rows = new Map()
  let ended = false
  const say = (title, status, drop) => {
    $('receive-title').textContent = title
    $('receive-status').textContent = status
    $('drop-state').textContent = drop
  }

  function update() {
    const active = [...rows.values()].filter(row => row.busy)
    peer.busy = active.length > 0
    if (active.length) {
      peer.progress = sum(active, 'saved') / (sum(active, 'size') || 1)
      $('drop-state').textContent = `${Math.floor(peer.progress * 100)}%`
    } else if (!ended) $('drop-state').textContent = [...rows.values()].some(row => row.done) ? 'Done' : 'Connected'
    $('download-all').disabled = peer.busy || ended
  }
  transferring = () => peer.busy

  function addRow(file) {
    const size = el('small', { textContent: formatSize(file.size) })
    const button = el('button', { type: 'button', textContent: 'Download', ariaLabel: `Download ${file.name}` })
    const bar = el('progress', { value: 0, hidden: true, ariaLabel: file.name })
    const row = { node: el('li', {}, el('b', { textContent: file.name }), size, button, bar), button, size: file.size, saved: 0 }
    row.start = async () => {
      Object.assign(row, { busy: true, done: false, saved: 0 })
      button.disabled = true
      bar.hidden = false
      update()
      try {
        await session.download(file, saved => {
          row.saved = saved
          bar.value = saved / file.size
          size.textContent = `${formatSize(saved)} of ${formatSize(file.size)}`
          update()
        })
        row.done = true
        size.textContent = `${formatSize(file.size)}, saved to your downloads`
        scene.splash()
      } catch (error) {
        size.textContent = error.message === 'no-service-worker'
          ? 'This window can’t save large downloads. Open the link in a normal, non-private browser window.'
          : error.message === 'cancelled' ? 'Download cancelled.'
          : 'The transfer was interrupted, so this file is incomplete.'
      }
      row.busy = false
      bar.hidden = true
      button.disabled = ended
      button.textContent = 'Download again'
      update()
    }
    button.onclick = row.start
    rows.set(file.id, row)
    return row
  }

  const session = await receive(secret, {
    pin(left, wrong) {
      peer.linked = false
      $('pin-form').hidden = !left
      if (!left) return say('This link is locked', 'There were too many wrong PINs. Ask the sender for a new PIN, then open the link again.', 'Locked')
      say('Enter the PIN', wrong ? `That PIN didn’t match. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'The sender locked these files. Ask them for the six-digit PIN.', 'Locked')
      $('pin-input').value = ''
      $('pin-input').focus()
    },
    files(list) {
      $('pin-form').hidden = true
      if (!peer.linked) { peer.linked = true; scene.splash() }
      $('receive-title').textContent = list.length ? `${count(list.length)} for you` : 'No files here right now'
      const ids = new Set(list.map(file => file.id))
      for (const [id, row] of rows) if (!ids.has(id) && !row.busy) rows.delete(id)
      $('incoming').replaceChildren(...list.map(file => (rows.get(file.id) ?? addRow(file)).node))
      $('download-all').hidden = list.length < 2
      update()
    },
    route(route) { $('receive-status').textContent = ROUTES[route] },
    gone(reason) {
      ended = true
      peer.linked = false
      $('pin-form').hidden = true
      $('retry').hidden = false
      for (const row of rows.values()) row.button.disabled = true
      $('download-all').disabled = true
      if (reason === 'offline') say('The sender isn’t online', 'These files are only available while the sender keeps their tab open. Ask them to open it, or to send a new link.', 'Offline')
      if (reason === 'closed') say('The sender has left', 'Files you already saved are yours to keep. The rest are no longer available.', 'Closed')
      if (reason === 'blocked') say('No direct route found', 'One of the two networks blocks direct connections. Try another network, such as a phone hotspot.', 'Blocked')
    },
  })

  $('pin-form').onsubmit = e => {
    e.preventDefault()
    $('pin-form').hidden = true
    say('Checking the PIN', '', 'Connecting')
    session.enterPin($('pin-input').value)
  }
  $('download-all').onclick = async () => {
    for (const row of [...rows.values()]) if (!row.done && !ended) await row.start()
  }
  $('retry').onclick = () => location.reload()
  stayAwake()
  document.addEventListener('visibilitychange', stayAwake)
}
