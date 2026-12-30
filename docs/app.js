import { init, editions, getBook, hash, parse, label, name, count, isNew,
         adjacent, findBooks, reference, search, translated } from './library.js'
import { annotate, bindWords, closeWord, original, updateWords } from './hebrew.js'
import { createStream, fetchChapter } from './stream.js'
import { createBackground } from './background.js'
import { createTimeline } from './timeline.js'

const $ = selector => document.querySelector(selector)
const dialog = $('dialog')
const panel = $('#panel')
const passage = $('#passage')
const root = document.documentElement
const start = { e: 'BSB', b: 0, c: 1 }
let current = start
let generation = 0, searchId = 0, toastTimer, placeTimer, found
let lastEnglish = 'BSB'
const languageOf = e => ({ BG: 'bg', GRK: 'grc' }[e] || 'en')
const t = (en, bg) => settings.language === 'bg' ? bg : en

function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  use.setAttribute('href', 'assets/icons.svg#' + id)
  svg.append(use)
  svg.setAttribute('aria-hidden', 'true')
  return svg
}
function describe(node, text) {
  node.setAttribute('aria-label', text)
  node.title = text
  return node
}
function button(text, fn, cls = '', graphic) {
  const node = el('button', cls, text)
  if (graphic) node.prepend(icon(graphic))
  node.onclick = fn
  return node
}
function notify(text, undo) {
  clearTimeout(toastTimer)
  const toast = $('#toast')
  const clear = () => toast.replaceChildren()
  toast.replaceChildren(text)
  if (undo) toast.append(button(t('Undo','Отмени'), () => { clear(); undo() }))
  toastTimer = setTimeout(clear, undo ? 6000 : 3400)
}
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem('bible.' + key)) ?? fallback }
  catch { return fallback }
}
function store(key, value) {
  try { localStorage.setItem('bible.' + key, JSON.stringify(value)) }
  catch { notify(t('Browser storage is unavailable.', 'Браузърът не позволява запис.')) }
}
// The theme follows the device until the reader chooses one.
const night = matchMedia('(prefers-color-scheme: dark)')
const settings = {
  size: 22, font: 'serif', background: 'surprise', words: 'on',
  language: navigator.languages.find(code => /^(bg|en)\b/i.test(code))?.toLowerCase().startsWith('bg') ? 'bg' : 'en',
  ...load('settings', {})
}
if (!['bg', 'en'].includes(settings.language)) settings.language = 'en'
function savedList(key) {
  const items = load(key, [])
  if (!Array.isArray(items)) return []
  return items.filter(item => key === 'history' ? typeof item === 'string' : typeof item?.hash === 'string')
}
const bookmarks = savedList('bookmarks')
let recent = savedList('history')

function openPanel(title, back) {
  closeWord()
  panel.replaceChildren()
  $('#dialog-title').textContent = title
  $('#back').hidden = !back
  $('#back').onclick = back || null
  dialog.className = ''
  if (dialog.open) $('#dialog-title').focus()  // The control that was just used is gone.
  else {
    dialog.append($('#toast'))  // Everything outside an open dialog is blurred and inactive.
    dialog.showModal()
  }
  panel.scrollTop = 0
}
$('#close').onclick = () => dialog.close()
dialog.addEventListener('close', () => { if (!dialog.open) document.body.append($('#toast')) })
dialog.addEventListener('click', event => {
  if (event.target === dialog) {
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close()
  }
})

function applySettings() {
  root.dataset.theme = settings.theme || (night.matches ? 'dark' : 'light')
  root.dataset.font = settings.font
  root.dataset.hints = settings.hints ?? true
  root.dataset.words = settings.words
  $('#hebrew').setAttribute('aria-pressed', settings.words === 'on')
  updateWords(passage)
  root.style.setProperty('--reading-size', settings.size + 'px')
  const dark = root.dataset.theme === 'dark'
  describe($('#theme'), dark ? t('Light mode','Светъл режим') : t('Dark mode','Тъмен режим'))
    .replaceChildren(icon(dark ? 'sun' : 'moon'))
}
function toggleWords() {
  const on = settings.words !== 'on'
  changeSetting('words', on ? 'on' : 'off')
  if (!on) return
  if (stream.currentSection()?.dataset.studyError) show(current, true)
  const greek = original(current) === 'greek'
  const every = current.e === 'GRK' || root.dataset.hints !== 'true'  // Nothing is underlined.
  notify(t(`Select ${every ? 'a' : 'an underlined'} word to see its ${greek ? 'Greek' : 'Hebrew'} meaning.`,
    `Изберете ${every ? '' : 'подчертана '}дума, за да видите значението ѝ на ${greek ? 'гръцки' : 'иврит'}.`))
}
function wordPanel() {
  const greek = original(current) === 'greek'
  openPanel(t('Word meanings','Значения на думите'), settingsPanel)
  const instructions = t(`Hover over a linked word or tap it to see its ${greek ? 'Greek' : 'Hebrew'} dictionary form, transliteration and possible meanings. Select the verse number for bookmarks and sharing.`,
    `Задръжте показалеца върху свързана дума или я докоснете, за да видите речниковата ѝ форма на ${greek ? 'гръцки' : 'иврит'}, транслитерацията и възможните значения. За отметки и споделяне изберете номера на стиха.`)
  const detail = t('Meanings vary by context. Word links use the Berean translation tables. Matching in other translations is automatic and covers selected words.',
    'Значението зависи от контекста. Връзките се основават на таблиците на Berean. В другите преводи са свързани автоматично само избрани думи. Някои значения са на английски.') +
    (greek ? '' : t(' Aramaic passages are unmarked.', ' Арамейските пасажи са без връзки.'))
  const all = current.e === 'GRK' && !current.alt  // Every word is linked, so none is underlined.
  const option = el('label','hint-option')
  const box = el('input')
  box.type = 'checkbox'
  box.checked = root.dataset.hints === 'true'
  box.onchange = () => changeSetting('hints',box.checked)
  option.append(box,t('Underline linked words','Подчертай свързаните думи'))
  const credit = el('div','note')
  const lexicon = greek ? 'TBESG' : 'TBESH'
  credit.append(t(`Dictionary forms and short definitions adapted from ${lexicon} by Tyndale House and `,
    `Речникови форми и кратки значения по ${lexicon} на Tyndale House и `))
  for (const [title, href] of [
    ['STEP Bible', 'https://www.stepbible.org/'],
    ['Data', 'https://stepbible.github.io/STEPBible-Data/'],
    ['CC BY 4.0','https://creativecommons.org/licenses/by/4.0/'],
    ['Berean tables','https://berean.bible/downloads.htm']
  ]) {
    const link = el('a','',title)
    link.href = href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    if (credit.children.length) credit.append(' · ')
    credit.append(link)
  }
  option.hidden = all
  panel.append(el('p','study-help',instructions), option,
    el('p','note',detail),el('p','note',t('Keyboard: Tab to a linked word, then use ← and → within the verse. Escape closes the definition.',
    'С Tab изберете дума. Със стрелките ← и → преминавате към други думи в стиха. Escape затваря значението.')),credit)
  if (stream.currentSection()?.dataset.studyError) {
    panel.append(button(t('Retry word links','Зареди отново'), () => show(current,true), 'control'))
  }
}
function changeSetting(key, value) {
  if (key === 'theme' && value === 'dark' && root.dataset.theme !== 'dark') settings.day = root.dataset.theme
  settings[key] = value
  store('settings', settings)
  applySettings()
  if (key === 'background') background.use(value)
}
function options(key, title, labels, changed) {
  const group = el('div', 'options')
  for (const [k, label] of Object.entries(labels)) {
    const option = button(label, () => {
      changeSetting(key, k)
      for (const item of group.children) item.setAttribute('aria-pressed', item === option)
      changed?.()
    }, 'control ' + k)
    option.setAttribute('aria-pressed', k === (settings[key] ?? root.dataset[key]))
    group.append(option)
  }
  panel.append(el('h3', '', title), group)
}
function settingsPanel() {
  openPanel(t('Reading settings', 'Настройки за четене'))
  const row = el('div', 'font-step')
  const value = el('output')
  const less = describe(button('', () => adjust(-2), 'icon', 'minus'), t('Smaller text', 'По-малък текст'))
  const more = describe(button('', () => adjust(2), 'icon', 'plus'), t('Larger text', 'По-голям текст'))
  function adjust(by) {
    if (by) changeSetting('size', settings.size + by)
    value.textContent = settings.size + ' px'
    less.disabled = settings.size <= 16
    more.disabled = settings.size >= 34
  }
  adjust(0)
  row.append(el('span', '', t('Text size','Размер на текста')), less, value, more)
  panel.append(row)
  options('font', t('Typeface','Шрифт'), { serif: t('Serif','Серифен'), sans: t('Sans serif','Безсерифен') })
  options('theme', t('Theme','Тема'), { light: t('Light','Светла'), paper: t('Sepia','Сепия'), dark: t('Dark','Тъмна') })
  options('words', t('Word meanings','Значения на думите'), { off: t('Off','Изключени'), on: t('On','Включени') })
  if ($('#hebrew').hidden) {
    panel.append(el('p', 'note', t('Word meanings are unavailable for this chapter.',
      'За тази глава няма свързани думи.')))
  } else {
    panel.append(button(t('How it works and sources','Как работи и източници'), wordPanel, 'link'))
  }
  options('background', t('Background','Фон'), {
    surprise: t('Surprise me','Изненадай ме'), lamp: t('Valley','Долина'), roots: t('Original words','Думи от оригинала'),
    terrain: t('Mountains','Планини'), still: t('Still picture','Неподвижна картина')
  })
  panel.append(el('p','note',t('Mountains: each ridge is a verse. Original words: the chapter’s own Hebrew or Greek. On a wide screen, each dot beside the text is a word. Surprise me: a different background on each visit.',
    'Планини: всеки хребет е стих. Думи от оригинала: думите на главата на иврит или гръцки. На широк екран всяка точка до текста е дума. Изненадай ме: различен фон при всяко посещение.')))
}

function localize() {
  root.lang = settings.language
  $('.brand').lastChild.textContent = t('Holy Bible', 'Библия')
  $('.brand').setAttribute('aria-label', t('Holy Bible home','Библия · начало'))
  $('.skip').textContent = t('Skip to scripture', 'Към текста')
  $('nav').setAttribute('aria-label', t('Library', 'Библиотека'))
  for (const [id, text] of [
    ['bookmarks', t('Bookmarks', 'Отметки')], ['history', t('History', 'История')],
    ['search', t('Search the Bible', 'Търсене в Библията')], ['compare', t('Compare', 'Сравни')],
    ['hebrew', t('Word meanings', 'Значения')]
  ]) {
    $('#' + id + ' span').textContent = text
    $('#' + id).setAttribute('aria-label', text)
  }
  const code = settings.language.toUpperCase()
  $('#language span').textContent = code
  describe($('#language'), code + ', ' + t('Language', 'Език'))
  describe($('#type'), t('Reading settings', 'Настройки за четене'))
  describe($('#back'), t('Back', 'Назад'))
  describe($('#close'), t('Close', 'Затвори'))
  describe($('#share'), t('Share chapter', 'Сподели глава'))
  applySettings()
}

// The Greek edition names its books in the interface's language.
const titleLanguage = e => e === 'GRK' ? settings.language : languageOf(e)
function updateTools() {
  const { e, b, alt } = current
  document.body.classList.toggle('parallel', !!alt)
  $('#testament').textContent = isNew(b) ? t('New Testament','Нов завет') : t('Old Testament','Стар завет')
  const title = label({ ...current, v: 0 })
  $('#title').textContent = title
  $('#title').lang = titleLanguage(e)
  $('#title').className = title.length > 18 ? 'long' : title.length > 11 ? 'medium' : ''
  document.title = label(current) + ' · ' + e + ' — ' + t('Holy Bible', 'Библия')
  describe($('#choose'),t('Books & Chapters','Книги и глави') + ' · ' + title)
  $('#choose span').replaceChildren(el('bdi', '', name(e, b)), ' ' + current.c)
  $('#choose span').lang = titleLanguage(e)
  timeline.update(current)
  $('#edition span').textContent = e
  describe($('#edition'), e + ', ' + editions[e].name)
  const comparisons = available().filter(key => key !== e)
  $('#compare').disabled = !comparisons.length && !alt
  describe($('#compare'), $('#compare').disabled ? t('Only available in this edition','Само в този превод') :
    t('Compare translations','Сравни преводи'))
  $('#compare').setAttribute('aria-pressed', !!alt)
  $('#columns').hidden = !alt
  $('#columns').replaceChildren()
  $('#credits').replaceChildren()
  for (const key of [e, alt].filter(Boolean)) {
    const edition = editions[key]
    if (alt) {
      const select = button(key, () => editionPanel(key === alt), 'column')
      select.append(el('span','',edition.name), icon('down'))
      $('#columns').append(select)
    }
    const source = el('a', '', edition.name + ' · ' + ({ BG: 'Читанка', GRK: 'Berean Bible' }[key] || 'eBible.org'))
    source.href = edition.source
    source.target = '_blank'
    source.rel = 'noopener noreferrer'
    $('#credits').append(source)
  }
  const greek = original(current) === 'greek'
  $('#hebrew').hidden = !original(current) || !!stream.currentSection()?.dataset.noLinks
  $('#hebrew b').textContent = greek ? 'α' : 'א'
  $('#hebrew b').lang = greek ? 'grc' : 'he'
  updateBookmarks()
  background.update(current)
}

function render({ section, first, ref:chapterRef, primary, secondary, pairs, other }) {
  const fragment = document.createDocumentFragment()
  const { e, alt, b, c } = chapterRef
  const reference = label({e,b,c})
  section.setAttribute('aria-label', reference)
  if (!first) {
    const title = el('h2','chapter-break')
    title.append(el('span','',reference))
    title.lang = titleLanguage(e)
    fragment.append(title)
  }
  if (alt && !secondary) {
    fragment.append(el('p','note',t('This chapter is unavailable in ', 'Тази глава липсва в ') + alt + '.'))
  } else if (!pairs && first && alt && (e === 'BG' || alt === 'BG')) {
    fragment.append(el('p','note', t('Compared by number. Some verses are numbered differently in the Synodal edition.',
      'Сравнението е по номера. Някои стихове в Синодалното издание са номерирани различно.')))
  }
  function notes(key) {
    for (const chapter of [primary, secondary]) {
      for (const text of chapter?.[key] || []) fragment.append(el('p','introduction',text))
    }
  }
  notes('intro')
  const length = Math.max(primary.verses.length, secondary?.verses.length || 0)
  const rows = pairs || Array.from({ length }, (_, i) => [i+1, c, i+1])
  let lastChapter
  for (const [v, otherC, otherV] of rows) {
    const parallel = other?.[otherC-1]
    if (!primary.verses[v-1] && !parallel?.verses[otherV-1]) continue
    if (pairs && lastChapter !== otherC) {
      fragment.append(el('p','note parallel-ref', reference + ' · ' + label({e:alt, b, c:otherC})))
      lastChapter = otherC
    }
    const heading = primary.headings?.[v]
    if (heading) fragment.append(el(first ? 'h2' : 'h3','section-title',heading))
    const row = el('div', 'verse-row')
    if (v) {
      row.id = first ? 'verse-' + v : 'verse-' + b + '-' + c + '-' + v
      row.dataset.v = v
      if (chapterRef.v && v >= chapterRef.v && v <= (chapterRef.to ?? chapterRef.v)) row.classList.add('target')
    }
    for (const [chapter, key, ch, verse] of [[primary, e, c, v], [parallel, alt, otherC, otherV]]) {
      if (!chapter) continue
      const text = chapter.verses[verse-1]
      const ref = { e: key, b, c:ch, v:verse }
      const p = el('p','verse')
      p.lang = languageOf(key)
      p.dataset.edition = key
      if (text) {
        p.dataset.ref = hash(ref)
        p.classList.toggle('saved', saved(ref))
        const number = describe(button(verse, () => versePanel(ref, text), 'number'), label(ref) + ' · ' + key)
        number.dataset.edition = key
        p.append(number, el('span','copy',text))
        p.onclick = event => {
          if (event.target.closest('button,[data-words=on] .word') || !window.getSelection().isCollapsed) return
          versePanel(ref, text)
        }
      } else if (verse) {
        p.append(el('span','note', t('No verse at this number','Няма стих с този номер')))
      } else {
        p.classList.add('unpaired')
        p.setAttribute('aria-hidden', 'true')
      }
      row.append(p)
    }
    fragment.append(row)
  }
  notes('outro')
  section.replaceChildren(fragment)
  if (original(chapterRef)) {
    annotate(section, chapterRef).then(() => {
      if (!section.isConnected || !section.children.length || section.dataset.studyError) return
      if (!section.querySelector('.word')) section.dataset.noLinks = 'true'
      if (section === stream.currentSection()) $('#hebrew').hidden = !!section.dataset.noLinks
    })
  }
}

// Scrolling down tucks the header away until the reader scrolls up or tabs into it.
let lastY = 0
function tuck() {
  const y = window.scrollY
  if (Math.abs(y - lastY) < 8) return
  // Not before the text fills the room that this frees.
  document.body.classList.toggle('compact', y > lastY && $('.reader').getBoundingClientRect().top < 40)
  lastY = y
}

// The first verse on screen and its distance from the toolbar.
function topVerse() {
  if (!window.scrollY) return
  const top = $('.tools-wrap').getBoundingClientRect().bottom
  const row = [...(stream.currentSection()?.querySelectorAll('.verse-row[data-v]') || [])]
    .find(row => row.getBoundingClientRect().bottom > top)
  return row && { v: +row.dataset.v, offset: row.getBoundingClientRect().top - top }
}
// Back and reload read the history entry. The next visit reads the browser's storage.
function savePlace() {
  clearTimeout(placeTimer)
  if (!stream.currentSection()) return
  const at = topVerse()
  history.replaceState(at || null, '')
  try { localStorage.setItem('bible.place', JSON.stringify({ hash: hash(current), at })) } catch { /* Not essential. */ }
}
function remember(ref) {
  const here = hash(ref)
  recent = [here, ...recent.filter(item => item !== here)].slice(0, 40)
  store('history', recent)
}
const stream = createStream({
  passage, status:$('#more'), toolbar:$('.tools-wrap'), render, failed:errorPanel,
  activate(ref) {
    current = ref
    history.replaceState(null, '', hash(ref))
    remember(ref)
    updateTools()
  }
})

const timeline = createTimeline({ node:$('#timeline'), t, open:b => chapterPanel(b, current.e) })
const background = createBackground({ hero:$('.hero'), passage, t, travel:go })

function errorPanel(target, retry) {
  target.replaceChildren(el('p', 'note', t('Could not load the text. Check your connection.', 'Текстът не се зареди. Проверете връзката си.')),
    button(t('Try again','Опитайте отново'), retry, 'control'))
}
// The next chapters follow by themselves. This leads back from the first one.
function linkPrevious(ref) {
  const previous = adjacent(ref, -1), link = $('#previous')
  link.hidden = !previous
  if (!previous) return
  if (previous.alt && count(previous.alt, previous.b) < previous.c) previous.alt = undefined  // Nothing to compare there.
  const text = el('span', '', label(previous))
  text.lang = titleLanguage(ref.e)
  link.href = hash(previous)
  link.setAttribute('aria-label', t('Previous chapter', 'Предишна глава') + ': ' + label(previous))
  link.replaceChildren(icon('back'), text)
}
async function show(ref, keepPlace = false, place) {
  const id = ++generation
  const { e } = ref
  const before = current, at = keepPlace && topVerse()
  const reading = passage.contains(document.activeElement)
  clearTimeout(placeTimer)
  closeWord()
  stream.stop()
  dialog.close()
  current = ref
  updateTools()
  const slow = setTimeout(() => {
    if (generation !== id) return
    const note = el('p','note loading', t('Loading ','Зарежда се ') + label({ ...ref, v:0 }) + '…')
    note.setAttribute('role','status')
    passage.replaceChildren(note)
  }, 300)
  try {
    const page = await fetchChapter(ref).finally(() => clearTimeout(slow))
    if (generation !== id) return
    const missing = ref.v && !page.primary.verses[ref.v - 1]
    const missingEnd = ref.to && !page.primary.verses[ref.to - 1]
    if (missing || missingEnd) {
      ref = page.ref = { ...ref, v: missing ? 0 : ref.v, to: undefined }
      history.replaceState(null, '', hash(ref))
    }
    current = ref
    if (e !== 'BG' && e !== 'GRK') lastEnglish = e
    stream.start(page)
    linkPrevious(ref)
    updateTools()
    remember(ref)
    if (missing || missingEnd) notify(t('Verse unavailable in this chapter.', 'Няма такъв стих в тази глава.'))
    const target = ref.v && $('#verse-' + ref.v)
    if (at) {
      const { c, v } = translated({ ...before, v: at.v }, e)
      place = c === ref.c ? { v, offset: at.offset } : undefined
    }
    const row = Number.isInteger(place?.v) && Number.isFinite(place.offset) && $('#verse-' + place.v)
    if (row) {
      // Twice, because the toolbar moves until it sticks.
      for (let i = 0; i < 2; i++) {
        window.scrollBy(0, row.getBoundingClientRect().top - $('.tools-wrap').getBoundingClientRect().bottom - place.offset)
      }
    } else if (target) {
      target.scrollIntoView({ block: 'center' })
    } else {
      window.scrollTo(0, 0)
    }
    if (reading) passage.focus({ preventScroll: true })
    // The page moved under a resting mouse, which did not point at anything new.
    passage.classList.add('jumped')
    window.addEventListener('pointermove', () => passage.classList.remove('jumped'), { once: true })
    savePlace()
  } catch (error) {
    if (id !== generation) return
    console.error(error)
    errorPanel(passage, () => show(ref, false, place))
    window.scrollTo(0, 0)
  }
}
function go(ref, keepPlace = false) {
  if (!ref) return
  if (ref.alt && count(ref.alt, ref.b) < ref.c) {
    ref = { ...ref, alt: undefined }
    notify(t('Comparison unavailable for this chapter.', 'Няма паралелен текст за тази глава.'))
  }
  savePlace()
  if (hash(ref) !== location.hash) history.pushState(null, '', hash(ref))
  show(ref, keepPlace)
}
const home = e => ({ e, b: editions[e].books[0].b, c: 1 })
function route() {
  const ref = parse(location.hash)
  if (ref) return show(ref, false, history.state)
  const last = load('place'), recently = parse(recent[0])
  const first = home((recently ? recently.e === 'BG' : settings.language === 'bg') ? 'BG' : start.e)
  if (location.hash) {
    notify(t('Unknown passage. Showing ', 'Непознат откъс. Показано е ') + label(first) + '.')
    history.replaceState(null, '', hash(first))
    return show(first)
  }
  // The plain address continues where the reader stopped.
  const saved = parse(last?.hash)
  const next = saved || recently || first
  history.replaceState(null, '', hash(next))
  show(next, false, saved && last.at)
}

// Book, chapter and translation selection
function inputField(placeholder) {
  const field = el('label','field')
  const input = el('input')
  input.type = 'search'
  input.autocomplete = 'off'
  input.placeholder = placeholder
  input.setAttribute('aria-label', placeholder)
  field.append(icon('search'), input)
  return { field, input }
}
function bookPanel() {
  openPanel(t('Books & Chapters','Книги и глави'))
  const { field, input } = inputField(t('Find a book','Намери книга'))
  const tabs = el('div','tabs')
  const grid = el('div','grid')
  const { b, e } = current
  let tab = isNew(b) ? 1 : (e === 'WEB' && b >= 66 ? 2 : 0)
  function display() {
    const term = input.value.trim()
    grid.replaceChildren()
    Array.from(tabs.children).forEach((item, i) => item.setAttribute('aria-pressed', !term && tab === i))
    const version = tab === 2 ? 'WEB' : e
    for (const book of findBooks(term, version)) {
      const group = isNew(book.b) ? 1 : (version === 'WEB' && book.b >= 66 ? 2 : 0)
      if (!term && tab !== group) continue
      const row = button(name(version,book.b), () => chapterPanel(book.b, version))
      row.setAttribute('aria-current', e === version && book.b === b)
      grid.append(row)
    }
    if (!term && tab === 2) {
      grid.append(button('Psalm 151', () => go({ e:'WEB', b:18, c:151 })))
      grid.prepend(el('p','note',t('The World English Bible includes these additional texts, many of which are read in Orthodox churches.',
        'World English Bible включва и тези допълнителни текстове. Много от тях се четат в православните църкви.')))
    }
    if (!grid.children.length) grid.append(el('p','note', t('No books found.', 'Няма намерени книги.')))
    panel.scrollTop = 0
  }
  const labels = e === 'GRK' ? [] : [t('Old Testament','Стар завет'), t('New Testament','Нов завет')]
  if (e !== 'BG' && e !== 'GRK') labels.push(t('Deuterocanon','Второканонични'))
  labels.forEach((text, i) => tabs.append(button(text, () => {
    input.value = ''
    tab = i
    display()
  })))
  input.oninput = display
  input.onkeydown = event => {
    if (event.key === 'Enter') grid.querySelector('button')?.click()
  }
  panel.append(field, tabs, grid)
  display()
}
function chapterPanel(b, e) {
  openPanel(name(e, b), bookPanel)
  const grid = el('div','chapters')
  for (let c = 1; c <= count(e, b); c++) {
    const item = button(c, () => go({ e, b, c, alt: current.e === e ? current.alt : undefined }))
    item.setAttribute('aria-current', b === current.b && c === current.c)
    grid.append(item)
  }
  panel.append(el('h3', '', t('Choose a chapter','Изберете глава') + ' · ' + e), grid)
  grid.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
}
function available() {
  return Object.keys(editions).filter(key => count(key, current.b) >= current.c)
}
function switchTo(e) {
  const { b, c, alt } = current
  if (e === current.e) return dialog.close()
  if (count(e, b) < c) {
    const first = home(e)
    go(first)
    notify(t('This chapter is unavailable. Opened ', 'Тази глава липсва. Отворена е ') + label(first) + '.')
    return
  }
  const next = translated(current, e)
  if (current.to && translated({ ...current, v: current.to, to: undefined }, e).c !== next.c) {
    notify(t('This range spans two Psalms. Only the first chapter is highlighted.',
      'Откъсът обхваща два псалма. Откроена е само частта в първата глава.'))
  }
  go({ ...next, alt: alt === e ? current.e : alt }, true)
}
function translationRow(key, title, detail, selected, fn) {
  const row = button('', fn, 'translation')
  const text = el('div','',title)
  text.append(el('small','',detail))
  row.append(el('strong','',key), text)
  if (selected) row.append(icon('check'))
  return row
}
const opensAt = key => t('Opens at ', 'Отваря ') + label(home(key))
const english = () => count(lastEnglish, current.b) >= current.c ? lastEnglish : 'WEB'
function languagePanel() {
  openPanel(t('Language', 'Език'))
  options('language', t('Menus and buttons','Менюта и бутони'), { en: 'English', bg: 'Български' }, () => {
    localize()
    show(current, true)
    languagePanel()
  })
  panel.append(el('h3', '', t('Bible text','Библейски текст')))
  editionRows()
}
function editionPanel(secondary = false) {
  openPanel(secondary ? t('Compare with', 'Сравни с') : t('Bible translation','Превод на Библията'))
  editionRows(secondary)
}
function editionRows(secondary = false) {
  const descriptions = {
    BSB: t('Modern English · 66 books', 'Съвременен английски · 66 книги'),
    WEB: t('English · Includes the Deuterocanon', 'Английски · С второканонични книги'),
    ASV: t('Traditional English · 1901', 'Английски · Издание от 1901 г.'),
    BG: t('Bulgarian Orthodox · 77 books', 'Българска православна Библия · 77 книги'),
    GRK: t('Ancient Greek · New Testament', 'Старогръцки · Нов завет')
  }
  for (const [key, edition] of Object.entries(editions)) {
    if (secondary && (key === current.e || !available().includes(key))) continue
    panel.append(translationRow(key, edition.name, available().includes(key) ? descriptions[key] : opensAt(key),
      key === (secondary ? current.alt : current.e), () => secondary ? go({ ...current, alt:key }, true) : switchTo(key)))
  }
}

// Saving and sharing use canonical URLs, so bookmarks survive a reload.
function saved(ref) {
  return bookmarks.some(item => item.hash === hash(ref))
}
function chapterRef() {
  const { e, b, c } = current
  return { e, b, c }
}
function updateBookmarks() {
  const active = saved(chapterRef())
  $('#save').setAttribute('aria-pressed', active)
  describe($('#save'), active ? t('Remove bookmark','Премахни отметката') : t('Bookmark chapter','Запази главата'))
  for (const p of passage.querySelectorAll('.verse')) {
    p.classList.toggle('saved', bookmarks.some(item => item.hash === p.dataset.ref))
  }
}
function toggleBookmark(ref, text) {
  const index = bookmarks.findIndex(item => item.hash === hash(ref))
  const keep = () => {
    store('bookmarks', bookmarks)
    updateBookmarks()
  }
  if (index >= 0) {
    const [removed] = bookmarks.splice(index, 1)
    notify(t('Bookmark removed','Отметката е премахната'), () => {
      bookmarks.splice(index, 0, removed)
      keep()
      if (dialog.open && dialog.classList.contains('bookmarks')) libraryPanel(true)
    })
  } else {
    bookmarks.unshift({ hash:hash(ref), text })
    notify(t('Bookmark saved','Отметката е запазена'))
  }
  keep()
}
function libraryPanel(isSaved) {
  openPanel(isSaved ? t('Bookmarks', 'Отметки') : t('Reading history','История на четенето'))
  if (isSaved) dialog.classList.add('bookmarks')
  const list = isSaved ? bookmarks : recent.map(hash => ({ hash }))
  for (const item of list) {
    const ref = parse(item.hash)
    if (!ref) continue
    const row = el('div','entry')
    const link = button('', () => go(ref), 'result')
    link.append(el('strong','',label(ref) + ' · ' + ref.e + (ref.alt ? ' + ' + ref.alt : '')))
    if (item.text) {
      const text = el('span','',item.text)
      text.lang = languageOf(ref.e)
      link.append(text)
    }
    row.append(link)
    if (isSaved) {
      row.append(describe(button('', () => {
        toggleBookmark(ref)
        const next = row.nextElementSibling?.querySelector('button') || $('#dialog-title')
        row.remove()
        if (bookmarks.length) next.focus()
        else libraryPanel(true)
      },'icon','close'), t('Remove bookmark','Премахни отметката')))
    }
    panel.append(row)
  }
  if (!panel.children.length) {
    panel.append(el('p','note', isSaved ? t('Use the bookmark icon to save a chapter, or select a verse to save it here.',
      'Запазете глава с иконата за отметка или изберете отделен стих.') : t('No reading history.','Няма история.')))
  }
  panel.append(el('p','note',t('Saved in this browser only.','Съхранява се само в този браузър.')))
  if (!isSaved && recent.length) {
    panel.append(button(t('Clear history','Изчисти историята'), () => {
      recent = []
      store('history', recent)
      libraryPanel(false)
    },'control'))
  }
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    dialog.close()
    notify(t('Copied to clipboard','Копирано'))
  } catch {
    const field = el('textarea','fallback')
    field.value = text
    field.readOnly = true
    panel.append(el('p','note',t('Select and copy the text below.', 'Маркирайте и копирайте текста.')), field)
    field.select()
    field.focus()
  }
}
function versePanel(ref, text) {
  openPanel(label(ref) + ' · ' + ref.e)
  const url = new URL(hash(ref), location.href).href
  if (text) {
    const quote = el('blockquote','',text)
    quote.lang = languageOf(ref.e)
    panel.append(quote)
    const action = saved(ref) ? t('Remove bookmark','Премахни отметката') : t('Bookmark verse','Запази стиха')
    panel.append(button(action, () => { dialog.close(); toggleBookmark(ref, text) }, 'action','bookmark'))
    panel.append(button(t('Copy verse','Копирай стиха'), () => copy(text + '\n— ' + label(ref) + ' (' + ref.e + ')'), 'action','copy'))
  } else panel.append(el('p','note',url))
  panel.append(button(t('Copy link','Копирай връзка'), () => copy(url), 'action','link'))
  if (navigator.share) panel.append(button(t('Share','Сподели'), async () => {
    try { await navigator.share({ title:label(ref), text, url }); dialog.close() }
    catch (err) { if (err.name !== 'AbortError') await copy(url) }
  }, 'action','share'))
}

function searchPanel() {
  const { e } = current
  openPanel(t('Search the Bible', 'Търсене в Библията') + ' · ' + e)
  const key = e + settings.language
  if (found?.key === key) {  // Return to the results after opening one of them.
    panel.append(...found.nodes)
    panel.scrollTop = found.top
    if (matchMedia('(hover: hover)').matches) {  // On a phone the keyboard would cover them.
      found.input.focus({ preventScroll: true })
      found.input.select()
    }
    return
  }
  const form = el('form','search-form')
  const { input, field } = inputField(t('Passage or phrase', 'Препратка или израз'))
  const submit = button(t('Search','Търси'), null, 'control primary')
  form.append(field, submit)
  const results = el('div', 'results')
  panel.append(form, results)
  input.focus()
  function examples() {
    results.replaceChildren(el('h3','',t('Jump to a passage','Към откъс')))
    const group = el('div','examples')
    for (const [b,c,v] of [[42,3,16],[18,e === 'BG' ? 22 : 23,0],[45,13,0]]) {
      const ref = { e,b,c,v }
      if (count(e, b) < c) continue
      group.append(button(label(ref), () => go(ref), 'control'))
    }
    results.append(group,el('p','note', t('Enter a reference, or search for a word or phrase across this translation.',
      'Въведете препратка или потърсете дума или израз в целия превод.')))
  }
  examples()
  input.oninput = () => {
    searchId++
    found = undefined
    results.replaceChildren()
    if (!input.value.trim()) examples()
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const query = input.value.trim().normalize('NFC')
    if (!query) return examples()
    const id = ++searchId
    found = undefined
    const inactive = () => searchId !== id || !dialog.open || !form.isConnected
    const status = el('p','note')
    status.setAttribute('role','status')
    results.replaceChildren(status)
    const ref = reference(query, e)
    try {
      if (ref) {
        const verses = !ref.invalid && ref.v && (await getBook(e,ref.b))[ref.c-1].verses
        if (ref.invalid || (ref.v && !verses[ref.v-1]) || (ref.to && !verses[ref.to-1])) {
          const chapters = count(e, ref.b), c = Math.max(1, Math.min(ref.c, chapters)), near = { e, b:ref.b, c, alt:current.alt }
          const length = (await getBook(e, ref.b))[c-1].verses.length
          if (inactive()) return
          status.textContent = t('No such passage in this translation. ', 'Няма такъв откъс в този превод. ') + (c === ref.c ?
            t(`${label(near)} has ${length} verses.`, `${label(near)} има ${length} стиха.`) :
            name(e, ref.b) + t(` has ${chapters} ${chapters === 1 ? 'chapter' : 'chapters'}.`, ` има ${chapters} ${chapters === 1 ? 'глава' : 'глави'}.`))
          results.append(button(label(near), () => go(near), 'control'))
        } else if (!inactive()) go({ e, b:ref.b, c:ref.c, v:ref.v, to:ref.to, alt:current.alt })
        return
      }
      const progress = n => { if (!inactive()) status.textContent = t('Searching… ', 'Търсене… ') + n + ' / ' + editions[e].books.length }
      progress(0)
      const hits = await search(query, e, progress, inactive)
      if (inactive()) return
      const one = hits.length === 1
      status.textContent = hits.length ? hits.length + t(one ? ' result' : ' results', one ? ' резултат' : ' резултата') :
        t('No matching verses. Try fewer words.','Няма съвпадения. Опитайте с по-малко думи.')
      found = { key, input, nodes: [form, results], top: 0 }
      let shown = 0
      const more = button(t('Show more','Още резултати'), displayMore,'control')
      function displayMore() {
        more.remove()
        for (const hit of hits.slice(shown, shown + 30)) {
          const row = button('', () => {
            found.top = panel.scrollTop
            go({ e, b:hit.b, c:hit.c, v:hit.v, alt:current.alt })
          }, 'result')
          const span = el('span')
          span.lang = languageOf(e)
          let from = 0
          for (const [start, end] of hit.marks) {
            span.append(hit.text.slice(from, start), el('mark','',hit.text.slice(start, end)))
            from = end
          }
          span.append(hit.text.slice(from))
          row.append(el('strong','',label(hit)), span)
          results.append(row)
        }
        shown += 30
        if (shown < hits.length) results.append(more)
      }
      displayMore()
    } catch { if (!inactive()) errorPanel(results, () => form.requestSubmit()) }
  }
}

function bind() {
  bindWords(passage)
  $('#hebrew').onclick = toggleWords
  $('.brand').onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    go(home(current.e))
  }
  $('#search').onclick = searchPanel
  $('#choose').onclick = bookPanel
  $('#edition').onclick = () => editionPanel()
  $('#save').onclick = () => toggleBookmark(chapterRef())
  $('#share').onclick = () => versePanel({ ...current, v:0 })
  $('#bookmarks').onclick = () => libraryPanel(true)
  $('#history').onclick = () => libraryPanel(false)
  $('#type').onclick = settingsPanel
  $('#theme').onclick = () => changeSetting('theme', root.dataset.theme === 'dark' ? settings.day || 'light' : 'dark')
  $('#language').onclick = languagePanel
  $('#compare').onclick = () => {
    // Beside the Greek, show the reader's own language.
    const alt = current.alt ? undefined : current.e === 'GRK' ? t(english(), 'BG') : available().find(key => key !== current.e)
    go({ ...current, alt }, true)
  }
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || dialog.open || event.shiftKey) return
    if (event.key === '/') {
      event.preventDefault()
      searchPanel()
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      go(adjacent(current, event.key === 'ArrowLeft' ? -1 : 1))
    }
  })
  $('.skip').onclick = event => { event.preventDefault(); passage.focus(); passage.scrollIntoView() }
  history.scrollRestoration = 'manual'
  window.addEventListener('hashchange', route)
  $('.masthead').addEventListener('focusin', () => document.body.classList.remove('compact'))
  window.addEventListener('scroll', () => {
    tuck()
    clearTimeout(placeTimer)
    placeTimer = setTimeout(savePlace, 200)
  }, { passive:true })
  window.addEventListener('pagehide', savePlace)
  night.addEventListener('change', applySettings)
}

localize()
background.use(root.dataset.bg || 'still')
try {
  await init()
  bind()
  route()
} catch (error) {
  console.error(error)
  errorPanel(passage, () => location.reload())
}
