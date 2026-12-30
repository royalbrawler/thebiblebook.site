import { books, parse } from './library.js'

const lookup = new Map()
const tip = document.querySelector('#definition')
let active, pinned, timer
const root = document.documentElement
const on = () => root.dataset.words === 'on'

export function data(path) {
  if (!lookup.has(path)) {
    lookup.set(path, fetch(path + '.json').then(response => {
      if (!response.ok) throw new Error('Word data unavailable')
      return response.json()
    }).catch(error => {
      lookup.delete(path)
      throw error
    }))
  }
  return lookup.get(path)
}

// The original language with word links for a chapter, also the name of its data folder.
export function original({ b, c }) {
  if (b >= 39) return b < 66 ? 'greek' : ''
  return (b === 18 && c === 151) || (b === 26 && c > 12) ? '' : 'hebrew'
}

// Keep punctuation and spacing exactly as printed. The index is generated with
// the corresponding Unicode word pattern in scripts/import_hebrew.py and scripts/import_greek.py.
function markWords(container, indexes) {
  if (!indexes?.length) return
  const text = container.textContent
  const fragment = document.createDocumentFragment()
  let from = 0, i = 0
  for (const match of text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)) {
    const key = indexes[i++]
    if (!key) continue
    const span = document.createElement('span')
    span.dataset.strong = key
    span.className = 'word'
    span.textContent = match[0]
    fragment.append(text.slice(from, match.index), span)
    from = match.index + match[0].length
  }
  fragment.append(text.slice(from))
  container.replaceChildren(fragment)
}

// Linked words behave like ordinary text when word meanings are off.
export function updateWords(container) {
  if (!on()) closeWord()
  for (const verse of container.querySelectorAll('.copy')) {
    verse.querySelectorAll('.word').forEach((word, i) => {
      if (on()) word.tabIndex = i ? -1 : 0
      else word.removeAttribute('tabindex')
    })
  }
}

export async function annotate(section, ref) {
  const language = original(ref)
  if (!language) return
  delete section.dataset.studyError
  section.dataset.original = language
  for (const e of [ref.e, ref.alt].filter(Boolean)) {
    const nodes = section.querySelectorAll('.verse[data-edition="' + e + '"] .copy')
    if (!nodes.length) continue
    try {
      const chapters = await data(language + '/' + e + '/' + books[ref.b].code)
      if (!section.isConnected) return
      for (const node of nodes) {
        const { c, v } = parse(node.closest('.verse').dataset.ref)
        markWords(node, chapters[c - 1]?.[v - 1])
      }
    } catch {
      // Scripture must remain readable even when the optional index is unavailable.
      section.dataset.studyError = 'true'
    }
  }
  updateWords(section)
}

export function closeWord() {
  clearTimeout(timer)
  active?.classList.remove('inspecting')
  active?.removeAttribute('aria-describedby')
  active = pinned = null
  tip.hidden = true
}

function position(word) {
  const rect = word.getBoundingClientRect()
  const edge = 12
  const middle = rect.left + rect.width / 2
  const left = Math.max(edge, Math.min(middle - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - edge))
  const above = rect.top - tip.offsetHeight - 10
  const header = document.querySelector('.tools-wrap').getBoundingClientRect().bottom
  const below = rect.bottom + 10
  const top = above >= header || below + tip.offsetHeight > innerHeight ? above : below
  tip.style.left = left + 'px'
  tip.style.top = Math.max(edge, Math.min(top, innerHeight - edge - tip.offsetHeight)) + 'px'
}

async function showWord(word, pin) {
  closeWord()
  active = word
  if (pin) pinned = word
  word.classList.add('inspecting')
  const bg = root.lang === 'bg'
  const language = word.closest('.chapter').dataset.original, greek = language === 'greek'
  let entry
  try { entry = (await data(language + '/terms'))[word.dataset.strong] } catch { /* allow retry */ }
  if (active !== word || !word.isConnected) return
  const [lemma, latin, meaning, translation] = entry || []
  tip.querySelector('#term-language').textContent = greek ? (bg ? 'Гръцки' : 'Greek') : (bg ? 'Иврит' : 'Hebrew')
  tip.querySelector('#term-code').textContent = 'Strong’s ' + (greek ? 'G' : 'H') + word.dataset.strong
  const form = tip.querySelector('#lemma')
  form.textContent = lemma || ''
  form.lang = greek ? 'grc' : 'he'
  form.dir = greek ? 'ltr' : 'rtl'
  tip.querySelector('#latin').textContent = latin || ''
  tip.querySelector('#gloss').textContent = entry ? (bg && translation || meaning) :
    (bg ? 'Значението не се зареди. Опитайте отново.' : 'Meaning unavailable. Try again.')
  tip.lang = bg ? 'bg' : 'en'
  tip.querySelector('#gloss').lang = bg && entry && !translation ? 'en' : tip.lang
  const tally = tip.querySelector('.tally')
  if (tally) {
    const chapter = word.closest('.chapter')
    const edition = word.closest('.verse').dataset.edition
    const n = chapter.querySelectorAll(`.verse[data-edition="${edition}"] .word[data-strong="${word.dataset.strong}"]`).length
    tally.textContent = (bg ? `${n} ${n === 1 ? 'съвпадение' : 'съвпадения'} в главата` :
      `${n} linked ${n === 1 ? 'word' : 'words'} in this chapter`) + ' · ' + edition
  }
  tip.hidden = false
  position(word)
  word.setAttribute('aria-describedby', tip.id)
}

export function bindWords(passage) {
  passage.addEventListener('pointerover', event => {
    if (!on() || event.pointerType === 'touch' || pinned) return
    const word = event.target.closest('.word')
    if (!word) return
    clearTimeout(timer)
    timer = setTimeout(() => showWord(word, false), 180)
  })
  passage.addEventListener('pointerout', event => {
    if (event.target.closest('.word') && !pinned) {
      clearTimeout(timer)
      timer = setTimeout(closeWord, 160)
    }
  })
  tip.addEventListener('pointerenter', () => clearTimeout(timer))
  tip.addEventListener('pointerleave', () => { if (!pinned) closeWord() })
  document.addEventListener('pointerdown', event => {
    if (!tip.contains(event.target) && event.target !== pinned) closeWord()
  })
  passage.addEventListener('click', event => {
    const word = event.target.closest('.word')
    if (!word || !on() || !window.getSelection().isCollapsed) return
    if (word === pinned) closeWord()
    else showWord(word, true)
  })
  // Only the word in focus is announced as a button, so that a screen reader reads a verse as plain text.
  passage.addEventListener('focusin', event => {
    if (event.target.matches('.word')) event.target.setAttribute('role', 'button')
    if (event.target.matches('.word:focus-visible')) showWord(event.target, false)
  })
  passage.addEventListener('focusout', event => {
    if (event.target.matches('.word')) event.target.removeAttribute('role')
    if (event.target === active) closeWord()
  })
  passage.addEventListener('keydown', event => {
    const word = event.target.closest('.word')
    if (!word) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      showWord(word, true)
    } else if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault()
      event.stopPropagation()
      const next = event.key === 'ArrowLeft' ? word.previousElementSibling : word.nextElementSibling
      if (next) {
        word.tabIndex = -1
        next.tabIndex = 0
        next.focus()
      }
    }
  })
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeWord() })
  window.addEventListener('scroll', closeWord, { passive:true })
  window.addEventListener('resize', closeWord)
}
