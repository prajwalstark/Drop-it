// The film on the welcome page: a title, the Earth rising, planes around it, then a city where a plane takes off and
// one where it lands. Drawn live with the same globe and planes as the rest, so it can fly on into the transfer page.
import * as THREE from './three.js'
import { distance } from './place.js'

export const LENGTH = 44, CROWD = 44 // seconds in one round, planes in the crowd that rushes past or visits a city
const RAD = Math.PI / 180, ROUND = Math.PI * 2
const { clamp, lerp, smoothstep } = THREE.MathUtils
const CITIES = [
  ['Istanbul', 'Türkiye', 41.01, 28.98], ['Reykjavík', 'Iceland', 64.15, -21.94], ['São Paulo', 'Brazil', -23.55, -46.63],
  ['Kyoto', 'Japan', 35.01, 135.77], ['Nairobi', 'Kenya', -1.29, 36.82], ['Auckland', 'New Zealand', -36.85, 174.76], ['Lisbon', 'Portugal', 38.72, -9.14],
].map(([city, country, lat, lon]) => ({ city, country, lat, lon }))
const random = (i, j) => { const v = Math.sin((i + 1) * j) * 43758.5453; return v - Math.floor(v) }

// How to turn the globe so that a city shows at (x, y) on its disc.
function facing({ lat, lon }, x, y) {
  const across = Math.cos(lat * RAD), a = Math.asin(clamp(x / across, -.95, .95)), height = Math.sin(lat * RAD), depth = across * Math.cos(a)
  return { yaw: a - lon * RAD, pitch: Math.atan2(height, depth) - Math.asin(clamp(y / Math.hypot(height, depth), -1, 1)) }
}

export function createFilm(here) {
  const away = CITIES.filter(city => !here || distance(city, here) > 1500)
  let round = -1, start = 0, keys = [], home, landing
  const onwards = (yaw, from, least) => yaw + Math.ceil((from + least - yaw) / ROUND) * ROUND // always turns the same way

  function plan(n) { // [second, x, y, size, yaw, pitch], x and size are adapted to the screen later
    round = n
    landing = away[n % away.length]
    home = here ?? away[(n + 2) % away.length]
    const a = facing(home, .5, .42), b = facing(landing, .5, .42)
    const yawA = onwards(a.yaw, start, 2.2), yawB = onwards(b.yaw, yawA, .9), end = yawB + .8
    keys = [
      [0, 'low', -3.95, 2.6, start, 1.05], [3, 'low', -3.8, 2.6, start + .1, 1.02], [7.5, 'low', -2.85, 2.35, start + .35, .95], [10, 'low', -1.75, 1.75, start + .7, .75],
      [13.5, 'full', .1, .68, start + 1.3, .3], [19, 'full', .1, .68, yawA - .7, .12], [22, 'city', -.8, 1.06, yawA, a.pitch], [27.5, 'city', -.82, 1.08, yawA + .05, a.pitch],
      [30, 'full', .1, .68, lerp(yawA, yawB, .4), .2], [32, 'full', .1, .68, lerp(yawA, yawB, .7), .2], [35, 'city', -.8, 1.06, yawB, b.pitch], [40.5, 'city', -.82, 1.08, yawB + .05, b.pitch],
      [44, 'low', -3.95, 2.6, end, 1.05],
    ]
    start = end
  }

  return {
    // Where the globe is and what is written at a given second. aspect: width of the screen for each unit of height.
    at(time, aspect) {
      const n = Math.floor(time / LENGTH), t = time - n * LENGTH
      if (n !== round) plan(n)
      const i = Math.max(1, keys.findIndex(key => key[0] > t)), k = (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])
      const place = ([, kind, y, size, yaw, pitch]) => {
        const fit = kind === 'full' ? Math.min(1, aspect * 1.2) : kind === 'city' ? clamp(aspect + .35, .6, 1) : 1
        return [kind === 'city' ? -.8 * Math.min(1, aspect) : 0, kind === 'city' ? y * fit : y, size * fit, yaw, pitch]
      }
      const from = place(keys[i - 1]), to = place(keys[i]), [x, y, size, yaw, pitch] = from.map((v, j) => lerp(v, to[j], k))
      const caption = t < 8.8 ? 'title' : t > 22.3 && t < 27.6 ? 'home' : t > 35.3 && t < 40.6 ? 'landing' : ''
      const city = t > 20 && t < 29.5 ? home : t > 33 && t < 42.5 ? landing : null
      return { t, x, y, size, yaw, pitch, caption, city, leaving: city === home, since: t - (city === home ? 21.5 : 34), home, landing }
    },
  }
}

// A circle for each flock and for the plane with the ribbon: middle z, radius, towards the viewer, along, speed, phase.
const circle = (z, radius, near, along, speed, phase) => {
  const A = new THREE.Vector3(...near).normalize(), B = new THREE.Vector3(...along).normalize()
  B.addScaledVector(A, -A.dot(B)).normalize()
  return { z, radius, A, B, N: new THREE.Vector3().crossVectors(A, B), speed, phase }
}
const FLOCKS = [
  circle(0, 1.5, [.75, -.35, .55], [-.1, 1, .15], .34, -1.1), circle(.2, 1.95, [-.5, .5, .7], [-.6, -.75, .2], .3, 1.7),
  circle(.4, 2.6, [.5, .25, .8], [-.9, .3, .1], .26, -2.4), circle(1.4, 4.1, [.25, .12, .95], [-.8, .5, -.1], .3, 2.5),
]
const HERO = circle(1.2, 2.6, [-.35, -.45, .82], [.6, .75, 0], .42, 0)
const out = new THREE.Vector3(), swing = new THREE.Vector3()
function onCircle({ z, radius, A, B }, angle, fit, position, direction) {
  position.copy(A).multiplyScalar(Math.cos(angle)).addScaledVector(B, Math.sin(angle)).multiplyScalar(radius)
  position.set(position.x * fit, position.y, position.z + z)
  direction.copy(A).multiplyScalar(-Math.sin(angle)).addScaledVector(B, Math.cos(angle))
  return position
}

// The plane with the ribbon. Returns how much of it shows, 0 to 1. behind: how far back along its way, for the ribbon.
export function hero(t, fit, position, direction, behind = 0) {
  onCircle(HERO, (t - 12.6) * HERO.speed - behind, fit, position, direction)
  return smoothstep(t, 12, 13) * (1 - smoothstep(t, 40.5, 42))
}

// Planes that stay together in flocks. Returns the size.
export function flock(i, time, fit, position, direction) {
  const group = FLOCKS[i % FLOCKS.length], n = j => random(i, j)
  const angle = group.phase + time * group.speed + (n(12.9) - .5) * 1.5 / group.radius + Math.sin(time * .6 + i) * .015
  onCircle(group, angle, fit, position, direction)
  out.copy(position).setZ(position.z - group.z).normalize()
  position.addScaledVector(group.N, (n(9.3) - .5) * .5 + Math.sin(time * .9 + i * 1.7) * .02).addScaledVector(out, (n(5.7) - .5) * .42 + Math.sin(time * .7 + i * 2.3) * .02)
  return .03 + n(4.4) * .013
}

// A crowd that rushes past close to the viewer. part: 0 to 1, across: the whole screen, not just the right side.
export function rush(i, part, aspect, across, position, direction) {
  const n = j => random(i, j), u = part * 1.7 - n(7.7) * .7
  if (u <= 0 || u >= 1) return 0
  const z = 1.5 + n(3.3) * 4.3, half = (7 - z) / 7 // half the height that is visible there
  const y = lerp(-1.75, 1.75, u)
  position.set((across ? (n(5.1) * 2.6 - 1.3 + y * .35) * aspect : (.36 + n(5.1) * .85) * aspect + y * .1) * half, y * half, z)
  direction.set(across ? .5 : .16, 1, -.08 - n(8.8) * .1)
  return half * (.1 + n(4.4) * .1) * Math.min(1, aspect * .6 + .4)
}

// The same crowd taking off from a city, or arriving there. city and up are in the scene, since: seconds.
export function visit(i, since, leaving, city, up, position, direction) {
  const n = j => random(i, j), u = (since - n(7.7) * 4.4) / 3
  if (u <= 0 || u >= 1) return 0
  const way = leaving ? u * u : (1 - u) ** 1.5 // how far from the city
  swing.set(.1 + (n(5.1) - .5) * .55, 1.75, .7 + (n(9.3) - .5) * .5)
  position.copy(city).addScaledVector(up, .04 + .5 * way * (1 - way)).addScaledVector(swing, way)
  direction.copy(swing).addScaledVector(up, .5 - way)
  if (!leaving) direction.negate()
  return .036 * smoothstep(way, 0, .16)
}
