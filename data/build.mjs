// Makes the three small data files the site uses, from public data. Run it only to refresh them:
//   node data/build.mjs <land-110m.json> <cities15000.txt> <zoneinfo folder>
// Sources: Natural Earth via the world-atlas package (public domain), GeoNames cities15000 (CC BY 4.0), tz database (public domain).
import { readFileSync, writeFileSync } from 'node:fs'

const [landFile, citiesFile, zones] = process.argv.slice(2)
const out = new URL('../public/', import.meta.url)
const RAD = Math.PI / 180

// ---- cities: one block per country, "name|lat|lon|population in thousands"
const byCountry = {}
for (const line of readFileSync(citiesFile, 'utf8').trim().split('\n')) {
  const f = line.split('\t')
  ;(byCountry[f[8]] ??= []).push([f[1].replaceAll('|', ' '), (+f[4]).toFixed(2), (+f[5]).toFixed(2), Math.round(f[14] / 1000)])
}
writeFileSync(new URL('cities.txt', out), Object.entries(byCountry).map(([code, list]) =>
  `#${code}\n` + list.sort((a, b) => b[3] - a[3]).map(c => c.join('|')).join('\n')).join('\n'))

// ---- time zones: a first guess before anyone is asked for their location
const guess = {}
const degrees = text => { const [, sign, d, m, s] = text.match(/([+-])(\d{2,3})(\d{2})(\d{2})?$/); return +((sign === '-' ? -1 : 1) * (+d + m / 60 + (s ?? 0) / 3600)).toFixed(2) }
for (const line of readFileSync(zones + '/zone.tab', 'utf8').split('\n')) {
  if (!line || line[0] === '#') continue
  const [code, at, zone] = line.split('\t'), split = at.search(/[+-]\d+$/)
  guess[zone] = [zone.split('/').at(-1).replaceAll('_', ' '), code, degrees(at.slice(0, split)), degrees(at.slice(split))]
}
for (const line of readFileSync(zones + '/tzdata.zi', 'utf8').split('\n')) { // old names some browsers still use
  const [kind, target, alias] = line.split(' ')
  if (kind === 'L' && guess[target] && !guess[alias]) guess[alias] = guess[target]
}

// ---- land: faceted continents. Coast points plus scattered inner points, joined into triangles.
const atlas = JSON.parse(readFileSync(landFile))
const { scale, translate } = atlas.transform
const arcs = atlas.arcs.map(arc => { let x = 0, y = 0; return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]) })
const ring = ids => ids.flatMap((id, i) => { const a = id < 0 ? [...arcs[~id]].reverse() : arcs[id]; return i ? a.slice(1) : a }).slice(0, -1)
const polygons = atlas.objects.land.geometries.flatMap(g => g.type === 'MultiPolygon' ? g.arcs : [g.arcs]).map(p => ring(p[0]))

const vec = ([lon, lat]) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = a => { const l = Math.hypot(...a); return a.map(v => v / l) }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const apart = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) / RAD

let seed = 5
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const points = [], triangles = []
let islands = 0

for (const polygon of polygons) {
  let coast = polygon.filter(([lon, lat]) => lat > -84.5).map(vec)
  const centre = norm(coast.reduce((s, v) => s.map((c, i) => c + v[i]), [0, 0, 0]))
  if (polygon.some(([, lat]) => lat < -85)) centre.splice(0, 3, 0, -1, 0) // Antarctica
  const size = Math.max(...coast.map(v => apart(v, centre)))
  if (size < 1.1) continue
  // Coarser coasts for big continents, so facets stay large and paper-like
  const gap = size > 25 ? 3.4 : size > 10 ? 2.5 : size > 4 ? 1.7 : 1
  const kept = []
  for (const v of coast) if (!kept.length || apart(v, kept.at(-1)) >= gap) kept.push(v)
  if (kept.length > 3 && apart(kept[0], kept.at(-1)) < gap * .6) kept.pop()
  if (kept.length < 3) continue
  coast = kept.flatMap((v, i) => { // fill long straight stretches
    const next = kept[(i + 1) % kept.length], n = Math.min(12, Math.floor(apart(v, next) / (gap * 2)))
    return [v, ...Array.from({ length: n }, (_, k) => norm(v.map((c, j) => c + (next[j] - c) * (k + 1) / (n + 1))))]
  })
  // Flatten around the polygon's middle (stereographic)
  const east = norm(cross(Math.abs(centre[1]) > .95 ? [0, 0, 1] : [0, 1, 0], centre)), north = cross(centre, east)
  const flat = v => { const k = 2 / (1 + dot(v, centre)); return [k * dot(v, east), k * dot(v, north)] }
  const unflat = ([x, y]) => { const r2 = x * x + y * y, w = 4 / (4 + r2); return norm(centre.map((c, i) => c * (2 * w - 1) + (east[i] * x + north[i] * y) * w)) }
  const edge = coast.map(flat)
  const inside = ([x, y]) => edge.reduce((hit, [ax, ay], i) => { const [bx, by] = edge[(i + 1) % edge.length]; return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !hit : hit }, false)
  const inner = [], step = (size > 25 ? 8.5 : size > 10 ? 6 : 3.4) * RAD
  const xs = edge.map(p => p[0]), ys = edge.map(p => p[1])
  for (let y = Math.min(...ys); y < Math.max(...ys); y += step * .87) for (let x = Math.min(...xs); x < Math.max(...xs); x += step) {
    const p = [x + (random() - .5) * step * .8, y + (random() - .5) * step * .8]
    if (inside(p) && edge.every(e => Math.hypot(e[0] - p[0], e[1] - p[1]) > step * .48)) inner.push(p)
  }
  // Delaunay triangulation (Bowyer-Watson), then keep what lies on land
  const all = [...edge, ...inner], n = all.length, big = 60
  const pts = [...all, [-big, -big], [big, -big], [0, big]]
  const circle = t => {
    const [[ax, ay], [bx, by], [cx, cy]] = t.map(i => pts[i]), d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
    const A = ax * ax + ay * ay, B = bx * bx + by * by, C = cx * cx + cy * cy
    const x = (A * (by - cy) + B * (cy - ay) + C * (ay - by)) / d, y = (A * (cx - bx) + B * (ax - cx) + C * (bx - ax)) / d
    return { t, x, y, r: Math.hypot(ax - x, ay - y) }
  }
  let mesh = [circle([n, n + 1, n + 2])]
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i], bad = mesh.filter(c => Math.hypot(c.x - x, c.y - y) < c.r - 1e-12), edges = new Map()
    for (const { t } of bad) for (let k = 0; k < 3; k++) { const e = [t[k], t[(k + 1) % 3]], key = [...e].sort((a, b) => a - b).join(); edges.has(key) ? edges.set(key, null) : edges.set(key, e) }
    mesh = mesh.filter(c => !bad.includes(c)).concat([...edges.values()].filter(Boolean).map(([p, q]) => circle([p, q, i])).filter(c => isFinite(c.r)))
  }
  const start = points.length
  all.forEach((p, i) => { const v = unflat(p); points.push([+(Math.atan2(v[0], v[2]) / RAD).toFixed(1), +(Math.asin(v[1]) / RAD).toFixed(1), i < edge.length ? 0 : 1]) })
  for (const { t } of mesh) {
    if (t.some(i => i >= n)) continue
    const mid = [0, 1].map(k => (pts[t[0]][k] + pts[t[1]][k] + pts[t[2]][k]) / 3)
    if (!inside(mid)) continue
    const [[ax, ay], [bx, by], [cx, cy]] = t.map(i => pts[i])
    const turn = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(turn) < 1e-6) continue
    triangles.push(...(turn > 0 ? t : [t[0], t[2], t[1]]).map(i => i + start))
  }
  islands++
}
writeFileSync(new URL('world.json', out), JSON.stringify({ points: points.flat(), triangles, zones: guess }))
console.log({ countries: Object.keys(byCountry).length, zones: Object.keys(guess).length, islands, points: points.length, triangles: triangles.length / 3 })
