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

export function liquid(canvas, anchor) {
  const state = { peers: [], drag: null }
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const gl = canvas.getContext('webgl')
  const program = gl?.createProgram()
  for (const [type, source] of gl ? [
    [gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }'],
    [gl.FRAGMENT_SHADER, FRAGMENT]] : []) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl?.linkProgram(program)
  if (!gl?.getProgramParameter(program, gl.LINK_STATUS)) {
    document.documentElement.classList.add('no-gl')
    return { state, splash() {} }
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(gl.getAttribLocation(program, 'at'))
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0)
  const at = name => gl.getUniformLocation(program, name)
  const uniforms = { size: at('size'), time: at('time'), R: at('R'), scale: at('scale'), drops: at('drops'), ring: at('ring') }

  const ANGLES = [-.6, .75, -1.7, 1.85, .05]
  const eased = new Map() // drop name -> [x, y, radius]
  let splashed = -10

  function frame(ms) {
    const now = ms / 1000, speed = still.matches ? 1 : .09
    const box = canvas.getBoundingClientRect(), a = anchor.getBoundingClientRect()
    if (box.bottom > 0) {
      const scale = Math.min(devicePixelRatio, 1.5)
      const w = Math.round(box.width * scale), h = Math.round(box.height * scale)
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h) }

      const R0 = a.width / 2, cx = a.left + R0 - box.left, cy = a.top + a.height / 2 - box.top
      const targets = new Map([['main', [cx, cy, R0 * (state.drag ? 1.06 : 1)]]])
      if (state.drag) targets.set('drag', [state.drag.x - box.left, state.drag.y - box.top, R0 * .2])
      const beads = []
      state.peers.slice(0, ANGLES.length).forEach((peer, i) => {
        const reach = R0 * (peer.linked ? 1.34 : 1.75)
        const x = Math.cos(ANGLES[i]) * reach, y = Math.sin(ANGLES[i]) * reach
        targets.set(i, [cx + x, cy + y, R0 * (.26 + .12 * peer.progress)])
        for (let b = 0; b < 3 && peer.busy && !still.matches; b++) {
          const along = (now * .7 + b / 3) % 1, t = peer.inward ? 1 - along : along
          beads.push([cx + x * (.7 + t * .3), cy + y * (.7 + t * .3), R0 * .17 * Math.sin(along * Math.PI)])
        }
      })
      for (const name of eased.keys()) if (!targets.has(name)) eased.delete(name)
      for (const [name, target] of targets) {
        const from = eased.get(name) ?? (name === 'main' ? target : [target[0], target[1], 0])
        eased.set(name, from.map((v, i) => v + (target[i] - v) * speed))
      }

      const drops = new Float32Array(MAX * 3)
      drops.set([...eased.values(), ...beads].slice(0, MAX).flat())
      const main = eased.get('main')
      gl.uniform2f(uniforms.size, w, h)
      gl.uniform1f(uniforms.time, still.matches ? 0 : now)
      gl.uniform1f(uniforms.R, main[2])
      gl.uniform1f(uniforms.scale, scale)
      gl.uniform3fv(uniforms.drops, drops)
      gl.uniform3f(uniforms.ring, main[0], main[1], still.matches ? 10 : now - splashed)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return { state, splash() { splashed = performance.now() / 1000 } }
}
