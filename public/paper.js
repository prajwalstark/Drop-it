// A sheet of paper that folds into a plane along real creases. Every crease of a classic dart runs through the nose,
// so the sheet is cut into wedges around that point and each wedge turns with the folds that affect it.
import * as THREE from './three.js'

const LONG = 2.83 // the sheet is 2 wide, so this gives it the shape of A4
const CREASES = [0, 9, 22.5, 36, 45, 54, 67.5, 81, 90] // degrees away from the centre line
const RAD = Math.PI / 180
const { clamp, smoothstep } = THREE.MathUtils

const reach = angle => angle < Math.atan(1 / LONG) / RAD ? [LONG * Math.tan(angle * RAD), -LONG] : [1, -1 / Math.tan(Math.max(angle, .001) * RAD)]
const corners = [] // { x, y, wedge, side } for every corner of every triangle
for (const side of [1, -1]) for (let w = 0; w < CREASES.length - 1; w++) {
  const from = CREASES[w], to = CREASES[w + 1], outline = [[0, 0], reach(from)]
  if (from < 19.4 && to > 19.5) outline.push([1, -LONG])
  outline.push(w === CREASES.length - 2 ? [1, 0] : reach(to))
  for (let k = 1; k < outline.length - 1; k++) {
    const triangle = [outline[0], outline[k], outline[k + 1]]
    for (const [x, y] of side > 0 ? triangle : triangle.reverse()) corners.push({ x: x * side, y, wedge: w, side })
  }
}

// Turns a point around the crease at `angle` by `turn`.
function bend(p, angle, turn) {
  const s = Math.sin(angle * RAD), c = Math.cos(angle * RAD), along = p[0] * s - p[1] * c, out = p[0] * c + p[1] * s
  const o = out * Math.cos(turn) - p[2] * Math.sin(turn), up = out * Math.sin(turn) + p[2] * Math.cos(turn)
  p[0] = along * s + o * c
  p[1] = -along * c + o * s
  p[2] = up
}

// fold: 0 is a flat sheet, 1 a finished plane. The nose points along +y and the top faces +z.
export function foldInto(array, fold) {
  const step = (a, b) => smoothstep(fold, a, b)
  const first = step(.02, .34), second = step(.3, .62), keel = step(.58, .95), wings = step(.66, 1)
  corners.forEach(({ x, y, wedge, side }, i) => {
    const p = [Math.abs(x), y, 0]
    if (wedge >= 4) bend(p, 45, Math.PI * first) // corners to the middle
    const turned = wedge >= 2 && wedge < 6
    if (wedge >= 4) p[2] += .008 * first
    if (turned) bend(p, 22.5, Math.PI * second) // edges to the middle again
    if (turned) p[2] += .02 * second
    if (wedge === 1 || wedge === 2 || wedge === 5 || wedge === 6) bend(p, 9, 98 * RAD * wings) // wings out
    bend(p, 0, -86 * RAD * keel) // halves together
    array[i * 3] = p[0] * side
    array[i * 3 + 1] = p[1] + LONG / 2
    array[i * 3 + 2] = p[2] + .12 * keel
  })
  return array
}

export function createPaper() {
  const position = new THREE.BufferAttribute(new Float32Array(corners.length * 3), 3).setUsage(THREE.DynamicDrawUsage)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', position)
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flatMap(({ x, y }) => [(x + 1) / 2, 1 + y / LONG]), 2))
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1449
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const paper = new THREE.Group()
  const look = { roughness: .92, flatShading: true, transparent: true }
  const front = new THREE.MeshStandardMaterial({ ...look, map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .22, side: THREE.FrontSide })
  const back = new THREE.MeshStandardMaterial({ ...look, color: 0xf1f2fb, emissive: 0xffffff, emissiveIntensity: .14, side: THREE.BackSide })
  for (const material of [front, back]) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    paper.add(mesh)
  }
  let shown = -1
  return {
    paper,
    fold(amount) {
      if (amount === shown) return
      shown = amount
      foldInto(position.array, clamp(amount, 0, 1))
      position.needsUpdate = true
    },
    fade(opacity) { front.opacity = back.opacity = opacity },
    print(letter) { drawLetter(canvas.getContext('2d'), letter); map.needsUpdate = true },
  }
}

// One finished plane as plain geometry, for the flock.
export function planeGeometry() {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(foldInto(new Float32Array(corners.length * 3), 1), 3))
  geometry.computeVertexNormals()
  return geometry
}

const INK = '#3d4396', FONT = '"DIN Alternate", Bahnschrift, "Avenir Next", system-ui, sans-serif'

// What is written on the sheet. letter: { from: { city, country }, files: [{ name }], creased, delivered }
function drawLetter(g, { from, files = [], creased, delivered }) {
  const W = 1024, H = 1449
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalAlpha = 1
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, W, H)
  // Airmail edge
  g.save()
  g.beginPath()
  g.rect(0, 0, W, H)
  g.rect(W - 26, 26, -(W - 52), H - 52)
  g.clip('evenodd')
  for (let i = -H; i < W + H; i += 68) {
    g.fillStyle = (i / 68 & 1) ? '#8fdcc9' : '#a5a2e6'
    g.beginPath()
    g.moveTo(i, 0); g.lineTo(i + 36, 0); g.lineTo(i + 36 - H, H); g.lineTo(i - H, H)
    g.fill()
  }
  g.restore()
  if (creased) { // the folds stay visible in an opened letter
    g.strokeStyle = 'rgba(80,86,170,.16)'
    g.lineWidth = 3
    for (const side of [1, -1]) for (const angle of CREASES.slice(0, -1)) {
      const [x, y] = reach(angle)
      g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2 + side * x * W / 2, -y / LONG * H); g.stroke()
    }
  }
  if (!files.length) return
  g.textBaseline = 'alphabetic'
  g.fillStyle = INK
  if (from) {
    stamp(g, W - 278, 84, from)
    postmark(g, W - 330, 250, from)
    g.font = `400 42px ${FONT}`
    g.globalAlpha = .6
    g.fillText('This plane comes from', 96, 560)
    g.globalAlpha = 1
    g.font = `700 ${fit(g, from.city, 118, W - 200)}px ${FONT}`
    g.fillText(from.city, 92, 680)
    g.font = `400 ${fit(g, from.country, 60, W - 200)}px ${FONT}`
    g.fillText(from.country, 96, 760)
  } else {
    g.font = `700 104px ${FONT}`
    g.fillText('Special delivery', 92, 680)
  }
  g.font = `400 46px ${FONT}`
  files.slice(0, 7).forEach((file, i) => {
    const y = 900 + i * 74, more = i === 6 && files.length > 7
    g.globalAlpha = .22
    g.fillRect(96, y + 22, W - 192, 2)
    g.globalAlpha = .85
    let name = more ? `and ${files.length - 6} more` : file.name
    if (g.measureText(name).width > W - 200) { while (g.measureText(name + '…').width > W - 200) name = name.slice(0, -1); name += '…' }
    g.fillText(name, 96, y)
  })
  g.globalAlpha = 1
  if (delivered) {
    g.save()
    g.translate(330, 330)
    g.rotate(-.2)
    g.strokeStyle = g.fillStyle = '#2fae92'
    g.lineWidth = 9
    g.globalAlpha = .85
    g.strokeRect(-215, -62, 430, 124)
    g.font = `700 78px ${FONT}`
    g.textAlign = 'center'
    g.fillText('Delivered', 0, 27)
    g.restore()
  }
}
function fit(g, text, size, width) {
  g.font = `700 ${size}px ${FONT}`
  return Math.min(size, Math.floor(size * width / g.measureText(text).width))
}
function stamp(g, x, y, { country }) {
  const w = 196, h = 236
  g.save()
  g.translate(x, y)
  g.fillStyle = '#dfe2fb'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#ffffff'
  for (let i = 0; i <= 12; i++) for (const [a, b] of [[i * w / 12, 0], [i * w / 12, h]]) { g.beginPath(); g.arc(a, b, 5.5, 0, 7); g.fill() }
  for (let i = 0; i <= 14; i++) for (const [a, b] of [[0, i * h / 14], [w, i * h / 14]]) { g.beginPath(); g.arc(a, b, 5.5, 0, 7); g.fill() }
  const sky = g.createLinearGradient(0, 16, w, h)
  sky.addColorStop(0, '#93cfe4'); sky.addColorStop(1, '#a9a1e4')
  g.fillStyle = sky
  g.fillRect(16, 16, w - 32, h - 70)
  g.fillStyle = '#8fdcc9'
  g.beginPath(); g.arc(w / 2, h - 22, 92, Math.PI * 1.17, Math.PI * 1.83); g.fill()
  g.fillStyle = '#ffffff'
  g.beginPath(); g.moveTo(152, 48); g.lineTo(52, 88); g.lineTo(88, 100); g.fill()
  g.fillStyle = '#e4e6fa'
  g.beginPath(); g.moveTo(152, 48); g.lineTo(88, 100); g.lineTo(96, 126); g.fill()
  g.fillStyle = '#ffffff'
  g.beginPath(); g.moveTo(152, 48); g.lineTo(104, 108); g.lineTo(130, 118); g.fill()
  g.fillStyle = INK
  g.textAlign = 'center'
  g.font = `700 ${fit(g, country, 25, w - 36)}px ${FONT}`
  g.fillText(country, w / 2, h - 22)
  g.restore()
}
function postmark(g, x, y, { city, country, at }) {
  g.save()
  g.translate(x, y)
  g.rotate(-.22)
  g.globalAlpha = .72
  g.strokeStyle = g.fillStyle = INK
  g.lineWidth = 5
  for (const r of [112, 72]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke() }
  g.lineWidth = 4
  for (let i = -2; i <= 2; i++) { g.beginPath(); for (let t = 0; t <= 60; t++) { const a = 122 + t * 3.4, b = i * 25 + Math.sin(t / 60 * 12.6) * 8; t ? g.lineTo(a, b) : g.moveTo(a, b) } g.stroke() }
  g.textAlign = 'center'
  g.font = `700 24px ${FONT}`
  const round = (text, middle, r, flip) => {
    const letters = [...text.toUpperCase().slice(0, 22)], step = 17.5 / r * (flip ? -1 : 1)
    letters.forEach((letter, i) => { g.save(); g.rotate(middle + (i - (letters.length - 1) / 2) * step); g.translate(0, flip ? r + 17 : -r); g.fillText(letter, 0, 0); g.restore() })
  }
  round(city, 0, 83, false)
  round(country, 0, 83, true)
  const date = new Date(at ?? Date.now())
  g.font = `700 32px ${FONT}`
  g.fillText(date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase(), 0, -4)
  g.font = `400 28px ${FONT}`
  g.fillText(String(date.getFullYear()), 0, 30)
  g.restore()
}
