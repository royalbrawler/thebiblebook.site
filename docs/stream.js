import { adjacent, count, getBook, psalmPairs } from './library.js'

export async function fetchChapter(ref) {
  const { e, b, c, alt } = ref
  const [book, other] = await Promise.all([
    getBook(e, b), alt && count(alt, b) >= c ? getBook(alt, b) : null
  ])
  const pairs = other && psalmPairs(ref, alt)
  return { ref, primary:book[c-1], secondary:other?.[(pairs ? pairs[0][1] : c) - 1], pairs, other }
}

// Each direct navigation starts its own stream. Discard results from any stream
// that was replaced while a book download was in flight.
export function createStream({ passage, status, toolbar, render, activate, failed }) {
  let pages = [], active, frame, loading, paused

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update)
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = loading = paused = false
    active = null
    pages = []
    status.replaceChildren()
  }
  function insert(page) {
    const section = document.createElement('section')
    section.className = 'chapter'
    section.dataset.chapter = page.ref.b + '-' + page.ref.c
    page.section = section
    page.first = pages.length === 0
    pages.push(page)
    passage.append(section)
    render(page)
  }
  function start(page) {
    stop()
    passage.replaceChildren()
    insert(page)
    active = page
    schedule()
  }
  async function append(next, stream) {
    loading = true
    try {
      const page = await fetchChapter(next)
      if (stream !== pages) return
      insert(page)
      schedule()
    } catch {
      if (stream !== pages) return
      paused = true
      failed(status, () => {
        status.replaceChildren()
        paused = false
        schedule()
      })
    } finally {
      if (stream === pages) loading = false
    }
  }
  function update() {
    frame = null
    if (!pages.length) return
    const line = toolbar.getBoundingClientRect().bottom + 44
    let low = 0, high = pages.length
    while (high - low > 1) {
      const mid = Math.floor((high + low) / 2)
      if (pages[mid].section.getBoundingClientRect().top <= line) low = mid
      else high = mid
    }
    const last = pages.at(-1)
    const next = adjacent(last.ref, 1)
    const remaining = passage.getBoundingClientRect().bottom - innerHeight
    if (!next && remaining < 0 && window.scrollY > 0) low = pages.length - 1
    if (pages[low] !== active) {
      active = pages[low]
      activate(active.ref)
    }

    // Keep an exact-height placeholder for distant chapters. Restore them from
    // cached text before they reach the viewport, including when scrolling up.
    if (pages.length > 7) {
      const from = Math.max(0, low - 3)
      const to = Math.min(pages.length - 1, low + 3)
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i], section = page.section
        if (i >= from && i <= to) {
          if (section.style.height) {
            section.style.height = ''
            render(page)
          }
        } else if (!section.style.height && !section.contains(document.activeElement)) {
          const rect = section.getBoundingClientRect()
          if (rect.bottom < -innerHeight || rect.top > innerHeight * 2) {
            section.style.height = rect.height + 'px'
            section.replaceChildren()
          }
        }
      }
    }
    if (!loading && !paused && next && remaining < Math.max(850, innerHeight)) append(next, pages)
  }
  window.addEventListener('scroll', schedule, { passive:true })
  window.addEventListener('resize', schedule)
  new ResizeObserver(schedule).observe(passage)
  return { start, stop, currentSection:() => active?.section }
}
