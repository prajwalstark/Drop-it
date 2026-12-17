// A small faceted Earth with real continents, as if folded from paper.
import * as THREE from './three.js'

const RAD = Math.PI / 180
export const spot = (lat, lon, radius = 1) => new THREE.Vector3(Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)).multiplyScalar(radius)

const noise = (a, b, c = 0) => { const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return n - Math.floor(n) }

// Every facet has one colour, from shade to lit by how much it faces the light at the upper left.
function faceted(corners, tones) {
  const geometry = new THREE.BufferGeometry(), tone = []
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3))
  for (let i = 0; i < corners.length; i += 9) tone.push(...Array(3).fill(noise(corners[i], corners[i + 4], corners[i + 8]) - .5))
  geometry.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 1))
  geometry.computeVertexNormals()
  const colors = Object.fromEntries(Object.entries(tones).map(([name, rgb]) => [name, { value: new THREE.Vector3(...rgb).divideScalar(255) }]))
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { ...colors, night: { value: 0 } },
    vertexShader: `attribute float tone; varying float light;
      void main() { light = dot(normalize(normalMatrix * normal), normalize(vec3(-.78, .38, .5))) + tone * .22; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform vec3 shade, middle, lit, shadeNight, litNight; uniform float night; varying float light;
      void main() {
        vec3 day = mix(mix(shade, middle, smoothstep(-.35, .5, light)), lit, smoothstep(.5, 1., light));
        gl_FragColor = vec4(mix(day, mix(shadeNight, litNight, smoothstep(-.3, 1., light)), night), 1.);
      }`,
  }))
}

export function buildGlobe({ points, triangles }) {
  const globe = new THREE.Group()

  const ball = new THREE.IcosahedronGeometry(1, 5).attributes.position, sea = []
  for (let i = 0; i < ball.count; i++) { // nudge each point, the same way wherever it is shared
    const [x, y, z] = [ball.getX(i), ball.getY(i), ball.getZ(i)], key = [x, y, z].map(v => Math.round(v * 500))
    const v = new THREE.Vector3(x + (noise(...key) - .5) * .11, y + (noise(key[1], key[2], key[0]) - .5) * .11, z + (noise(key[2], key[0], key[1]) - .5) * .11)
    sea.push(...v.normalize().multiplyScalar(.985 + noise(key[0], key[2]) * .012).toArray())
  }
  const ocean = faceted(sea, { shade: [130, 121, 199], middle: [143, 155, 221], lit: [172, 203, 244], shadeNight: [30, 30, 84], litNight: [74, 92, 176] })

  const top = [], low = []
  for (let i = 0; i < points.length; i += 3) {
    const [lon, lat, inner] = points.slice(i, i + 3)
    top.push(spot(lat, lon, inner ? 1.035 + noise(lat, lon) * .034 : 1.02 + noise(lon, lat) * .008))
    low.push(spot(lat, lon, .97))
  }
  const ground = [], edges = new Map()
  for (let i = 0; i < triangles.length; i += 3) {
    const t = triangles.slice(i, i + 3)
    for (const k of t) ground.push(...top[k].toArray())
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`
      edges.has(key) ? edges.set(key, null) : edges.set(key, [a, b])
    }
  }
  for (const edge of edges.values()) if (edge) { // cliffs along the coast
    const [a, b] = edge
    for (const v of [top[a], low[a], low[b], top[a], low[b], top[b]]) ground.push(...v.toArray())
  }
  const land = faceted(ground, { shade: [105, 146, 212], middle: [126, 184, 218], lit: [157, 240, 227], shadeNight: [32, 66, 112], litNight: [104, 206, 200] })
  globe.add(ocean, land)
  return { globe, ocean, land }
}

// A pin with the name of the place.
export function createPin() {
  const pin = new THREE.Group()
  const dot = new THREE.Mesh(new THREE.SphereGeometry(.02, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }))
  const ring = new THREE.Mesh(new THREE.RingGeometry(.03, .038, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide, depthWrite: false }))
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 96
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false }))
  label.scale.set(.8, .12, 1)
  label.position.set(0, 0, .12)
  label.renderOrder = 20
  pin.add(dot, ring, label)
  pin.visible = false
  let name = ''
  return {
    pin,
    place(where) {
      pin.visible = !!where && Number.isFinite(where.lat)
      if (!pin.visible) return
      pin.position.copy(spot(where.lat, where.lon, 1.06))
      pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), pin.position.clone().normalize())
      if (name === where.city) return
      name = where.city
      const g = canvas.getContext('2d')
      g.clearRect(0, 0, 640, 96)
      g.font = '700 46px "DIN Alternate", Bahnschrift, "Avenir Next", system-ui, sans-serif'
      const w = Math.min(620, g.measureText(name).width + 56)
      g.fillStyle = 'rgba(255,255,255,.94)'
      g.beginPath(); g.roundRect(320 - w / 2, 10, w, 72, 36); g.fill()
      g.fillStyle = '#3d4396'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(name, 320, 49, 560)
      map.needsUpdate = true
    },
    update(time, facing, show) { // facing: 1 in front, below 0 behind the globe
      const t = time * .6 % 1
      ring.scale.setScalar(1 + t * 2.2)
      ring.material.opacity = 1 - t
      label.material.opacity = THREE.MathUtils.smoothstep(facing, .12, .4) * show
    },
  }
}
