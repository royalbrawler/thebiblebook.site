// Linked dictionary forms in the margins highlight matching words in the chapter.
import { books, getBook, label } from '../library.js'
import { original, data } from '../hebrew.js'
import { still, onTheme, loop, fit, clamp, css, rgb, mix, paint, until, onResize } from './shared.js'

const FACE = '"Times New Roman", "Frank Ruehl CLM", serif'
const COMMON = new Set(('that with this they them their there then were have from which what when will your into unto upon shall ' +
  'would been also but and the for who him his her had are was not you all она това този тази като която който които защото ' +
  'беше бяха него нея тях след пред през или още тъй иже да се на от за не му ги си по във със').split(' '))

export function create({ hero, passage, t, signal }) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
  canvas.className = 'root-field'
  document.body.prepend(canvas)
  const opening = document.createElement('p')
  opening.className = 'opening'
  const giant = document.createElement('b')
  giant.className = 'giant'
  giant.setAttribute('aria-hidden', 'true')
  hero.prepend(giant)
  hero.append(opening)
  const card = document.createElement('aside')
  card.className = 'root-card'
  card.hidden = true
  document.body.append(card)
  const tally = document.createElement('p')
  tally.className = 'tally'
  document.querySelector('#definition').append(tally)
  until(signal, () => {
    for (const node of [canvas, giant, opening, card, tally]) node.remove()
    for (const node of passage.querySelectorAll('.kin')) node.classList.remove('kin')
    document.body.style.cursor = ''
  })

  let ref, latest, all = [], words = [], size = 16, rtl = true, study = true, fixed = true, ratio = 1, colors, counts = new Map()
  let lit = null, source = null, grown = 0, pointer = null, face = FACE
  const palette = () => { colors = { ink: rgb(css('--green')), gold: rgb(css('--gold')) } }
  palette()
  onTheme(palette, signal)

  /* ---------- Fit the visible words into the margins ---------- */
  function regions() {
    const left = parseFloat(getComputedStyle(document.body).paddingLeft) || 0
    const column = passage.getBoundingClientRect()
    const room = column.left - left - 58
    const top = document.querySelector('.masthead').offsetHeight + (left ? 74 : 22), bottom = innerHeight - 22
    fixed = room > 130
    if (!fixed) return [{ x: 14, w: innerWidth - 28, y: 12, h: hero.offsetHeight - 24 }]
    const sides = [{ x: left + 26, w: room, y: top, h: bottom - top }, { x: column.right + 32, w: room, y: top, h: bottom - top }]
    return rtl ? sides.reverse() : sides
  }
  function flow(px, areas) {
    const gap = px * .5, line = px * (rtl ? 1.62 : 1.5)
    let area = 0, y = areas[0].y + line * .7, row = [], used = 0
    const close = full => {
      const box = areas[area], extra = full && row.length > 1 ? (box.w - used) / (row.length - 1) : 0
      let x = rtl ? box.x + box.w : box.x
      for (const word of row) {
        const w = word.measure * px
        word.x = rtl ? x - w / 2 : x + w / 2
        word.y = y; word.w = w
        x += (w + gap + extra) * (rtl ? -1 : 1)
      }
      row = []; used = 0; y += line
      if (y > box.y + box.h) { area++; if (areas[area]) y = areas[area].y + line * .7 }
      return area < areas.length
    }
    let placed = 0
    for (const word of words) {
      const w = word.measure * px
      if (row.length && used + gap + w > areas[area].w && !close(true)) return placed
      used += (row.length ? gap : 0) + w
      row.push(word)
      placed++
    }
    close(false)
    return placed
  }
  function layout() {
    ratio = fit(canvas, innerWidth, innerHeight)
    words = all
    if (!words.length) return
    face = study ? FACE : css('--serif')
    const sample = study ? 100 : 14          // the serif changes width with its optical size
    pen.font = `500 ${sample}px ${face}`
    for (const word of words) word.measure = pen.measureText(word.text).width / sample
    const areas = regions()
    let low = 12, high = 54
    // Keep clipped words out of drawing and hit testing after a resize.
    words = all.filter(word => word.measure * low <= areas[0].w)
    words = words.slice(0, flow(low, areas))
    while (high - low > .25) {
      const mid = (low + high) / 2
      if (flow(mid, areas) === words.length && words.every(word => word.measure * mid <= areas[0].w)) low = mid
      else high = mid
    }
    size = low
    flow(size, areas)
  }

  /* ---------- Light ---------- */
  const section = () => ref && passage.querySelector(`[data-chapter="${ref.b}-${ref.c}"]`)
  function light(key, element) {
    if (key === lit) return
    for (const node of passage.querySelectorAll('.kin')) node.classList.remove('kin')
    lit = key; source = element; grown = 0
    if (!key) return
    for (const node of section()?.querySelectorAll(`.word[data-strong="${key}"]`) || []) node.classList.add('kin')
  }
  function times(key) {
    const n = counts.get(String(key)) || 0, place = label({ ...ref, v: 0 })
    return t(`${n} ${n === 1 ? 'match' : 'matches'} in ${place}`, `${n} ${n === 1 ? 'съвпадение' : 'съвпадения'} в ${place}`) + ' · ' + ref.e
  }
  passage.addEventListener('pointerover', event => {
    const word = event.target.closest('.word')
    if (!word || !section()?.contains(word)) return
    light(word.dataset.strong, word)
  }, { signal })
  function clearHover() {
    card.hidden = true
    delete card.dataset.key
    document.body.style.cursor = ''
    pointer = null
    light(null)
  }
  addEventListener('scroll', clearHover, { signal, passive: true })
  addEventListener('blur', clearHover, { signal })
  passage.addEventListener('pointerout', event => { if (event.target.closest('.word')) light(null) }, { signal })
  const busy = 'button, a, input, dialog, .verse, .masthead, .tools, #definition, .hero h1, .opening, .eyebrow'
  function hit(event) {
    if (event.target.closest?.(busy)) return null
    const shift = fixed ? 0 : -scrollY + hero.offsetTop
    let best = null, near = size * 1.3
    for (const word of words) {
      const d = Math.hypot(Math.max(0, Math.abs(event.clientX - word.x) - word.w / 2), event.clientY - word.y - shift)
      if (d < near) { near = d; best = word }
    }
    return best
  }
  addEventListener('pointermove', event => {
    pointer = { x: event.clientX, y: event.clientY }
    if (event.target.closest?.('.word')) { card.hidden = true; document.body.style.cursor = ''; return }
    const word = hit(event)
    document.body.style.cursor = word ? 'pointer' : ''
    card.hidden = !word
    if (!word) return light(null)
    light(word.key, null)
    if (card.dataset.key !== word.key) {
      card.dataset.key = word.key
      const line = (tag, text, cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls })
      card.replaceChildren(...[
        study && Object.assign(line('strong', word.text), rtl ? { lang: 'he', dir: 'rtl' } : { lang: 'grc' }), study && line('em', word.latin),
        line('p', study ? word.gloss : word.text), line('small', times(word.key))].filter(Boolean))
    }
    const wide = card.offsetWidth, tall = card.offsetHeight
    card.style.left = clamp(event.clientX - wide / 2, 12, innerWidth - wide - 12) + 'px'
    card.style.top = (event.clientY - tall - 24 > 80 ? event.clientY - tall - 24 : event.clientY + 26) + 'px'
  }, { signal })
  addEventListener('click', event => {
    const word = hit(event)
    const row = word && section()?.querySelector(`[data-v="${word.v}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
    row.classList.remove('arrive')
    requestAnimationFrame(() => row.classList.add('arrive'))
  }, { signal })

  /* ---------- Draw ---------- */
  function draw(time, step) {
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    pen.clearRect(0, 0, innerWidth, innerHeight)
    if (!words.length) return
    const shift = fixed ? 0 : -scrollY + hero.offsetTop
    if (!fixed && scrollY > hero.offsetHeight + 90) return
    grown = Math.min(1, grown + step * 1.8)
    pen.direction = rtl ? 'rtl' : 'ltr'
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'

    if (lit && source?.isConnected && fixed) {
      const box = source.getBoundingClientRect(), fromX = box.left + box.width / 2, fromY = box.top + box.height / 2
      const reach = 1 - (1 - grown) ** 3
      pen.lineWidth = 1
      pen.strokeStyle = paint(colors.gold, .34)
      for (const word of words) {
        if (word.key !== lit) continue
        const side = word.x < fromX ? 1 : -1, toX = word.x + side * (word.w / 2 + 5), length = Math.hypot(toX - fromX, word.y - fromY) * 1.2
        pen.setLineDash([length * reach, length * 2])
        pen.beginPath()
        pen.moveTo(fromX, fromY)
        pen.bezierCurveTo(fromX + (toX - fromX) * .55, fromY, toX - (toX - fromX) * .3, word.y, toX, word.y)
        pen.stroke()
      }
      pen.setLineDash([])
    }
    // A slow light follows the reading order when nothing else is happening.
    const reading = still ? -99 : (time * 9) % (words.length + 60) - 20
    words.forEach((word, i) => {
      const y = word.y + shift
      let goal = 0
      if (lit) goal = word.key === lit ? 1 : 0
      else {
        if (pointer) goal = clamp(1 - Math.hypot(pointer.x - word.x, pointer.y - y) / 210) ** 1.3 * .85
        goal = Math.max(goal, .5 * Math.exp(-(((i - reading) / 5) ** 2)))
      }
      word.glow += (goal - word.glow) * (goal > word.glow ? .22 : .07)
      const quiet = fixed ? 1 : .35 + .65 * clamp(Math.abs(word.x - innerWidth / 2) / (innerWidth * .32))
      const base = (lit ? .13 : .26) * quiet
      pen.font = `500 ${size * (1 + .22 * word.glow)}px ${face}`
      pen.fillStyle = paint(mix(colors.ink, colors.gold, word.glow), base + (1 - base) * word.glow)
      // Words lean away from the pointer, like reeds.
      const dx = pointer ? word.x - pointer.x : 0, dy = pointer ? y - pointer.y : 0, far = Math.hypot(dx, dy) || 1
      const push = pointer && !still && !lit ? 16 * clamp(1 - far / 210) ** 1.5 : 0
      word.push += (push - word.push) * .16
      pen.fillText(word.text, word.x + dx / far * word.push, y + dy / far * word.push)
    })
  }
  let lastWidth
  onResize(passage.parentElement, ([entry]) => {
    if (entry.contentRect.width === lastWidth) return
    lastWidth = entry.contentRect.width
    layout()
  }, signal)
  addEventListener('resize', layout, { signal })
  loop(canvas, draw, signal)

  return {
    async update(next) {
      latest = next
      clearHover()
      all = words = []
      giant.textContent = opening.textContent = ''
      const { e, b, c } = next
      const language = original(next)
      let list = []
      if (language) {
        const [index, terms] = await Promise.all([data(`${language}/${e}/${books[b].code}`), data(language + '/terms')])
        list = (index[c - 1] || []).flatMap((keys, i) => (keys || []).filter(key => terms[key]).map(key => {
          const [text, latin, meaning, bulgarian] = terms[key]
          return { key: String(key), text, latin, gloss: t(meaning, bulgarian || meaning), v: i + 1, glow: 0, push: 0 }
        }))
      }
      const linked = list.length > 0
      if (!linked) {
        const chapter = (await getBook(e, b))[c - 1]
        list = chapter.verses.flatMap((text, i) => (text?.match(/\p{L}+(?:[’']\p{L}+)*/gu) || [])
          .filter(word => word.length > 3 && !COMMON.has(word.toLowerCase()))
          .map(word => ({ key: word.toLowerCase(), text: word, v: i + 1, glow: 0, push: 0 })))
      }
      if (signal.aborted || latest !== next) return
      light(null)
      ref = next; study = linked; rtl = linked && language === 'hebrew'; all = list
      counts = new Map()
      for (const word of all) counts.set(word.key, (counts.get(word.key) || 0) + 1)
      const first = all[0]
      giant.textContent = study && first ? first.text : ''
      opening.replaceChildren()
      if (study && first) {
        opening.append(t('First linked word · ', 'Първа свързана дума · '), Object.assign(document.createElement('b'), { textContent: first.latin }),
          ', ' + first.gloss)
      }
      layout()
    }
  }
}
