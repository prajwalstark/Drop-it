// A QR code for the share link, made here so no library is needed. Byte mode, medium error correction,
// sizes 1 to 10 (up to 213 bytes). Follows ISO/IEC 18004; the layout steps match Project Nayuki's reference.

// For each size: error correction bytes per block, then [blocks, data bytes per block] groups.
const BLOCKS = [, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
  [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]]
const ALIGN = [, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]

// Arithmetic in GF(256), the field Reed-Solomon codes work in.
const EXP = [], LOG = []
for (let i = 0, x = 1; i < 255; i++, x = x << 1 ^ (x & 128 ? 0x11d : 0)) { EXP[i] = x; LOG[x] = i }
const times = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0

function errorBytes(data, count) {
  let poly = [1]
  for (let i = 0; i < count; i++) poly = [...poly, 0].map((c, j) => c ^ times(poly[j - 1] ?? 0, EXP[i]))
  const rest = [...data, ...Array(count).fill(0)]
  for (let i = 0; i < data.length; i++) if (rest[i]) { const f = rest[i]; poly.forEach((c, j) => { rest[i + j] ^= times(c, f) }) }
  return rest.slice(data.length)
}

const bit = (n, i) => (n >>> i & 1) === 1

export function qr(text) {
  const bytes = new TextEncoder().encode(text)
  const version = BLOCKS.findIndex((b, v) => b && (dataSize(v) * 8 - 4 - (v < 10 ? 8 : 16)) >= bytes.length * 8)
  if (version < 1) throw new Error('too long for a QR code')
  const size = version * 4 + 17
  const dark = Array.from({ length: size }, () => Array(size).fill(false))
  const fixed = Array.from({ length: size }, () => Array(size).fill(false))
  const set = (x, y, on) => { dark[y][x] = on; fixed[y][x] = true }

  // Finders with their light borders, timing lines, alignment squares
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy))
      if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, d !== 2 && d !== 4)
    }
  }
  for (let i = 0; i < size; i++) { if (!fixed[6][i]) set(i, 6, i % 2 === 0); if (!fixed[i][6]) set(6, i, i % 2 === 0) }
  const at = ALIGN[version], last = at.length - 1
  for (let i = 0; i <= last; i++) for (let j = 0; j <= last; j++) {
    if (i === 0 && j === 0 || i === 0 && j === last || i === last && j === 0) continue // those corners hold finders
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(at[i] + dx, at[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
  }
  const format = mask => {
    let rem = mask
    for (let i = 0; i < 10; i++) rem = rem << 1 ^ (rem >>> 9) * 0x537
    const bits = (mask << 10 | rem) ^ 0x5412 // medium error correction is 00 in the top two bits
    for (let i = 0; i <= 5; i++) set(8, i, bit(bits, i))
    set(8, 7, bit(bits, 6)); set(8, 8, bit(bits, 7)); set(7, 8, bit(bits, 8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(bits, i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(bits, i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(bits, i))
    set(8, size - 8, true)
  }
  format(0) // reserves the spots; drawn again with the chosen mask
  if (version >= 7) {
    let rem = version
    for (let i = 0; i < 12; i++) rem = rem << 1 ^ (rem >>> 11) * 0x1f25
    const bits = version << 12 | rem
    for (let i = 0; i < 18; i++) { const a = size - 11 + i % 3, b = Math.floor(i / 3); set(a, b, bit(bits, i)); set(b, a, bit(bits, i)) }
  }

  // The message: mode, length, bytes, end marker, then filler bytes
  const bits = []
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push(value >>> i & 1) }
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16)
  for (const b of bytes) put(b, 8)
  const room = dataSize(version) * 8
  put(0, Math.min(4, room - bits.length))
  put(0, (8 - bits.length % 8) % 8)
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) put(pad, 8)
  const data = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))

  // Split into blocks, add error correction to each, then interleave
  const [ecCount, ...groups] = BLOCKS[version], blocks = []
  let from = 0
  for (const [count, length] of groups) for (let i = 0; i < count; i++, from += length) blocks.push(data.slice(from, from + length))
  const ecs = blocks.map(block => errorBytes(block, ecCount)), all = []
  for (let i = 0; i < Math.max(...blocks.map(b => b.length)); i++) for (const b of blocks) if (i < b.length) all.push(b[i])
  for (let i = 0; i < ecCount; i++) for (const e of ecs) all.push(e[i])

  // Zigzag up and down two columns at a time from the bottom right, skipping the timing column
  let n = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < size; step++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = (right + 1 & 2) === 0 ? size - 1 - step : step
      if (!fixed[y][x] && n < all.length * 8) dark[y][x] = bit(all[n >>> 3], 7 - (n++ & 7))
    }
  }

  // Try all eight masks and keep the one that scans best
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3,
    (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2]
  const flip = m => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[m](x, y) === 0) dark[y][x] = !dark[y][x] }
  let best, lowest = Infinity
  for (let m = 0; m < 8; m++) {
    flip(m); format(m)
    const score = penalty(dark)
    if (score < lowest) { lowest = score; best = m }
    flip(m) // undo
  }
  flip(best); format(best)
  return dark
}

function dataSize(version) {
  const [, ...groups] = BLOCKS[version]
  return groups.reduce((sum, [count, length]) => sum + count * length, 0)
}

// The standard's four ways a code can be hard to scan: long runs, 2x2 squares, finder look-alikes, too much of one colour.
function penalty(dark) {
  const size = dark.length, lines = []
  for (let i = 0; i < size; i++) { lines.push(dark[i].map(Number).join('')); lines.push(dark.map(row => +row[i]).join('')) }
  let score = 0
  for (const line of lines) {
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2
    score += 40 * ((line.match(/(?=10111010000|00001011101)/g) ?? []).length)
  }
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const c = dark[y][x]
    if (c === dark[y][x + 1] && c === dark[y + 1][x] && c === dark[y + 1][x + 1]) score += 3
  }
  const share = dark.flat().filter(Boolean).length / (size * size)
  return score + 10 * Math.floor(Math.abs(share * 100 - 50) / 5)
}
