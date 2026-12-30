// The chapter as dots floating on water. Each dot is a word: the longer the word, the larger the dot.
// The mouse, a tap and a new chapter make ripples. None are drawn under the text, where a dot looks like punctuation.
import { getBook } from '../library.js'
import { still, onTheme, loop, fit, clamp, css, rgb, mix, paint, until } from './shared.js'

const GAP = 26, SHADES = 7
const SPEED = 730  // Pixels a ripple travels in a second: the .22 below, 60 times.

export function create({ passage, signal }) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
  canvas.className = 'dots'
  document.body.prepend(canvas)
  until(signal, () => canvas.remove())

  let latest, sizes = [], old = [], born = -1e5, from = { x: 0, y: 0 }, last = null, drawn = 0, calm = true
  let width = 0, height = 0, ratio = 1, shades, across = 0, down = 0, now = [], before = []
  function palette() {
    const ink = rgb(css('--green')), gold = rgb(css('--gold'))
    shades = Array.from({ length: SHADES }, (_, i) => paint(mix(ink, gold, Math.min(1, i / 2)), .26 + .5 * i / (SHADES - 1)))
  }
  palette()
  onTheme(palette, signal)

  function resize(wide) {
    width = wide; height = innerHeight
    ratio = fit(canvas, width, height)
    across = Math.ceil(width / GAP) + 2
    down = Math.ceil(height / GAP) + 3
    now = new Float32Array(across * down)
    before = new Float32Array(across * down)
  }
  function drop(x, y, force) {
    if (still) return
    const column = x / GAP + .5, row = y / GAP + 1
    for (let r = Math.max(1, Math.round(row) - 3); r <= Math.min(down - 2, Math.round(row) + 3); r++) {
      for (let c = Math.max(1, Math.round(column) - 3); c <= Math.min(across - 2, Math.round(column) + 3); c++) {
        now[r * across + c] += force * Math.exp(-((c - column) ** 2 + (r - row) ** 2) / 2.2)
      }
    }
    calm = false
  }
  // The wave equation: every point is pulled towards the average of its neighbours.
  function flow() {
    let most = 0
    for (let r = 1; r < down - 1; r++) for (let i = r * across + 1; i < (r + 1) * across - 1; i++) {
      const pull = now[i - 1] + now[i + 1] + now[i - across] + now[i + across] - 4 * now[i]
      before[i] = clamp((2 * now[i] - before[i] + .22 * pull) * .982, -2, 2)
      most = Math.max(most, Math.abs(before[i]))
    }
    ;[now, before] = [before, now]
    calm = most < .02
  }
  addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return
    if (last) drop(event.clientX, event.clientY, Math.min(.3, Math.hypot(event.clientX - last.clientX, event.clientY - last.clientY) / 110))
    last = event
  }, { signal, passive: true })
  addEventListener('pointerdown', event => drop(event.clientX, event.clientY, 1.1), { signal, passive: true })

  function draw(time, step) {
    const age = still ? 99 : (performance.now() - born) / 1000, passed = time - drawn
    // Ripples need 30 pictures a second. Quiet water only drifts, so 12 are enough.
    if (step === 1) { now.fill(0); before.fill(0) }  // A slow device: a still picture, without ripples.
    else if (passed < (calm && age > 3 ? .08 : .03)) return
    drawn = time
    const wide = document.documentElement.clientWidth
    if (wide !== width || innerHeight !== height) resize(wide)
    for (let i = Math.min(4, Math.round(passed * 60)); i > 0 && !calm; i--) flow()
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    pen.clearRect(0, 0, width, height)
    const box = passage.getBoundingClientRect(), left = box.left - 22, right = box.right + 22
    if (!sizes.length || left < 0) return
    const paths = shades.map(() => new Path2D()), drift = still ? 0 : time, top = scrollY * .35
    for (let row = Math.floor(top / GAP); row * GAP - top < height + GAP; row++) {
      const y = row * GAP - top, at = y / GAP + 1, r = clamp(Math.floor(at), 1, down - 3), part = clamp(at - r)
      for (let c = 1; c < across - 1; c++) {
        const x = (c - .5) * GAP, i = r * across + c
        if (x > left && x < right) continue
        const level = now[i] * (1 - part) + now[i + across] * part
        const shade = Math.round(clamp(Math.abs(level) * 1.5) * (SHADES - 1))
        const word = row * across + c, k = clamp((age - Math.hypot(x - from.x, y - from.y) / SPEED) * 3)
        const length = (old[word % old.length] ?? 0) * (1 - k) + sizes[word % sizes.length] * k
        const swell = 1 + .32 * Math.sin(drift * .8 + x * .011 + y * .007) + .2 * Math.sin(drift * .5 - x * .006 + y * .013)
        const size = Math.max(.3, (.45 + .17 * length) * swell + level * 2.4)
        // Dots slide down the slope of the water.
        const px = x + (now[i - 1] - now[i + 1]) * 13, py = y + (now[i - across] - now[i + across]) * 13
        const path = paths[shade]
        if (size < .9) path.rect(px - size, py - size, size * 2, size * 2)  // Too small to look square.
        else {
          path.moveTo(px + size, py)
          path.arc(px, py, size, 0, 7)
        }
      }
    }
    paths.forEach((path, i) => { pen.fillStyle = shades[i]; pen.fill(path) })
  }
  loop(canvas, draw, signal)
  return {
    async update(next) {
      latest = next
      const { verses } = (await getBook(next.e, next.b))[next.c - 1]
      if (latest !== next) return
      old = sizes
      sizes = (verses.filter(Boolean).join(' ').match(/[\p{L}\p{N}’']+/gu) || []).map(word => Math.min(12, word.length))
      // The ripple starts at the current book on the timeline.
      const book = document.querySelector('#timeline .current').getBoundingClientRect()
      from = { x: book.left + book.width / 2, y: book.bottom }
      born = performance.now()
      drop(from.x, from.y, 2)
    }
  }
}
