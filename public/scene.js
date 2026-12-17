// The world of paper planes. The sender's files are printed on a sheet, which folds into a plane and flies around the
// globe while the files move. At the other end the plane arrives and unfolds. One unit is half the drop zone's height.
import * as THREE from './three.js'
import { createPaper, planeGeometry } from './paper.js'
import { buildGlobe, createPin, spot } from './globe.js'
import { distance, guessPlace, loadWorld } from './place.js'
import { createFilm, CROWD, flock as flockAt, hero, rush, visit } from './welcome.js'

const CAMERA = 7, FLOCK = 170, MINIS = 4, RAD = Math.PI / 180
const { clamp, lerp, smoothstep } = THREE.MathUtils

function createSky() {
  const uniforms = Object.fromEntries(Object.entries({ size: new THREE.Vector2(1, 1), middle: new THREE.Vector3(), time: 0, night: 0, film: 0, hue: 0, deep: 0 }).map(([k, value]) => [k, { value }]))
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: `uniform vec2 size; uniform vec3 middle; uniform float time, night, film, hue, deep; varying vec2 at;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        // Three soft colours that wander, so the sky is never quite the same
        vec2 p = at; float t = time * .09;
        float a = .5 + .5 * sin(t + p.x * 1.9 + p.y * .9), b = .5 + .5 * sin(t * .73 + 2.1 - p.x * 1.4 + p.y * 1.8);
        vec3 day = mix(mix(vec3(.655, .650, .905), vec3(.560, .790, .915), a), vec3(.870, .715, .905), b * .62);
        vec3 dark = mix(mix(vec3(.085, .075, .215), vec3(.045, .140, .260), a), vec3(.185, .085, .270), b * .6);
        float d = length((at * size - middle.xy) / middle.z);
        day += vec3(.10, .10, .07) * exp(-d * 1.1);
        dark += vec3(.10, .13, .26) * exp(-d * 1.5);
        // On the welcome page the whole sky turns from violet to cyan to pink, and glows around the globe
        float turn = cos(hue + p.x * .9 + p.y * .5), cyan = smoothstep(.1, 1., turn), pink = smoothstep(.1, 1., -turn), glow = exp(-max(d - .9, 0.) * 1.5);
        vec3 edge = mix(mix(vec3(.585, .610, .880), vec3(.505, .745, .855), cyan), vec3(.825, .690, .910), pink);
        vec3 near = mix(mix(vec3(.685, .735, .960), vec3(.530, .890, .950), cyan), vec3(.790, .790, .990), pink);
        day = mix(day, mix(mix(edge, near, glow), vec3(.470, .480, .830), deep * .42), film); // deeper behind white words
        edge = mix(mix(vec3(.070, .070, .200), vec3(.030, .130, .230), cyan), vec3(.180, .070, .235), pink);
        near = mix(mix(vec3(.150, .175, .420), vec3(.080, .320, .430), cyan), vec3(.330, .170, .470), pink);
        dark = mix(dark, mix(edge, near, glow), film);
        vec2 q = at * size / 46., g = floor(q), f = fract(q) - .5; float h = hash(g);
        float star = step(.8, h) * smoothstep(.045, 0., length(f - vec2(hash(g + 3.), hash(g + 7.)) * .7 + .35)) * (.5 + .5 * sin(time * (1. + h) + h * 40.));
        gl_FragColor = vec4(mix(day, dark + star * .8, night) + (hash(at * size) - .5) / 180., 1.);
      }`,
  }))
  sky.frustumCulled = false
  sky.renderOrder = -10
  return { sky, uniforms }
}

// state is written by the app: { welcome, caption, peers, drag, pointer, pressed, mood, night, letter: { from, files } }
// welcome: the film of the welcome page is showing, caption: called with what to write over it
export async function mount(canvas, anchor, state) {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const [world, here] = await Promise.all([loadWorld(), guessPlace()])
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  let sharpness = Math.min(devicePixelRatio, 2)

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, .1, 60)
  const { sky, uniforms } = createSky()
  const ambient = new THREE.HemisphereLight(0xffffff, 0xb4b0ea, 2.1)
  const sun = new THREE.DirectionalLight(0xffffff, 1.7), blush = new THREE.DirectionalLight(0xffd3ea, .45)
  sun.position.set(-3, 4, 4)
  blush.position.set(4, -1, 2)
  scene.add(sky, ambient, sun, blush)

  const { globe, ocean, land } = buildGlobe(world)
  globe.rotation.order = 'XYZ'
  const origin = createPin(), destination = createPin()
  globe.add(origin.pin, destination.pin)
  scene.add(globe)

  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: .12, roughness: .9, flatShading: true, side: THREE.DoubleSide })
  const plane = planeGeometry()
  const flock = new THREE.InstancedMesh(plane, white, FLOCK)
  flock.frustumCulled = false
  scene.add(flock)
  const minis = Array.from({ length: MINIS }, () => { const mini = new THREE.Mesh(plane, white); mini.visible = false; scene.add(mini); return { mini, t: 0 } })

  const { paper, fold, fade, print } = createPaper()
  scene.add(paper)
  const seal = new THREE.Group() // on the plane while the link is locked
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(.34, .36, .1, 40).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8f7be8, roughness: .45 }))
  const hole = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const top = new THREE.Mesh(new THREE.CircleGeometry(.085, 24), hole), slot = new THREE.Mesh(new THREE.PlaneGeometry(.075, .2), hole)
  top.position.set(0, .05, .056)
  slot.position.set(0, -.07, .056)
  seal.add(wax, top, slot)
  scene.add(seal)

  // The light behind the plane on the welcome page
  const RIBBON = 60, ribbonAt = new THREE.BufferAttribute(new Float32Array(RIBBON * 6), 3).setUsage(THREE.DynamicDrawUsage), tint = [], strip = []
  for (let i = 0; i < RIBBON; i++) {
    const t = i / (RIBBON - 1), a = (1 - t) ** 1.6 * .62
    tint.push(1, .78 - t * .12, .95, a, 1, .92 - t * .2, 1, a * .8)
    if (i) strip.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1)
  }
  const ribbon = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
  ribbon.geometry.setAttribute('position', ribbonAt)
  ribbon.geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 4))
  ribbon.geometry.setIndex(strip)
  ribbon.frustumCulled = false
  scene.add(ribbon)
  const film = createFilm(here), reel = { time: still.matches ? 7 : 0, left: 9, caption: null }

  // The way the plane takes: dots ahead of it and a line behind it
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75 }), 90)
  const trail = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff }))
  dots.frustumCulled = trail.frustumCulled = false
  globe.add(dots, trail)
  let route = null, routeKey = ''
  function setRoute(from, to) {
    const key = JSON.stringify([from, to])
    if (key === routeKey) return
    routeKey = key
    const a = spot(from.lat, from.lon), points = []
    if (to) { // from one city to another, higher when further
      const b = spot(to.lat, to.lon), angle = Math.max(a.angleTo(b), .02), lift = .1 + angle * .11
      for (let i = 0; i <= 120; i++) {
        const t = i / 120
        points.push(a.clone().multiplyScalar(Math.sin((1 - t) * angle)).addScaledVector(b, Math.sin(t * angle)).normalize().multiplyScalar(1.07 + Math.sin(t * Math.PI) * lift))
      }
    } else { // all the way round, for when the other end is unknown
      const east = new THREE.Vector3(Math.cos(from.lon * RAD), 0, -Math.sin(from.lon * RAD)), north = new THREE.Vector3().crossVectors(a, east)
      const ahead = east.multiplyScalar(Math.cos(.28)).addScaledVector(north, Math.sin(.28)).normalize()
      for (let i = 0; i <= 180; i++) {
        const t = i / 180
        points.push(a.clone().multiplyScalar(Math.cos(t * Math.PI * 2)).addScaledVector(ahead, Math.sin(t * Math.PI * 2)).multiplyScalar(1.07 + .13 * smoothstep(t, 0, .12) * smoothstep(1 - t, 0, .12)))
      }
    }
    route = new THREE.CatmullRomCurve3(points)
    trail.geometry.dispose()
    trail.geometry = new THREE.TubeGeometry(route, 260, .0055, 6)
  }

  // ---- motion helpers
  const eased = {}
  function ease(name, target, dt, speed = 5) {
    const from = eased[name] ?? target
    return eased[name] = still.matches ? target : lerp(target, from, Math.exp(-dt * speed))
  }
  const facing = { yaw: -(here?.lon ?? 10) * RAD, pitch: .25 }
  function turnTo(direction, dt, speed) { // brings a point on the globe to the front
    const yaw = -Math.atan2(direction.x, direction.z), pitch = Math.asin(clamp(direction.y, -1, 1)) * .75 - .08
    const k = still.matches ? 1 : 1 - Math.exp(-dt * speed)
    facing.yaw += (((yaw - facing.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * k
    facing.pitch += (pitch - facing.pitch) * k
  }
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), basis = new THREE.Matrix4(), dummy = new THREE.Object3D()
  function aim(quaternion, forward, up, bank = 0) { // the nose is +y and the top +z
    Y.copy(forward).normalize()
    X.crossVectors(Y, up).normalize()
    Z.crossVectors(X, Y)
    if (bank) { X.applyAxisAngle(Y, bank); Z.applyAxisAngle(Y, bank) }
    return quaternion.setFromRotationMatrix(basis.makeBasis(X, Y, Z))
  }
  const to = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: 1, speed: 4, opacity: 1 }
  const trip = { fold: state.welcome ? 1 : 0, t: 0, flying: false, done: false, since: 0, met: 0 }
  const at = new THREE.Vector3(), next = new THREE.Vector3(), up = new THREE.Vector3(), axis = new THREE.Vector3(), tilt = new THREE.Euler()
  const city = new THREE.Vector3(), skyward = new THREE.Vector3(), spare = new THREE.Vector3(), ahead = new THREE.Vector3()
  const ORBITS = [[.35, 0, .2], [-.5, 0, .45], [1.15, 0, -.25]].map(angles => new THREE.Quaternion().setFromEuler(new THREE.Euler(...angles)))

  let printed = '', last = 0, width = 0, height = 0, slow = 0, frames = 0, view = null, shown = false

  function frame(ms) {
    const seconds = ms / 1000, now = still.matches ? 6 : seconds, gap = seconds - last, dt = Math.min(gap, 1 / 20)
    last = seconds
    const box = canvas.getBoundingClientRect()
    if (box.bottom <= 0 || !box.width) return
    if (++frames > 40 && gap < .25) slow = gap > .028 ? slow + 1 : Math.max(0, slow - 1) // softer picture on slow devices
    if (slow > 40 && sharpness > 1) { sharpness = 1; width = slow = 0 }
    if (box.width !== width || box.height !== height) {
      width = box.width
      height = box.height
      renderer.setPixelRatio(sharpness)
      renderer.setSize(width, height, false)
    }

    // Glide to wherever the page puts the drop zone
    const zone = anchor.getBoundingClientRect(), aimed = { x: zone.left + zone.width / 2 - box.left, y: zone.top + zone.height / 2 - box.top, unit: zone.height / 2 }
    view ??= aimed
    const k = still.matches ? 1 : 1 - Math.exp(-dt * 5)
    for (const key in aimed) view[key] += (aimed[key] - view[key]) * k
    const { x: cx, y: cy, unit } = view
    const night = ease('night', state.night ? 1 : 0, dt, 2.6)

    // ---- the welcome page
    const showing = !!state.welcome, aspect = width / height
    if (showing) { reel.left = 0; if (!still.matches) reel.time += dt }
    else reel.left += still.matches ? 9 : dt
    const shot = showing ? film.at(reel.time, aspect) : null
    if (shot && shot.caption !== reel.caption) state.caption?.(reel.caption = shot.caption, shot[shot.caption])
    const filmed = ease('filmed', showing ? 1 : 0, dt, 2.6), across = Math.min(1, aspect * .9)

    // ---- what is going on
    const peer = state.peers[0], incoming = !!peer?.inward, busy = state.peers.filter(p => p.busy)
    const { from, files = [] } = state.letter ?? {}
    const home = Number.isFinite(from?.lat) ? from : incoming ? null : here
    const won = !busy.length && state.peers.some(p => p.progress === 1)
    const goal = busy.length ? Math.max(.03, busy.reduce((sum, p) => sum + p.progress, 0) / busy.length * .97) : won ? 1 : 0
    const written = files.length > 0
    trip.since = written ? trip.since + dt : 0

    if (busy.length && !trip.flying && (trip.t === 0 || trip.done)) Object.assign(trip, { flying: true, done: false, t: 0 })
    if (trip.flying && !busy.length && !won) Object.assign(trip, { flying: false, t: 0 })

    const sealed = incoming && state.mood === 'quiet', lost = incoming && state.mood === 'sad'
    trip.met = incoming && peer.linked ? trip.met + dt : 0
    if (incoming && !trip.met) trip.fold = 1 // it arrives as a plane
    const open = showing ? false : incoming ? (trip.met > 1.5 || still.matches && peer.linked) && !trip.flying && !sealed : !written || trip.since < .7
    const folding = open ? 0 : 1
    trip.fold = still.matches ? folding : clamp(trip.fold + Math.sign(folding - trip.fold) * Math.min(Math.abs(folding - trip.fold), dt / (incoming ? 1.7 : written ? 2.6 : 1.5)), 0, 1)
    const airborne = trip.flying && trip.fold === 1
    if (airborne) {
      trip.t = still.matches ? goal : Math.min(1, trip.t + clamp((goal - trip.t) * (1 - Math.exp(-dt * 2.5)), 0, dt * .19))
      if (goal === 1 && trip.t > .992) Object.assign(trip, { flying: false, done: true, t: 1 })
    }

    const text = JSON.stringify([from, files.map(f => f.name), incoming, trip.done && incoming])
    if (text !== printed) { printed = text; print({ from, files, creased: incoming, delivered: trip.done && incoming }) }

    // ---- camera
    const cursor = state.drag ?? state.pointer
    const px = ease('px', cursor ? clamp((cursor.x - box.left - cx) / unit, -2.5, 2.5) : 0, dt, 3)
    const py = ease('py', cursor ? clamp((cy - cursor.y + box.top) / unit, -1.5, 1.5) : 0, dt, 3)
    camera.position.set(px * .14, .1 + py * .08, CAMERA)
    camera.lookAt(0, 0, 0)
    camera.fov = 2 * Math.atan(height / unit / 2 / CAMERA) / RAD
    camera.aspect = width / height
    camera.setViewOffset(width, height, width / 2 - cx, height / 2 - cy, width, height)

    // ---- the globe: a horizon below the empty sheet, then the whole Earth
    const wide = !incoming && !written ? 1 : 0
    const pace = shot ? 1.7 : 2.2
    const size = ease('size', shot?.size ?? (wide ? 1.95 : .98), dt, pace)
    globe.position.set(ease('side', shot?.x ?? 0, dt, pace), ease('low', shot?.y ?? (wide ? -1.85 : -.16), dt, pace), ease('far', shot ? 0 : wide ? -2 : -1.1, dt, pace))
    globe.scale.setScalar(size)
    origin.place(shot ? shot.city : wide ? null : home)
    const away = incoming && home && here && distance(home, here) > 60 ? here : null
    destination.place(incoming && !wide && away ? away : null)
    if (home && (trip.flying || trip.done)) setRoute(home, incoming ? away ?? { lat: home.lat + 9, lon: home.lon + 14 } : null)
    if (shot) {
      facing.yaw = ease('yaw', shot.yaw, dt, 1.7)
      facing.pitch = ease('pitch', shot.pitch, dt, 1.7)
    } else if (airborne && route) turnTo(route.getPoint(clamp(trip.t, 0, 1), at).normalize(), dt, 2.4)
    else if (!wide && home) turnTo(incoming && away ? spot(home.lat, home.lon).add(spot(away.lat, away.lon)).normalize() : axis.copy(spot(home.lat, home.lon + Math.sin(now * .16) * 16)), dt, 1.6)
    else {
      facing.yaw += still.matches ? 0 : dt * .055
      facing.pitch += (.25 - facing.pitch) * (still.matches ? 1 : 1 - Math.exp(-dt * 2.2))
    }
    globe.rotation.set(facing.pitch, facing.yaw, 0)
    globe.updateMatrixWorld()
    for (const mark of [origin, destination]) mark.update(now, at.copy(mark.pin.position).applyQuaternion(globe.quaternion).normalize().z, shot ? 0 : smoothstep(trip.fold, .5, 1))

    const tracing = (trip.flying || (trip.done && ease('linger', trip.done ? 0 : 1, dt, .5) > .02)) && !!route
    trail.visible = dots.visible = tracing
    if (!trip.done) eased.linger = 1
    if (tracing) {
      trail.geometry.setDrawRange(0, Math.floor(260 * trip.t) * 36)
      for (let i = 0; i < 90; i++) {
        const t = (i + .5) / 90
        dummy.position.copy(route.getPoint(t, at))
        dummy.quaternion.identity()
        dummy.scale.setScalar(t > trip.t + .012 ? .0062 : 0)
        dummy.updateMatrix()
        dots.setMatrixAt(i, dummy.matrix)
      }
      dots.instanceMatrix.needsUpdate = true
    }

    // ---- the letter, as a sheet or as a plane
    Object.assign(to, { opacity: 1, speed: 4 })
    if (shot) { // around the globe, with a ribbon of light
      to.scale = .052 * hero(shot.t, across, to.position, next)
      aim(to.quaternion, next, up.copy(to.position).setZ(to.position.z - 9).negate().normalize(), .35 + Math.sin(now * 1.1) * .25)
      to.speed = 30
    } else if (airborne && route) {
      globe.localToWorld(route.getPoint(trip.t, at))
      globe.localToWorld(route.getPoint(Math.min(1, trip.t + .012), next))
      if (trip.t > .985) globe.localToWorld(route.getPoint(trip.t - .012, next)), next.sub(at).negate().add(at)
      up.copy(at).sub(globe.position).normalize()
      to.position.copy(at).addScaledVector(up, .05 + Math.sin(now * 2.1) * .012)
      aim(to.quaternion, next.sub(at), up, Math.sin(now * 1.3) * .22)
      to.scale = .15 * smoothstep(trip.t, -.2, .05)
      to.speed = lerp(3.5, 12, smoothstep(trip.t, .01, .06))
    } else if (trip.fold < .55) { // flat, facing the viewer
      const wave = still.matches ? 0 : 1
      to.position.set(0, (wide ? .03 : .02) + Math.sin(now * .9) * .018 * wave, wide ? .5 : .9)
      tilt.set(-.06 - py * .07 + (state.drag ? -.12 : 0), px * .12 + Math.sin(now * .5) * .05 * wave, Math.sin(now * .62) * .018 * wave)
      to.quaternion.setFromEuler(tilt)
      to.scale = (wide ? .56 : .5) * (state.drag ? 1.05 : state.pressed ? .98 : 1)
      if (incoming && !peer.linked) to.scale = 0
    } else { // a finished plane, waiting in the air above the globe
      const sway = now * .5
      to.position.set(Math.sin(sway) * .16 + .06, .56 + Math.sin(now * 1.1) * .04, 1.2)
      axis.set(-.86, .3 + Math.cos(now * 1.1) * .06, .28 + Math.sin(sway) * .12)
      aim(to.quaternion, axis, up.set(.16, .62, .95), Math.cos(sway) * .2)
      to.scale = .27
    }
    if (incoming && !peer.linked && !sealed && !trip.flying) to.scale = lost ? .2 : 0
    if (lost) { to.position.set(.5, -1.7, .4); to.opacity = 0; to.speed = 1.6 }
    if (!shown || still.matches) { paper.position.copy(to.position); paper.quaternion.copy(to.quaternion); paper.scale.setScalar(incoming && !still.matches ? .001 : to.scale); shown = true }
    if (incoming && !trip.met && !sealed && !lost) paper.position.set(1.7, 1.15, -1) // out of sight until it flies in
    const follow = 1 - Math.exp(-dt * to.speed)
    paper.position.lerp(to.position, follow)
    paper.quaternion.slerp(to.quaternion, follow)
    paper.scale.setScalar(lerp(paper.scale.x, Math.max(to.scale, .001), follow))
    paper.visible = paper.scale.x > .01
    ribbon.visible = filmed > .02 && paper.visible && (showing || ribbon.visible)
    if (shot && ribbon.visible) {
      for (let i = 0; i < RIBBON; i++) {
        hero(shot.t, across, at, next, .02 + i * .011)
        axis.crossVectors(next, up.set(0, 0, 1)).normalize().multiplyScalar(.018 + i * .0011)
        ribbonAt.setXYZ(i * 2, at.x - axis.x, at.y - axis.y, at.z)
        ribbonAt.setXYZ(i * 2 + 1, at.x + axis.x, at.y + axis.y, at.z)
      }
      ribbonAt.needsUpdate = true
    }
    ribbon.material.opacity = filmed ** 3 * smoothstep(paper.scale.x, .01, .05)
    fade(ease('opacity', to.opacity, dt, 2))
    fold(trip.fold)

    const locked = ease('seal', sealed ? 1 : 0, dt, 5)
    seal.visible = locked > .02
    seal.position.set(paper.position.x + .12, paper.position.y - .12, paper.position.z + .45)
    seal.rotation.set(-.1, Math.sin(now * .8) * .2, .08)
    seal.scale.setScalar(.36 * locked)

    // ---- everyone else's planes
    minis.forEach((m, i) => {
      const extra = busy[i + 1]
      m.t = extra ? lerp(extra.progress, m.t, Math.exp(-dt * 2)) : m.t
      const show = ease('mini' + i, extra && airborne ? 1 : 0, dt, 3)
      m.mini.visible = show > .02
      if (!m.mini.visible) return
      const angle = m.t * Math.PI * 2 - 1.2 - i * .5, r = size * (1.24 + i * .05)
      at.set(Math.cos(angle) * r, 0, Math.sin(angle) * r).applyQuaternion(ORBITS[i % 3])
      next.set(-Math.sin(angle), 0, Math.cos(angle)).applyQuaternion(ORBITS[i % 3])
      m.mini.position.copy(at).add(globe.position)
      aim(m.mini.quaternion, next, at.normalize())
      m.mini.scale.setScalar(.085 * show)
    })
    const hurry = ease('hurry', trip.done && eased.linger > .3 ? 3.4 : 1, dt, 1.4)
    eased.flown = (eased.flown ?? 0) + (still.matches ? 0 : dt * hurry)
    const passing = showing ? reel.time / 2.6 : reel.left / 1.7
    if (shot?.city) {
      city.copy(spot(shot.city.lat, shot.city.lon, 1.05)).applyMatrix4(globe.matrixWorld)
      skyward.copy(city).sub(globe.position).normalize()
    }
    for (let i = 0; i < FLOCK; i++) {
      const n = j => { const v = Math.sin((i + 1) * j) * 43758.5453; return v - Math.floor(v) }
      const stream = i % 3, speed = .11 + n(3.1) * .035
      const angle = Math.floor(n(12.9) * 3) * 2.1 + n(78.2) * 1.15 + eased.flown * speed + stream
      const r = size * (1.34 + stream * .13 + n(5.7) * .24 + Math.sin(now * .7 + i) * .012), off = (n(9.3) - .5) * .42 + Math.sin(now * .5 + i * 1.7) * .03
      at.set(Math.cos(angle) * r, off * size, Math.sin(angle) * r).applyQuaternion(ORBITS[stream])
      next.set(-Math.sin(angle), Math.cos(now * .5 + i * 1.7) * .12, Math.cos(angle)).applyQuaternion(ORBITS[stream])
      dummy.position.copy(at).add(globe.position)
      up.copy(at).normalize()
      let scale = size * (.017 + n(4.4) * .014)
      if (i < CROWD && passing < 1) {
        scale = rush(i, passing, aspect, !showing, dummy.position, next)
        up.set(-.5, .1, 1)
      } else if (shot && i < CROWD) {
        scale = shot.city ? visit(i, shot.since, shot.leaving, city, skyward, dummy.position, next) : 0
        up.set(.3, 0, 1)
      } else if (i < CROWD && reel.left < 4) scale *= smoothstep(reel.left, 2, 4)
      else if (filmed > .01) {
        scale = lerp(scale, flockAt(i, reel.time + reel.left, across, spare, ahead), filmed)
        dummy.position.lerp(spare, filmed)
        next.lerp(ahead, filmed)
        up.lerp(spare.setZ(spare.z + 2).normalize(), filmed)
      }
      aim(dummy.quaternion, next, up, Math.sin(now * .9 + i) * .35)
      dummy.scale.setScalar(Math.max(scale, 1e-5))
      dummy.updateMatrix()
      flock.setMatrixAt(i, dummy.matrix)
    }
    flock.instanceMatrix.needsUpdate = true

    // ---- day and night
    uniforms.size.value.set(width, height)
    uniforms.middle.value.set(cx + globe.position.x * unit, height - cy + globe.position.y * unit, unit * size)
    uniforms.time.value = now
    uniforms.night.value = ocean.material.uniforms.night.value = land.material.uniforms.night.value = night
    uniforms.film.value = filmed
    uniforms.hue.value = (reel.time - 19) / 7
    uniforms.deep.value = ease('deep', shot?.caption ? 1 : 0, dt, 1.5)
    ambient.intensity = lerp(2.1, .95, night)
    sun.intensity = lerp(1.7, 1.5, night)
    blush.intensity = lerp(.45, .6, night)
    renderer.render(scene, camera)
  }
  renderer.setAnimationLoop(frame)
  return renderer
}
