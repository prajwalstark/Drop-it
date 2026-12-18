// Drives the real page in Chrome, sender and receiver at once. Run with `npm run test:browser`.
// Needs Node 22 or newer and Chrome. Set CHROME to its path if it isn't in the usual place.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { server } from './server.js'

const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const work = mkdtempSync(join(tmpdir(), 'drop-it-'))
let base, chrome, socket, sent = 0
const waiting = new Map(), events = []

// The DevTools protocol: one WebSocket, a numbered request and answer for each command.
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  waiting.set(++sent, { resolve, reject })
  socket.send(JSON.stringify({ id: sent, method, params, sessionId }))
})

before(async () => {
  assert.ok(CHROME, 'Chrome not found: set CHROME to its path')
  await new Promise(resolve => server.listen(0, resolve))
  base = `http://localhost:${server.address().port}/`
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(work, 'profile')}`, '--no-first-run'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const address = await new Promise((resolve, reject) => {
    chrome.stderr.on('data', text => { const found = /ws:\/\/\S+/.exec(text); if (found) resolve(found[0]) })
    chrome.on('exit', () => reject(new Error('Chrome stopped')))
  })
  socket = new WebSocket(address)
  await new Promise(resolve => { socket.onopen = resolve })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (!message.id) return events.push(message)
    const { resolve, reject } = waiting.get(message.id)
    waiting.delete(message.id)
    message.error ? reject(new Error(message.error.message)) : resolve(message.result)
  }
})
after(async () => {
  socket?.close()
  if (chrome?.exitCode === null) await new Promise(resolve => { chrome.once('exit', resolve); chrome.kill() }) // it writes its profile until it exits
  server.closeAllConnections()
  server.close()
  rmSync(work, { recursive: true, force: true })
})

// A tab in its own private window, so sender and receiver share nothing but the link.
async function open(url, downloads) {
  const { browserContextId } = await send('Target.createBrowserContext')
  if (downloads) await send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: downloads })
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const run = (method, params) => send(method, params, sessionId)
  await run('Page.enable')
  await run('Emulation.setFocusEmulationEnabled', { enabled: true }) // windows behind others stop drawing, and the page draws its state
  await run('Page.navigate', { url })
  const js = async expression => {
    const { result, exceptionDetails } = await run('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? expression)
    return result.value
  }
  const until = async (expression, ms = 20_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await js(expression).catch(() => false)) return
    throw new Error(`Still waiting for: ${expression}`)
  }
  const pick = async path => {
    const { root } = await run('DOM.getDocument')
    const { nodeId } = await run('DOM.querySelector', { nodeId: root.nodeId, selector: '#picker' })
    await run('DOM.setFileInputFiles', { nodeId, files: [path] })
  }
  const dialog = async () => { // true if a "Leave site?" question was showing; answers Stay
    for (let i = 0; i < 30; i++, await sleep(100)) if (await run('Page.handleJavaScriptDialog', { accept: false }).then(() => true, () => false)) return true
    return false
  }
  await until('document.readyState === "complete"')
  return { js, until, pick, dialog }
}

test('the welcome button opens the transfer page and gives the file picker the focus', async () => {
  const page = await open(base)
  await page.js(`document.querySelector('#enter').click()`)
  await page.until(`document.body.dataset.view === 'idle' && document.activeElement.id === 'picker'`)
  assert.equal(await page.js('location.hash'), '#send')
})

test('dragged text keeps the welcome page, and a dropped file is shared', async () => {
  const page = await open(base)
  assert.equal(await page.js(`(async () => {const d = new DataTransfer(); d.setData('text/plain', 'hi')
    dispatchEvent(new DragEvent('dragover', { dataTransfer: d, bubbles: true, cancelable: true }))
    await new Promise(done => setTimeout(done, 500)) // the page change is animated
    return document.body.dataset.view})()`), 'welcome')
  await page.js(`{const d = new DataTransfer(); d.items.add(new File(['hi'], 'dropped.txt'))
    for (const type of ['dragover', 'drop']) dispatchEvent(new DragEvent(type, { dataTransfer: d, bubbles: true, cancelable: true }))}`)
  await page.until(`document.body.dataset.view === 'share' && document.querySelector('#link').value`)
})

test('a locked file arrives whole, and Back asks before it ends the link', async () => {
  const file = join(work, 'file.bin'), downloads = join(work, 'downloads')
  writeFileSync(file, Buffer.from(Array.from({ length: 3_000_000 }, (_, i) => i * 7 % 251)))
  const sender = await open(base + '#send')
  await sender.pick(file)
  await sender.until(`document.querySelector('#link').value`)
  await sender.js(`document.querySelector('#lock').click()`)
  await sender.until(`/^\\d{6}$/.test(document.querySelector('#pin').textContent)`)
  const link = await sender.js(`document.querySelector('#link').value`), pin = await sender.js(`document.querySelector('#pin').textContent`)

  sender.js('setTimeout(() => history.back(), 50)')
  assert.ok(await sender.dialog(), 'Back did not ask first')
  await sleep(500)
  assert.equal(await sender.js('document.body.dataset.view'), 'share')

  const receiver = await open(link, downloads)
  await receiver.until(`!document.querySelector('#pin-form').hidden`)
  const enter = async code => receiver.js(`document.querySelector('#pin-input').value = '${code}'; document.querySelector('#pin-form').requestSubmit()`)
  await enter(pin === '000000' ? '111111' : '000000')
  await receiver.until(`/tries left/.test(document.querySelector('#receive-status').textContent)`)
  await enter(pin)
  await receiver.until(`document.querySelector('#incoming button')`)
  await receiver.js(`document.querySelector('#incoming button').click()`)
  await receiver.until(`/saved to/.test(document.querySelector('#incoming').innerText)`, 60_000)
  const saved = join(downloads, 'file.bin')
  for (let i = 0; i < 50 && !(existsSync(saved) && statSync(saved).size === statSync(file).size); i++) await sleep(100)
  const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
  assert.equal(hash(saved), hash(file))
})
