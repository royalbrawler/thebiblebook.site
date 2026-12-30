import { books } from './library.js'

const lookup = new Map()
const tip = document.querySelector('#definition')
let active, pinned, timer

function data(path) {
  if (!lookup.has(path)) {
    lookup.set(path, fetch('hebrew/' + path + '.json').then(response => {
      if (!response.ok) throw new Error('Hebrew data unavailable')
      return response.json()
    }).catch(error => {
      lookup.delete(path)
      throw error
    }))
  }
  return lookup.get(path)
}

export function hasHebrew({ b, c }) {
  return b < 39 && !(b === 18 && c === 151) && !(b === 26 && c > 12)
}

// Keep punctuation and spacing exactly as printed. The index is generated with
// the corresponding Unicode word pattern in scripts/import_hebrew.py.
function markWords(container, indexes) {
  if (!indexes?.length) return
  const text = container.textContent
  const fragment = document.createDocumentFragment()
  let from = 0, i = 0, first = true
  for (const match of text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)) {
    const key = indexes[i++]
    if (!key) continue
    const span = document.createElement('span')
    span.dataset.strong = key
    span.className = 'word'
    span.setAttribute('role','button')
    span.tabIndex = first ? 0 : -1
    first = false
    span.textContent = match[0]
    fragment.append(text.slice(from, match.index), span)
    from = match.index + match[0].length
  }
  fragment.append(text.slice(from))
  container.replaceChildren(fragment)
}

export async function annotate(section, ref) {
  if (!hasHebrew(ref)) return
  for (const e of [ref.e, ref.alt].filter(Boolean)) {
    const nodes = section.querySelectorAll('.verse[data-edition="' + e + '"] .copy')
    if (!nodes.length) continue
    try {
      const chapters = await data(e + '/' + books[ref.b].code)
      if (!section.isConnected) return
      for (const node of nodes) {
        markWords(node, chapters[ref.c - 1]?.[Number(node.closest('.verse-row').dataset.v) - 1])
      }
    } catch {
      // Scripture must remain readable even when the optional index is unavailable.
      section.dataset.studyError = 'true'
    }
  }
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
  const bg = word.closest('.verse').lang === 'bg'
  let entry
  try { entry = (await data('terms'))[word.dataset.strong] } catch { /* allow retry */ }
  if (active !== word || !word.isConnected) return
  const [lemma, latin, meaning, translation] = entry || []
  tip.querySelector('#term-language').textContent = bg ? 'Иврит' : 'Hebrew'
  tip.querySelector('#term-code').textContent = 'Strong’s H' + word.dataset.strong
  tip.querySelector('#lemma').textContent = lemma || ''
  tip.querySelector('#latin').textContent = latin || ''
  tip.querySelector('#gloss').textContent = entry ? (bg ? translation : meaning) :
    (bg ? 'Значението не се зареди. Опитайте отново.' : 'Meaning unavailable. Try again.')
  tip.lang = bg ? 'bg' : 'en'
  tip.hidden = false
  position(word)
  word.setAttribute('aria-describedby', tip.id)
}

export function bindWords(passage) {
  passage.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || pinned) return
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
    if (!word || !window.getSelection().isCollapsed) return
    if (word === pinned) closeWord()
    else showWord(word, true)
  })
  passage.addEventListener('focusin', event => {
    if (event.target.matches('.word:focus-visible')) showWord(event.target, false)
  })
  passage.addEventListener('focusout', event => {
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
