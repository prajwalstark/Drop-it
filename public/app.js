import { randomId } from './crypto.js'
import { receive, share } from './peer.js'
import { qr } from './qr.js'
import { distance, findPlace, guessPlace, herePlace, locatePlace, savedPlace } from './place.js'

const $ = id => document.getElementById(id)
const scene = { welcome: !location.hash, caption: null, peers: [], drag: null, pointer: null, pressed: false, mood: null, night: false, letter: null }
// Loaded on the side, so sharing works before the 3D scene is ready and without WebGL.
import('./scene.js')
  .then(({ mount }) => mount($('scene'), $('drop'), scene))
  .then(() => document.documentElement.classList.add('in-3d'))
  .catch(error => { console.warn('Showing the simple version, the 3D scene could not start:', error.message) })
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

// Light or dark: follows the device until the person picks one.
const prefersDark = matchMedia('(prefers-color-scheme: dark)')
function applyTheme() {
  const { dataset, classList } = document.documentElement
  scene.night = dataset.theme ? dataset.theme === 'dark' : prefersDark.matches
  classList.toggle('night', scene.night)
  $('theme').ariaLabel = scene.night ? 'Switch to light mode' : 'Switch to dark mode'
}
prefersDark.addEventListener('change', applyTheme)
$('theme').onclick = () => {
  document.documentElement.dataset.theme = scene.night ? 'light' : 'dark'
  try { localStorage.setItem('theme', document.documentElement.dataset.theme) } catch {} // storage can be blocked
  applyTheme()
}
applyTheme()

// Switches between views with a short animation where the browser has it.
function change(update) {
  if (document.startViewTransition) document.startViewTransition(update).ready.catch(() => {}) // skipped, the view still changes
  else update()
}

let noticeTimer
function notice(text) {
  $('notice').textContent = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { $('notice').textContent = '' }, 6000)
}

let keepOpen = () => false // true while leaving would break something for someone
addEventListener('beforeunload', e => { if (keepOpen()) e.preventDefault() })
addEventListener('hashchange', () => location.reload())
// Scroll without touching the address, because for a receiver the part after # is the key to the files.
document.addEventListener('click', e => {
  const target = e.target.closest('a[href^="#"]')?.hash.slice(1)
  if (!target) return
  e.preventDefault()
  $(target).scrollIntoView()
})

addEventListener('pointermove', e => { scene.pointer = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null })
document.documentElement.addEventListener('pointerleave', () => { scene.pointer = null })
$('drop').addEventListener('pointerdown', () => { scene.pressed = true })
// Browsers show the focus ring on a file picker even after a mouse click, so keep it for keyboard use only.
addEventListener('pointerdown', () => $('drop').classList.add('by-pointer'), true)
addEventListener('keydown', () => $('drop').classList.remove('by-pointer'), true)
for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, () => { scene.pressed = false })

// A phone that falls asleep drops the connection.
function drawQr(link) {
  let dark
  try { dark = qr(link) } catch { return $('scan').hidden = true } // a very long web address won't fit
  const n = dark.length + 8 // scanners need four light squares of space all round
  $('qr').setAttribute('viewBox', `-4 -4 ${n} ${n}`)
  $('qr').firstElementChild.setAttribute('d', dark.flatMap((row, y) => row.flatMap((on, x) => on ? `M${x} ${y}h1v1h-1z` : [])).join(''))
}

const onPhone = () => matchMedia('(pointer: coarse)').matches // phones pause pages in other apps
const stayAwake = () => document.hidden || navigator.wakeLock?.request('screen').catch(() => {})

// ---- the welcome page: a film with words over it, and the way into the transfer page
// Each word is its own element, so they can come in one after the other.
function setWords(node, text) {
  const words = text.split(' ').map((word, i) => {
    const span = el('span', { textContent: word })
    span.style.setProperty('--i', i)
    return span
  })
  node.replaceChildren(...words.flatMap(span => [span, ' ']))
}
scene.caption = (caption, place) => {
  if (place) {
    setWords($('city-lead'), caption === 'home' ? 'Your plane could take off from' : 'and land in')
    setWords($('city-name'), [place.city, place.country].filter(Boolean).join(', '))
    $('city-name').offsetWidth // so the new words start out hidden
  }
  $('welcome').dataset.caption = caption
}
function enter() {
  if (!scene.welcome) return
  scene.welcome = false
  history.pushState(null, '', '#send') // Back returns to the welcome page
  document.documentElement.classList.add('landing')
  change(() => {
    if (document.body.dataset.view === 'welcome') document.body.dataset.view = 'idle' // a dropped file can be faster
    $('picker').focus({ preventScroll: true })
  })
}
for (const line of $('welcome').querySelectorAll('h1 span')) setWords(line, line.textContent)
$('host').textContent = location.host
$('enter').onclick = enter

const secret = location.hash.slice(1)
if (/^[\w-]{22}$/.test(secret)) startReceiving()
else startSharing()

function startSharing() {
  if (!scene.welcome) document.body.dataset.view = 'idle'
  const files = new Map()
  let session, queued

  const rows = new WeakMap() // peer -> its list item, reused so the progress bar can glide

  // Only when the files change, so a running transfer doesn't rebuild the list under the pointer.
  function drawFiles() {
    $('share-title').textContent = `${count(files.size)} ready to send`
    scene.letter = { from: session?.from, files: [...files.values()].map(({ name }) => ({ name })) }
    for (const row of [...$('files').children]) if (!files.has(row.id)) row.remove()
    for (const [id, file] of files) if (!$(id)) $('files').append(el('li', { id },
      el('b', { textContent: file.name }),
      el('small', { textContent: formatSize(file.size) }),
      el('button', {
        type: 'button', className: 'quiet', textContent: 'Remove', ariaLabel: `Remove ${file.name}`,
        onclick() { files.delete(id); session.filesChanged(); drawFiles() },
      })))
  }

  function draw() {
    queued = null
    if (!session) return
    $('lock').checked = !!session.pin
    $('pin-box').hidden = !session.pin
    $('pin').textContent = session.pin
    $('pin-note').textContent = session.blocked
      ? 'Locked after too many wrong PINs. Make a new PIN to let people in again.'
      : 'Send the PIN separately from the link. Anyone already connected stays connected.'

    const peers = [...session.peers.values()].map((peer, i) => {
      const open = peer.jobs.filter(job => job.open)
      const done = peer.jobs.filter(job => job.size === job.acked).length
      const progress = open.length ? sum(open, 'acked') / (sum(open, 'size') || 1) : Number(done > 0)
      if (!rows.has(peer)) {
        const label = el('span'), bar = el('progress', { value: 0 })
        rows.set(peer, { node: el('li', {}, label, bar), label, bar })
      }
      const { node, label, bar } = rows.get(peer)
      bar.hidden = !open.length
      bar.value = progress
      bar.ariaLabel = `Receiver ${i + 1}`
      label.textContent = `Receiver ${i + 1}: ` + (!peer.route ? 'connecting'
        : peer.jobs.some(job => job.failed) ? 'stopped because a file was moved or changed. Remove it and add it again.'
        : open.length ? `receiving, ${Math.floor(progress * 100)}%`
        : done ? `${count(done)} delivered`
        : 'connected')
      return { id: node, node, linked: !!peer.route, busy: open.length > 0, progress, bytes: sum(open, 'acked') }
    })
    if (peers.length !== $('peers').children.length || peers.some((p, i) => p.node !== $('peers').children[i])) {
      $('peers').replaceChildren(...peers.map(p => p.node))
    }
    $('share-status').textContent = !session.online ? 'Reconnecting. New people can’t join until this is back.'
      : onPhone() && peers.some(p => p.busy) ? 'Keep this page on screen until everyone has their files. If you switch apps, sending pauses and carries on when you come back.'
      : peers.length ? 'Keep this tab open until everyone has their files.'
      : 'Waiting for someone to open the link. Keep this tab open.'
    scene.peers = peers
  }
  const redraw = () => { queued ??= requestAnimationFrame(draw) }
  keepOpen = () => !!session // the link stops working when this page goes, Back included

  async function add(list) {
    if (!list.length) return
    for (const file of list) files.set(randomId(), file)
    if (!session) {
      const open = () => {
        document.body.dataset.view = 'share'
        $('drop-title').textContent = 'Drop more'
        $('drop-action').textContent = 'Add files'
        drawFiles()
      }
      change(open)
      const place = savedPlace() ?? await guessPlace().catch(() => null)
      session = await share(files, redraw)
      setPlace(place)
      $('link').value = `${location.origin}/#${session.secret}`
      drawQr($('link').value)
      stayAwake()
      document.addEventListener('visibilitychange', stayAwake)
    }
    session.filesChanged()
    drawFiles()
    draw()
  }

  // ---- the stamp: where this plane is sent from
  function setPlace(place, note) {
    const none = !place || place === 'none'
    session.from = none ? null : place
    $('stamp').classList.toggle('none', none)
    $('from-name').textContent = none ? 'No stamp' : [place.city, place.country].filter(Boolean).join(', ')
    $('from-note').textContent = note ?? (none ? 'The receiver won’t see where this comes from.'
      : savedPlace() ? 'Only people who open your link see this.'
      : 'A guess from your time zone. Only people who open your link see it.')
    $('from-remove').textContent = none ? 'Add a stamp' : 'Remove'
    session.filesChanged()
    drawFiles()
  }
  function keepPlace(place) {
    try { localStorage.setItem('place', JSON.stringify(place)) } catch {} // storage can be blocked
    setPlace(place)
  }
  $('from-locate').onclick = async e => {
    e.target.disabled = true
    $('from-note').textContent = 'Finding your city. Your exact position stays on this device.'
    try {
      keepPlace(await locatePlace())
    } catch (error) {
      setPlace(session.from, error.code === 1
        ? 'Your browser didn’t allow location. You can type your city instead.'
        : 'Your location couldn’t be found. You can type your city instead.')
    }
    e.target.disabled = false
  }
  $('from-edit').onclick = () => {
    $('from-form').hidden = false
    $('from-input').value = session.from ? $('from-name').textContent : ''
    $('from-input').select()
  }
  $('from-form').onsubmit = async e => {
    e.preventDefault()
    const typed = $('from-input').value.trim()
    $('from-form').hidden = true
    if (typed) keepPlace(await findPlace(typed).catch(() => ({ city: typed, country: '' })))
  }
  $('from-remove').onclick = async () => keepPlace(session.from ? 'none' : await guessPlace().catch(() => 'none'))

  $('picker').onchange = e => { add([...e.target.files]); e.target.value = '' }
  const hasFiles = e => e.dataTransfer.types.includes('Files') // not dragged text or links
  addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); enter(); scene.drag = { x: e.clientX, y: e.clientY }; $('drop').classList.add('over') })
  const endDrag = () => { scene.drag = null; $('drop').classList.remove('over') }
  addEventListener('dragleave', e => { if (!e.relatedTarget) endDrag() })
  addEventListener('drop', e => {
    if (!hasFiles(e)) return
    e.preventDefault()
    endDrag()
    const items = [...e.dataTransfer.items].filter(item => item.kind === 'file')
    const usable = items.filter(item => !item.webkitGetAsEntry?.()?.isDirectory)
    if (usable.length < items.length) notice('Folders can’t be sent as they are. Zip the folder and drop the zip.')
    add(usable.map(item => item.getAsFile()))
  })

  const copy = (button, text) => {
    if (button.textContent === 'Copied') return
    const label = button.textContent
    button.style.minWidth = `${button.offsetWidth}px`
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

// The stamp is written by the sender, so keep only short text and sensible numbers.
function readPlace(stamp) {
  const text = value => typeof value === 'string' ? value.trim().slice(0, 60) : ''
  const city = text(stamp?.city)
  if (!city) return null
  const ok = Math.abs(stamp.lat) <= 90 && Math.abs(stamp.lon) <= 180
  return { city, country: text(stamp.country), ...ok && { lat: stamp.lat, lon: stamp.lon } }
}
async function showOrigin(from) {
  $('origin').hidden = !from
  if (!from) return
  const here = Number.isFinite(from.lat) && await herePlace().catch(() => null) // only used on this device
  const km = here ? Math.round(distance(from, here) / 10) * 10 : 0
  $('origin').textContent = [from.city, from.country].filter(Boolean).join(', ') + (km > 60 ? `, about ${km.toLocaleString()} km away` : '')
}

async function startReceiving() {
  document.body.dataset.view = 'receive'
  document.title = 'Files for you on Drop-it'
  const peer = { id: 'sender', linked: false, busy: false, inward: true, progress: 0 }
  scene.peers = [peer]
  const rows = new Map()
  let ended = false, route = ''
  const say = (title, status, drop) => {
    $('receive-title').textContent = title
    $('receive-status').textContent = status
    $('drop-state').textContent = drop
    scene.mood = { Locked: 'quiet', Offline: 'sad', Closed: 'sad', Blocked: 'sad' }[drop]
  }

  function update() {
    const active = [...rows.values()].filter(row => row.busy)
    peer.busy = active.length > 0
    if (active.length) {
      peer.bytes = sum(active, 'saved')
      peer.progress = peer.bytes / (sum(active, 'size') || 1)
      $('drop-state').textContent = `${Math.floor(peer.progress * 100)}%`
    } else if (!ended) $('drop-state').textContent = [...rows.values()].some(row => row.done) ? 'Done' : 'Connected'
    if (peer.linked) $('receive-status').textContent = route + (peer.busy && onPhone()
      ? ' Keep this page on screen until it’s done. If you switch apps, it pauses and carries on when you come back.' : '')
    $('download-all').disabled = peer.busy || ended
  }
  keepOpen = () => peer.busy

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
    files(list, stamp) {
      const from = readPlace(stamp)
      scene.letter = { from, files: list.map(({ name }) => ({ name: String(name) })) }
      showOrigin(from)
      $('pin-form').hidden = true
      peer.linked = true
      $('receive-title').textContent = !list.length ? 'No files here right now' : from ? `A plane from ${from.city}` : `${count(list.length)} for you`
      const ids = new Set(list.map(file => file.id))
      for (const [id, row] of rows) if (!ids.has(id) && !row.busy) rows.delete(id)
      $('incoming').replaceChildren(...list.map(file => (rows.get(file.id) ?? addRow(file)).node))
      $('download-all').hidden = list.length < 2
      update()
    },
    route(found) {
      route = ROUTES[found]
      $('receive-status').textContent = route
    },
    paused() {
      peer.linked = false
      say('Paused', 'The connection to the sender dropped, often because a phone switched apps. Waiting up to five minutes for it to come back.', 'Paused')
    },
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
