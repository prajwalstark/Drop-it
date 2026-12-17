import { createFaces } from './faces.js'

// Draws the drops. Each receiver is a small drop that fuses with the main one once it is connected.
const MAX = 24
const FRAGMENT = `
precision highp float;
uniform vec2 size; uniform float time, R, scale; uniform vec3 drops[${MAX}]; uniform vec3 ring;

float field(vec2 p) {
  float d = 1e5, k = R * .42;
  for (int i = 0; i < ${MAX}; i++) {
    if (drops[i].z <= 0.) continue;
    float e = length(p - drops[i].xy) - drops[i].z;
    float h = max(k - abs(d - e), 0.) / k;
    d = min(d, e) - h * h * k * .25;
  }
  return d + R * .012 * (sin(p.x * 5. / R + time) + sin(p.y * 6. / R - time * 1.3));
}

float light(vec2 p) {
  for (int i = 0; i < 4; i++) p += vec2(sin(p.y * 1.7 + time * .22), cos(p.x * 1.5 - time * .18)) * .55;
  return pow(.5 + .5 * sin(p.x + p.y), 5.);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / scale;
  float wave = length(p - ring.xy) - ring.z * 620.;
  float ripple = sin(wave * .07) * exp(-wave * wave * .0005) * exp(-ring.z * 2.2);

  vec3 color = mix(vec3(.765, .695, 1.), vec3(.865, .82, 1.), light(p / 240. + ripple * .3)) + ripple * .07;

  // Light passing through the drop lands below it as a warm glow.
  float shade = field(p - vec2(R * .1, R * .24));
  color = mix(color, vec3(.93, .49, .62), .75 * smoothstep(R * .3, -R * .35, shade));
  color = mix(color, vec3(1., .74, .5), .7 * smoothstep(-R * .02, -R * .5, shade));

  float d = field(p);
  float edge = smoothstep(.75, -.75, d * scale);
  if (edge > 0.) {
    vec2 grad = vec2(field(p + vec2(1., 0.)), field(p + vec2(0., 1.))) - d;
    float depth = clamp(-d / (R * .5), 0., 1.);
    float slope = 1. - depth;
    vec3 n = normalize(vec3(grad * slope, sqrt(max(1. - slope * slope, 0.)) + .02));
    float lit = dot(n.xy, normalize(vec2(-.5, -.85)));
    vec3 juice = mix(vec3(1., .5, .22), vec3(.9, .27, .1), slope * slope * smoothstep(-.1, 1., lit));
    juice = mix(juice, vec3(1., .74, .36), slope * smoothstep(.1, 1., -lit));
    juice += pow(max(dot(n, normalize(vec3(-.42, -.66, .62))), 0.), 70.) * .95;
    juice += pow(max(dot(n, normalize(vec3(.55, .66, .5))), 0.), 24.) * .28;
    juice = mix(juice, vec3(.93, .84, 1.), pow(slope, 7.) * .4);
    color = mix(color, juice, edge);
  }
  gl_FragColor = vec4(color, 1.);
}`

// Returns a function that paints one frame, or null without WebGL. The demo video in /video uses it too.
export function createPainter(canvas) {
  const gl = canvas.getContext('webgl')
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }'],
    [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(program, 'at')
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  const u = Object.fromEntries(['size', 'time', 'R', 'scale', 'drops', 'ring']
    .map(name => [name, gl.getUniformLocation(program, name)]))

  return ({ width, height, scale, time, radius, drops, ring }) => {
    const w = Math.round(width * scale), h = Math.round(height * scale)
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    gl.viewport(0, 0, w, h)
    const data = new Float32Array(MAX * 3)
    data.set(drops.slice(0, MAX).flat())
    gl.uniform2f(u.size, w, h)
    gl.uniform1f(u.time, time)
    gl.uniform1f(u.R, radius)
    gl.uniform1f(u.scale, scale)
    gl.uniform3fv(u.drops, data)
    gl.uniform3f(u.ring, ...ring)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}

const ANGLES = [-.6, .75, -1.7, 1.85, .05]

export function liquid(canvas, anchor, layer) {
  const state = { peers: [], drag: null, pointer: null, pressed: false, mood: null }
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const paint = createPainter(canvas)
  if (!paint) {
    document.documentElement.classList.add('no-gl')
    return { state, splash() {} }
  }

  const drawFaces = createFaces(layer)
  const springs = new Map() // drop name -> { at: [x, y, radius], speed: [x, y, radius] }
  const cheers = new Map() // peer -> when its files arrived
  let splashed = -10, last = 0

  function frame(ms) {
    requestAnimationFrame(frame)
    const now = ms / 1000, dt = Math.min(now - last, 1 / 30)
    last = now
    const box = canvas.getBoundingClientRect()
    if (box.bottom <= 0) return

    const a = anchor.getBoundingClientRect()
    const R = a.width / 2, cx = a.left + R - box.left, cy = a.top + a.height / 2 - box.top
    const targets = new Map([['main', [cx, cy, R * (state.drag ? 1.06 : state.pressed ? .94 : 1)]]])
    if (state.drag) targets.set('drag', [state.drag.x - box.left, state.drag.y - box.top, R * .2])
    else if (state.pointer && !still.matches) {
      // The surface reaches for a nearby cursor.
      const x = state.pointer.x - box.left, y = state.pointer.y - box.top
      const away = Math.hypot(x - cx, y - cy) / R
      if (away < 1.5) targets.set('pointer', [x, y, R * .15])
      if (away < 1.5) targets.set('main', [cx + (x - cx) * .05, cy + (y - cy) * .05, targets.get('main')[2]])
    }
    anchor.classList.toggle('hungry', !!state.drag)
    const moods = new Map()
    state.peers.slice(0, ANGLES.length).forEach((peer, i) => {
      const done = peer.linked && !peer.busy && peer.progress === 1
      if (done && !cheers.has(peer.id)) { cheers.set(peer.id, now); splashed = now }
      if (!done) cheers.delete(peer.id)
      moods.set(i, done ? 'happy' : peer.busy && !peer.inward ? 'hungry' : 'calm')

      // A receiver floats beside the main drop, leans in to take files, and hops once it has them.
      const sway = still.matches ? 0 : Math.sin(now * .9 + i * 2) * .1
      const hop = done && !still.matches ? Math.abs(Math.sin((now - cheers.get(peer.id)) * 7)) * Math.max(0, 1 - (now - cheers.get(peer.id)) / 1.6) : 0
      const gulp = still.matches ? 0 : Math.sin(now * 7) * .05
      const reach = R * (!peer.linked ? 1.75 : peer.busy ? 1.57 + gulp : 1.66)
      const x = Math.cos(ANGLES[i] + sway) * reach, y = Math.sin(ANGLES[i] + sway) * reach - hop * R * .3
      targets.set(i, [cx + x, cy + y, R * (.3 + .06 * peer.progress)])
    })

    for (const [name, { at }] of springs) if (!targets.has(name)) targets.set(name, [at[0], at[1], 0])
    for (const [name, target] of targets) {
      // The main drop falls in from above, the others grow in place.
      if (!springs.has(name)) springs.set(name, { at: name === 'main' ? [cx, -R, R * .6] : [target[0], target[1], 0], speed: [0, 0, 0] })
      const { at, speed } = springs.get(name)
      for (let i = 0; i < 3; i++) {
        if (still.matches) { at[i] = target[i]; continue }
        speed[i] += ((target[i] - at[i]) * 150 - speed[i] * 15) * dt
        at[i] += speed[i] * dt
      }
      if (!target[2] && at[2] < 1) springs.delete(name)
    }

    const main = springs.get('main').at
    const cursor = state.drag ?? state.pointer
    const shown = new Map()
    for (const [name, { at }] of springs) if (name === 'main' || typeof name === 'number') {
      const friend = name === 'main' ? springs.get(0)?.at : main
      shown.set(name, {
        at,
        // Eyes follow the cursor. Without one, the drops look at each other, or just around.
        look: cursor ? [cursor.x - box.left, cursor.y - box.top]
          : friend ?? (still.matches ? at : [at[0] + Math.sin(now * .7) * R, at[1] + Math.sin(now * .43) * R * .6]),
        mood: name !== 'main' ? moods.get(name) ?? 'sad'
          : state.drag ? 'hungry' : now - splashed < 1.6 ? 'happy' : state.mood ?? 'calm',
      })
    }
    drawFaces(shown)

    paint({
      width: box.width, height: box.height, scale: Math.min(devicePixelRatio, 1.5),
      time: still.matches ? 0 : now, radius: Math.max(main[2], 1),
      drops: [...springs.values()].map(s => s.at),
      ring: [main[0], main[1], still.matches ? 10 : now - splashed],
    })
  }
  requestAnimationFrame(frame)
  return { state, splash() { splashed = performance.now() / 1000 } }
}
