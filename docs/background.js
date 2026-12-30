// The banner behind the title. index.html picks one before the first paint.
const root = document.documentElement
const MOVING = ['lamp', 'roots', 'terrain']

export function createBackground(parts) {
  let control, active, ref, shown
  async function start(name) {
    control?.abort()
    control = new AbortController()
    const { signal } = control
    active = shown = null
    root.dataset.bg = name
    if (name === 'still') return
    try {
      const { create } = await import('./backgrounds/' + name + '.js')
      if (signal.aborted) return
      active = create({ ...parts, signal })
      draw()
    } catch (error) {
      if (signal.aborted) return
      console.error(error)
      start('still')
    }
  }
  async function draw() {
    const key = ref && [ref.e, ref.b, ref.c, ref.alt].join()
    if (!active || !key || key === shown) return
    shown = key
    try { await active.update(ref) } catch { shown = null }  // Decoration only. Try again with the next chapter.
  }
  return {
    use(choice) {
      if (choice === 'surprise' && matchMedia('(prefers-reduced-motion: reduce)').matches) choice = 'still'
      const others = MOVING.filter(name => name !== root.dataset.bg)
      start(choice === 'still' || MOVING.includes(choice) ? choice : others[Math.floor(Math.random() * others.length)])
    },
    update(next) { ref = next; draw() }
  }
}
