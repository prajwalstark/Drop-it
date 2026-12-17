// The sections below the app: demo video, size estimate and facts.
const $ = id => document.getElementById(id)
const still = matchMedia('(prefers-reduced-motion: reduce)')

// Demo: the steps follow the video, and choosing a step moves the video.
const video = $('demo'), toggle = $('demo-toggle')
const steps = [...$('steps').querySelectorAll('button')]
const starts = steps.map(step => Number(step.dataset.at))
const LENGTH = 13
let pausedByUser = still.matches

function follow() {
  const now = video.currentTime
  const active = starts.findLastIndex(at => now >= at - .01)
  steps.forEach((step, i) => {
    if (i === active) step.setAttribute('aria-current', 'step')
    else step.removeAttribute('aria-current')
    const part = (now - starts[i]) / ((starts[i + 1] ?? LENGTH) - starts[i])
    step.style.setProperty('--at', i === active ? Math.min(part, 1) : 0)
  })
}
function tick() {
  follow()
  if (!video.paused) requestAnimationFrame(tick)
}
video.onplay = () => { toggle.textContent = 'Pause'; tick() }
video.onpause = () => { toggle.textContent = 'Play' }
video.onseeked = follow
const play = () => video.play().catch(() => {}) // a browser may refuse, the button still works

toggle.onclick = () => { pausedByUser = !video.paused; pausedByUser ? video.pause() : play() }
steps.forEach((step, i) => {
  step.onclick = () => {
    // Paused, show the moment a step ends up at. Playing, start from its beginning.
    video.currentTime = video.paused && pausedByUser ? (starts[i + 1] ?? LENGTH - .4) - .5 : starts[i]
    if (!pausedByUser) play()
  }
})
new IntersectionObserver(([entry]) => {
  if (entry.isIntersecting) video.preload = 'auto' // not before, so visitors who never scroll don't download it
  if (entry.isIntersecting && !pausedByUser) play()
  else if (!entry.isIntersecting) video.pause()
}, { threshold: .35 }).observe(video)
follow()

// Size estimate: the slider is logarithmic, from 1 MB to 1 TB.
const LIKE = [[2e7, 'A few photos'], [3e8, 'A holiday album'], [3e9, 'A long phone video'], [3e10, 'A film in 4K'], [2e11, 'A whole project archive'], [Infinity, 'Everything on your laptop']]
function formatTime(seconds) {
  if (seconds < 1) return 'under a second'
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]]) {
    const n = Math.round(seconds / size)
    if (seconds >= size) return `${n} ${unit}${n === 1 ? '' : 's'}`
  }
}
function estimate() {
  const v = Number($('size').value), bytes = 1e6 * 10 ** v
  const [n, unit] = bytes >= 1e12 ? [bytes / 1e12, 'TB'] : bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB']
  $('amount').textContent = `${n < 10 ? n.toFixed(1).replace('.0', '') : Math.round(n)} ${unit}`
  $('amount').style.setProperty('--v', v)
  $('size').style.setProperty('--fill', `${v / 6 * 100}%`)
  $('size').setAttribute('aria-valuetext', $('amount').textContent)
  $('like').textContent = LIKE.find(([limit]) => bytes < limit)[1]
  for (const [id, mbit] of [['wifi', 200], ['fibre', 50], ['mobile', 10]]) $(id).textContent = formatTime(bytes * 8 / (mbit * 1e6))
}
$('size').oninput = estimate
estimate()

// Facts: the drop moves to the row under the pointer, or to the one in the middle of the screen on touch.
const list = $('facts')
function point(row) {
  for (const item of list.children) item.classList.toggle('on', item === row)
  const title = row.firstElementChild
  list.style.setProperty('--y', `${title.offsetTop + title.offsetHeight / 2 - 14}px`)
}
const middle = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) point(entry.target)
}, { rootMargin: '-45% 0px -45% 0px' })
for (const row of list.children) {
  row.onpointerenter = e => { if (e.pointerType === 'mouse') point(row) }
  middle.observe(row)
}
addEventListener('resize', () => point(list.querySelector('.on') ?? list.firstElementChild))
point(list.firstElementChild)
