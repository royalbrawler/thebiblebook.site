const root = document.documentElement
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches
export const dark = () => root.dataset.theme === 'dark'
// Everything a background starts ends with its signal.
export const until = (signal, stop) => signal.addEventListener('abort', stop, { once: true })
export function onTheme(fn, signal) {
  const observer = new MutationObserver(fn)
  observer.observe(root, { attributeFilter: ['data-theme'] })
  until(signal, () => observer.disconnect())
}
export function onResize(node, fn, signal) {
  const observer = new ResizeObserver(fn)
  observer.observe(node)
  until(signal, () => observer.disconnect())
}
export const css = name => getComputedStyle(root).getPropertyValue(name).trim()
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))

export function rgb(hex) {
  const value = parseInt(hex.slice(1, 7), 16)
  return [value >> 16, value >> 8 & 255, value & 255]
}
export const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k)
export const paint = (c, alpha = 1) => `rgb(${c.map(Math.round).join(' ')} / ${alpha})`

// Draw only while the element is on screen. rAF already pauses in hidden tabs.
export function loop(node, draw, signal) {
  let frame, timer, before, slow = 0, frozen
  const next = () => { frame = requestAnimationFrame(tick) }
  function tick(now) {
    // A device that cannot keep up gets a still picture, refreshed twice a second.
    if (frozen !== undefined) {
      draw(frozen, 1)
      timer = setTimeout(next, 500)
      return
    }
    const gap = now - (before ?? now)
    slow = gap > 45 && gap < 1000 ? slow + 1 : Math.max(0, slow - 1)
    if (slow > 60) frozen = now / 1000
    before = now
    draw(now / 1000, Math.min(.05, gap / 1000))
    if (document.querySelector('dialog').open) {  // An open panel covers it.
      before = undefined
      timer = setTimeout(next, 500)
    } else {
      next()
    }
  }
  function stop() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    before = undefined
  }
  const observer = new IntersectionObserver(([entry]) => {
    stop()
    if (entry.isIntersecting) next()
  })
  observer.observe(node)
  until(signal, () => { observer.disconnect(); stop() })
}
export function fit(canvas, width, height) {
  const ratio = Math.min(devicePixelRatio || 1, 2)
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  return ratio
}
