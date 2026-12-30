// Every chapter is its own landscape. One ridge per verse; its peaks are that verse's word lengths.
// The sun's place in the sky is the chapter's place in the book.
import { getBook, count, label } from '../library.js'
import { still, dark, onTheme, loop, fit, clamp, css, rgb, mix, paint, until, onResize } from './shared.js'

const MOST = 46
const smooth = k => k * k * (3 - 2 * k)

export function create({ hero, t, travel, signal }) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
  const tag = document.createElement('div')
  tag.className = 'ridge-label'
  hero.prepend(canvas)
  hero.append(tag)
  tag.hidden = true
  until(signal, () => {
    canvas.remove()
    tag.remove()
    hero.style.cursor = ''
  })

  let ref, latest, lines = [], step = 5, ridges = [], old = [], born = 0, width = 0, height = 0, ratio = 1, colors
  let pointer = null, lift = 0, hovered = -1, sun = { x: .5, y: .5 }
  function palette() {
    const night = dark()
    colors = {
      paper: rgb(css('--paper')), ink: rgb(css('--green')), gold: rgb(night ? '#dfb879' : '#b98a3c'),
      far: rgb(night ? '#4b625c' : '#7f9c99'), back: rgb(night ? '#1c2a29' : '#c4d5d2'), skyTop: rgb(night ? '#0f1715' : '#fbe6bd'), mist: rgb(night ? '#151d1a' : '#fbf6e8'),
      near: rgb(night ? '#2c4034' : '#a3b588'), field: rgb(night ? '#4d4322' : '#e6c274'), disc: rgb(night ? '#e9e2c9' : '#f0c56a'),
      shine: night ? .2 : .95  // The title can cross the disc.
    }
  }
  palette()
  onTheme(palette, signal)

  // Average several verses into a ridge only when a chapter is longer than the picture is tall.
  function build(chapter) {
    const verses = chapter.verses.map((text, i) => ({ v: i + 1, text })).filter(item => item.text)
    const total = Math.min(verses.length, MOST)
    return Array.from({ length: total }, (_, i) => {
      const from = Math.floor(i * verses.length / total), group = verses.slice(from, Math.floor((i + 1) * verses.length / total))
      const lengths = group.flatMap(item => item.text.match(/[\p{L}\p{N}’']+/gu) || ['']).map(word => word.length)
      return { v: group[0].v, text: group[0].text, lengths, field: group.some(item => chapter.headings?.[item.v]) }
    })
  }
  function profile(ridge, x) {
    const list = ridge.lengths
    if (list.length === 1) return list[0] / 12
    const at = clamp(x) * (list.length - 1), i = Math.min(list.length - 2, Math.floor(at)), k = smooth(at - i)
    return (list[i] * (1 - k) + list[i + 1] * k) / 11
  }
  function heightAt(set, i, x, time) {
    const depth = set.length === 1 ? .5 : i / (set.length - 1)
    const side = Math.abs(x - .5) * 2
    const valley = .10 + .90 * smooth(clamp(side * 1.05 - .08))
    const breath = still ? 1 : 1 + .10 * Math.sin(time * .5 + x * 7 + i * .55)
    const rise = height * (.30 * (1 - depth) + .13 * depth) * valley
    const peaks = height * (.115 - .035 * depth) * (.35 + .65 * valley) * profile(set[i], x) * breath
    return height * (.60 + .44 * depth ** 1.15) - rise - peaks
  }
  const ridgeAt = ({ x, y }) => lines.findLastIndex(row => row[clamp(Math.round(x / step), 0, row.length - 1)] <= y + 3)
  const place = event => {
    const box = hero.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  function draw(time) {
    if (!ridges.length) return
    const age = still ? 1 : clamp((performance.now() - born) / 1100)
    lift += ((pointer ? 1 : 0) - lift) * .14
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    const sky = pen.createLinearGradient(0, 0, 0, height * .8)
    sky.addColorStop(0, paint(colors.skyTop))
    sky.addColorStop(1, paint(colors.paper))
    pen.fillStyle = sky
    pen.fillRect(0, 0, width, height)

    const part = (ref.c - .5) / count(ref.e, ref.b)
    const goal = { x: .07 + .86 * part, y: .25 - .11 * Math.sin(Math.PI * part) }
    sun.x += (goal.x - sun.x) * (still ? 1 : .05)
    sun.y += (goal.y - sun.y) * (still ? 1 : .05)
    const sx = sun.x * width, sy = sun.y * height
    pen.lineWidth = 1
    for (let i = 1; i <= 13; i++) {
      pen.strokeStyle = paint(colors.gold, .30 * (1 - i / 14))
      pen.beginPath(); pen.arc(sx, sy, 32 + i * i * .9 + i * 5, 0, 7); pen.stroke()
    }
    pen.fillStyle = paint(colors.disc, colors.shine)
    pen.beginPath(); pen.arc(sx, sy, 30, 0, 7); pen.fill()

    step = ridges.length > 34 ? 8 : 5
    const columns = Math.ceil(width / step)
    lines = ridges.map((_, i) => {
      const entry = smooth(clamp(age * 1.7 - i / ridges.length * .7))
      const row = new Float32Array(columns + 1)
      for (let j = 0; j <= columns; j++) {
        const x = j * step / width
        let y = heightAt(ridges, i, x, time)
        if (entry < 1) {
          const from = old.length ? heightAt(old, Math.min(old.length - 1, Math.floor(i * old.length / ridges.length)), x, time) : height * 1.08
          y = from + (y - from) * entry
        }
        row[j] = y
      }
      return row
    })
    hovered = pointer ? ridgeAt(pointer) : -1
    lines.forEach((row, i) => {  // Lift a copy: clicks must meet the same ridges as the label.
      const ridge = ridges[i], depth = ridges.length === 1 ? .7 : i / (ridges.length - 1)
      if (pointer && hovered >= 0) {
        const near = Math.exp(-((i - hovered) ** 2) / 9) * lift * 30
        if (near > .3) row = row.map((y, j) => y - near * Math.exp(-(((j * step - pointer.x) / 150) ** 2)))
      }
      const edge = new Path2D()
      row.forEach((y, j) => j ? edge.lineTo(j * step, y) : edge.moveTo(0, y))
      const body = new Path2D(edge)
      body.lineTo(width, height); body.lineTo(0, height); body.closePath()
      // Colour gathers on the crest and thins into mist below it.
      const top = Math.min(...row), crest = ridge.field ? mix(colors.back, colors.field, .55 + .45 * depth) : mix(colors.back, colors.near, depth)
      const wash = pen.createLinearGradient(0, top, 0, top + height * .42)
      wash.addColorStop(0, paint(crest))
      wash.addColorStop(1, paint(mix(colors.mist, crest, .25)))
      pen.fillStyle = wash
      pen.fill(body)
      // Short strokes down each slope, the way an engraver shades a hill.
      const line = mix(colors.far, colors.ink, depth ** .8), hatch = new Path2D()
      for (let j = 1; j < columns; j++) {
        const slope = row[j + 1] - row[j - 1]
        const long = clamp(1.5 + slope * 1.1, 0, 11) * (.45 + .55 * depth)
        if (long < 1.2) continue
        hatch.moveTo(j * step, row[j] + 1.5)
        hatch.lineTo(j * step - long * .35, row[j] + 1.5 + long)
      }
      pen.strokeStyle = paint(line, .42); pen.lineWidth = .8; pen.stroke(hatch)
      const lit = i === hovered
      pen.strokeStyle = lit ? paint(colors.gold) : paint(ridge.field ? mix(line, colors.gold, .55) : line, .85)
      pen.lineWidth = lit ? 2.4 : .8 + .5 * depth
      pen.stroke(edge)
    })
    const ridge = ridges[hovered]
    tag.hidden = !ridge
    hero.style.cursor = ridge ? 'pointer' : ''
    if (ridge) {
      if (tag.dataset.v !== String(ridge.v)) {
        tag.dataset.v = ridge.v
        tag.replaceChildren(Object.assign(document.createElement('b'), { textContent: ridge.v }),
          ' ' + (ridge.text.length > 74 ? ridge.text.slice(0, 74).replace(/\s\S*$/, '') + '…' : ridge.text))
      }
      tag.style.left = clamp(pointer.x - tag.offsetWidth / 2, 12, width - tag.offsetWidth - 12) + 'px'
      tag.style.top = clamp(pointer.y - tag.offsetHeight - 26, 8, height) + 'px'
    }
  }
  onResize(hero, () => {
    width = hero.clientWidth; height = hero.clientHeight
    ratio = fit(canvas, width, height)
  }, signal)
  hero.addEventListener('pointermove', event => { pointer = place(event) }, { signal })
  hero.addEventListener('pointerleave', () => { pointer = null }, { signal })
  hero.addEventListener('click', event => {
    const ridge = ridges[ridgeAt(place(event))]  // A finger has already left by now, so do not use the hovered one.
    if (ridge) travel({ ...ref, v: ridge.v, to: undefined })
  }, { signal })
  loop(hero, draw, signal)
  return {
    async update(next) {
      latest = next
      const chapter = (await getBook(next.e, next.b))[next.c - 1]
      if (latest !== next) return
      old = ridges
      lines = []
      tag.hidden = true
      ref = next
      ridges = build(chapter)
      born = performance.now()
      tag.dataset.v = ''
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', t('Landscape drawn from the verses of ', 'Пейзаж от стиховете на ') + label({ ...next, v: 0 }))
    }
  }
}
