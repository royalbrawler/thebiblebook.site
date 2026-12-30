// The whole Bible as the line under the toolbar: one bar per book, wider for longer books.
// The current book fills up chapter by chapter.
import { editions, name, count, isNew } from './library.js'

// Only a shortcut for a pointer. The book button does the same for keyboards and screen readers.
export function createTimeline({ node, t, open }) {
  const tag = node.querySelector('.book-label')
  let here, bars = [], aim = null, pointer
  function point(bar) {
    if (bar === aim) return
    aim?.classList.remove('aim')
    aim = bar
    tag.hidden = !bar
    if (!bar) return
    bar.classList.add('aim')
    const b = +bar.dataset.b, n = count(here.e, b), detail = document.createElement('small')
    detail.textContent = b === here.b ? t(`chapter ${here.c} of ${n}`, `глава ${here.c} от ${n}`) :
      n + ' ' + (n === 1 ? t('chapter', 'глава') : t('chapters', 'глави'))
    tag.replaceChildren(name(here.e, b), detail)
    const half = tag.offsetWidth / 2 + 8
    tag.style.left = Math.max(half, Math.min(node.offsetWidth - half, bar.offsetLeft + bar.offsetWidth / 2)) + 'px'
  }
  // The bars rise around the pointer like a wave.
  function track({ clientX: x, pointerId }) {
    pointer = pointerId
    const boxes = bars.map(bar => bar.getBoundingClientRect())
    point(bars[boxes.findIndex(({ right }) => x <= right)] || bars.at(-1))
    bars.forEach((bar, i) => {
      bar.style.setProperty('--swell', Math.exp(-((((boxes[i].left + boxes[i].right) / 2 - x) / 42) ** 2)).toFixed(3))
    })
  }
  function leave() {
    point(null)
    for (const bar of bars) bar.style.removeProperty('--swell')
  }
  // A finger covers several books, so it slides to one and lets go.
  node.onpointerdown = track
  // A press that began elsewhere, such as selecting text, only passes over.
  node.onpointermove = event => { if (!event.buttons || aim) track(event) }
  // A mouse at rest may leave while a finger slides.
  node.onpointerleave = node.onpointercancel = event => { if (event.pointerId === pointer) leave() }
  node.onpointerup = event => {
    if (!aim || event.button) return
    const b = +aim.dataset.b
    leave()
    open(b)
  }
  // Otherwise the same tap also lands on the panel that just opened.
  node.ontouchend = event => { if (event.cancelable) event.preventDefault() }
  return {
    update(ref) {
      if (here?.e !== ref.e) {
        for (const bar of bars) bar.remove()
        bars = editions[ref.e].books.map(({ b }, i, list) => {
          const bar = document.createElement('i')
          bar.dataset.b = b
          bar.classList.toggle('new', isNew(b))
          bar.classList.toggle('first', i > 0 && isNew(b) && !isNew(list[i - 1].b))
          bar.style.flexGrow = Math.sqrt(count(ref.e, b)) + .6
          return bar
        })
        node.append(...bars)
      }
      here = ref
      leave()
      for (const bar of bars) bar.classList.toggle('current', +bar.dataset.b === ref.b)
      node.style.setProperty('--read', ref.c / count(ref.e, ref.b))
    }
  }
}
