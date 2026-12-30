import { init, editions, getBook, hash, parse, label, name, count, isNew,
         adjacent, findBooks, reference, search, normalize, translated } from './library.js'
import { annotate, bindWords, closeWord, original } from './hebrew.js'
import { createStream, fetchChapter } from './stream.js'
import { createBackground } from './background.js'

const $ = selector => document.querySelector(selector)
const dialog = $('dialog')
const panel = $('#panel')
const passage = $('#passage')
const root = document.documentElement
const start = { e: 'BSB', b: 0, c: 1 }
let current = start
let generation = 0, searchId = 0, toastTimer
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
function notify(text) {
  clearTimeout(toastTimer)
  $('#toast').textContent = text
  toastTimer = setTimeout(() => { $('#toast').textContent = '' }, 3400)
}
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem('bible.' + key)) ?? fallback }
  catch { return fallback }
}
function store(key, value) {
  try { localStorage.setItem('bible.' + key, JSON.stringify(value)) }
  catch { notify(t('Browser storage is unavailable.', 'Браузърът не позволява запис.')) }
}
const settings = { size: 22, theme: 'light', font: 'serif', language: 'en', background: 'surprise', ...load('settings', {}) }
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
  if (!dialog.open) dialog.showModal()
  panel.scrollTop = 0
}
$('#close').onclick = () => dialog.close()
dialog.addEventListener('click', event => {
  if (event.target === dialog) {
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close()
  }
})

function applySettings() {
  root.dataset.theme = settings.theme
  root.dataset.font = settings.font
  root.dataset.hints = settings.hints ?? matchMedia('(hover: none)').matches
  root.style.setProperty('--reading-size', settings.size + 'px')
  const dark = settings.theme === 'dark'
  describe($('#theme'), dark ? t('Light mode','Светъл режим') : t('Dark mode','Тъмен режим'))
    .replaceChildren(icon(dark ? 'sun' : 'moon'))
}
function wordTitle() {
  return original(current) === 'greek' ? t('Greek meanings', 'Значения на гръцки') : t('Hebrew meanings', 'Значения на иврит')
}
function wordPanel() {
  const greek = original(current) === 'greek'
  openPanel(wordTitle())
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
  settings[key] = value
  store('settings', settings)
  applySettings()
  if (key === 'background') background.use(value)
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
  function options(key, title, labels) {
    const group = el('div', 'options')
    for (const [k, label] of Object.entries(labels)) {
      const option = button(label, () => {
        changeSetting(key, k)
        for (const item of group.children) item.setAttribute('aria-pressed', item === option)
      }, 'control ' + k)
      option.setAttribute('aria-pressed', k === settings[key])
      group.append(option)
    }
    panel.append(el('h3', '', title), group)
  }
  options('font', t('Typeface','Шрифт'), { serif: t('Serif','Серифен'), sans: t('Sans serif','Безсерифен') })
  options('theme', t('Theme','Тема'), { light: t('Light','Светла'), paper: t('Sepia','Сепия'), dark: t('Dark','Тъмна') })
  options('background', t('Background','Фон'), {
    surprise: t('Surprise me','Изненадай ме'), lamp: t('Valley','Долина'), roots: t('Original words','Думи от оригинала'),
    terrain: t('Mountains','Планини'), still: t('Still picture','Неподвижна картина')
  })
  panel.append(el('p','note',t('Surprise me shows a different background on each visit.','„Изненадай ме“ показва различен фон при всяко посещение.')))
}

function localize() {
  // The interface follows the translation. Greek keeps the reader's own language.
  const language = languageOf(current.e)
  if (language !== 'grc' && language !== settings.language) {
    settings.language = language
    store('settings', settings)
  }
  root.lang = settings.language
  $('.brand').lastChild.textContent = t('Holy Bible', 'Библия')
  $('.brand').setAttribute('aria-label', t('Holy Bible home','Библия · начало'))
  $('.skip').textContent = t('Skip to scripture', 'Към текста')
  $('nav').setAttribute('aria-label', t('Library', 'Библиотека'))
  for (const [id, text] of [
    ['read', t('Read', 'Четене')], ['bookmarks', t('Bookmarks', 'Отметки')], ['history', t('History', 'История')],
    ['search', t('Search the Bible', 'Търсене в Библията')], ['compare', t('Compare', 'Сравни')]
  ]) {
    $('#' + id + ' span').textContent = text
    $('#' + id).setAttribute('aria-label', text)
  }
  $('#language span').textContent = { bg: 'BG', grc: 'GR' }[language] || 'EN'
  describe($('#language'), t('Language', 'Език'))
  describe($('#type'), t('Reading settings', 'Настройки за четене'))
  describe($('#back'), t('Back to books', 'Назад към книгите'))
  describe($('#close'), t('Close', 'Затвори'))
  describe($('#share'), t('Share chapter', 'Сподели глава'))
  applySettings()
}

function updateTools() {
  const { e, b, alt } = current
  document.body.classList.toggle('parallel', !!alt)
  $('#testament').textContent = isNew(b) ? t('New Testament','Нов завет') : t('Old Testament','Стар завет')
  const title = label({ ...current, v: 0 })
  $('#title').textContent = title
  $('#title').className = title.length > 18 ? 'long' : title.length > 11 ? 'medium' : ''
  document.title = label(current) + ' · ' + e + ' — ' + t('Holy Bible', 'Библия')
  describe($('#choose'),t('Books & Chapters','Книги и глави') + ' · ' + title)
  updateChooserLabel()
  $('#edition span').textContent = e
  describe($('#edition'), editions[e].name)
  const comparisons = available().filter(key => key !== e)
  $('#compare').disabled = !comparisons.length && !alt
  describe($('#compare'), $('#compare').disabled ? t('Only available in this edition','Само в този превод') :
    alt ? t('Close comparison','Край на сравнението') : t('Compare translations','Сравни преводи'))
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
  $('#hebrew span').textContent = greek ? t('Greek', 'Гръцки') : t('Hebrew', 'Иврит')
  describe($('#hebrew'), wordTitle())
  updateBookmarks()
  background.update(current)
}
function updateChooserLabel() {
  const stuck = $('.hero').getBoundingClientRect().bottom <= Math.max(0, $('.masthead').getBoundingClientRect().bottom)
  const normal = window.innerWidth <= 460 ? t('Books','Книги') : t('Books & Chapters','Книги и глави')
  const text = stuck ? label({ ...current, v: 0 }) : normal
  if ($('#choose span').textContent !== text) $('#choose span').textContent = text
}

function render({ section, first, ref:chapterRef, primary, secondary, pairs, other }) {
  const fragment = document.createDocumentFragment()
  const { e, alt, b, c } = chapterRef
  const reference = label({e,b,c})
  section.setAttribute('aria-label', reference)
  if (!first) {
    const title = el('h2','chapter-break')
    title.append(el('span','',reference))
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
          if (event.target.closest('button,.word') || !window.getSelection().isCollapsed) return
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
  if (chapterRef.v) section.querySelector('[data-v="' + chapterRef.v + '"]')?.classList.add('target')
  if (original(chapterRef)) {
    annotate(section, chapterRef).then(() => {
      if (!section.isConnected || !section.children.length || section.dataset.studyError) return
      if (!section.querySelector('.word')) section.dataset.noLinks = 'true'
      if (section === stream.currentSection()) $('#hebrew').hidden = !!section.dataset.noLinks
    })
  }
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

const background = createBackground({ hero:$('.hero'), passage, t, travel:go })

function errorPanel(target, retry) {
  target.replaceChildren(el('p', 'note', t('Could not load the text. Check your connection.', 'Текстът не се зареди. Проверете връзката си.')),
    button(t('Try again','Опитайте отново'), retry, 'control'))
}
async function show(ref, keepPlace = false) {
  const id = ++generation
  const { e } = ref
  const top = $('.tools-wrap').getBoundingClientRect().bottom
  const anchorRef = current
  const anchor = keepPlace && window.scrollY > 0 &&
    [...(stream.currentSection()?.querySelectorAll('.verse-row[data-v]') || [])].find(row => row.getBoundingClientRect().bottom > top)
  const offset = anchor && anchor.getBoundingClientRect().top - top
  closeWord()
  stream.stop()
  dialog.close()
  passage.setAttribute('aria-busy','true')
  try {
    const page = await fetchChapter(ref)
    if (generation !== id) return
    const missing = ref.v && !page.primary.verses[ref.v - 1]
    if (missing) {
      ref = page.ref = { ...ref, v: 0 }
      history.replaceState(null, '', hash(ref))
    }
    current = ref
    if (e !== 'BG' && e !== 'GRK') lastEnglish = e
    localize()
    stream.start(page)
    updateTools()
    remember(ref)
    if (missing) notify(t('Verse unavailable in this chapter.', 'Няма такъв стих в тази глава.'))
    const target = ref.v && $('#verse-' + ref.v)
    const position = anchor && translated({ ...anchorRef, v: +anchor.dataset.v }, e)
    const restored = position && position.c === ref.c && $('#verse-' + position.v)
    if (restored) {
      const y = restored.getBoundingClientRect().top
      window.scrollBy(0, y - $('.tools-wrap').getBoundingClientRect().bottom - offset)
    } else if (target) {
      target.scrollIntoView({ block: 'center' })
    } else {
      window.scrollTo(0, 0)
    }
    updateChooserLabel()
  } catch (error) {
    if (id !== generation) return
    console.error(error)
    current = ref
    localize()
    updateTools()
    errorPanel(passage, () => show(ref))
    window.scrollTo(0, 0)
  } finally {
    if (id === generation) passage.removeAttribute('aria-busy')
  }
}
function go(ref, keepPlace = false) {
  if (!ref) return
  if (ref.alt && count(ref.alt, ref.b) < ref.c) {
    ref = { ...ref, alt: undefined }
    notify(t('Comparison unavailable for this chapter.', 'Няма паралелен текст за тази глава.'))
  }
  if (hash(ref) !== location.hash) history.pushState(null, '', hash(ref))
  show(ref, keepPlace)
}
const home = e => ({ e, b: editions[e].books[0].b, c: 1 })
function route() {
  const ref = parse(location.hash)
  if (!ref && location.hash) notify(t('Unknown passage. Showing Genesis 1.', 'Невалиден адрес.'))
  const saved = parse(recent[0])
  const first = home(saved?.e === 'BG' ? 'BG' : start.e)
  if (!ref) history.replaceState(null, '', hash(first))
  show(ref || first)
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
      grid.prepend(el('p','note','The World English Bible includes these additional texts, many of which are read in Orthodox churches.'))
    }
    if (!grid.children.length) grid.append(el('p','note', t('No books found.', 'Няма намерени книги.')))
    panel.scrollTop = 0
  }
  const labels = e === 'GRK' ? [] : [t('Old Testament','Стар завет'), t('New Testament','Нов завет')]
  if (e !== 'BG' && e !== 'GRK') labels.push('Deuterocanon')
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
  go({ ...translated(current, e), alt: alt === e ? current.e : alt }, true)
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
  for (const [key, code, title, detail] of [
    [english(), 'EN', 'English', editions[english()].name],
    ['BG', 'BG', 'Български', t('Bulgarian Orthodox Bible', 'Българска православна Библия')],
    ['GRK', 'GR', 'Ἑλληνική', t('Ancient Greek · New Testament', 'Старогръцки · Нов завет')]
  ]) {
    panel.append(translationRow(code, title, available().includes(key) ? detail : detail + ' · ' + opensAt(key),
      languageOf(key) === languageOf(current.e), () => languageOf(key) === languageOf(current.e) ? dialog.close() : switchTo(key)))
  }
}
function editionPanel(secondary = false) {
  openPanel(secondary ? t('Compare with', 'Сравни с') : t('Bible translation','Превод на Библията'))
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
  if (index >= 0) bookmarks.splice(index, 1)
  else bookmarks.unshift({ hash:hash(ref), text })
  notify(index >= 0 ? t('Bookmark removed','Отметката е премахната') : t('Bookmark saved','Отметката е запазена'))
  store('bookmarks', bookmarks)
  updateBookmarks()
}
function libraryPanel(isSaved) {
  openPanel(isSaved ? t('Bookmarks', 'Отметки') : t('Reading history','История на четенето'))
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
        row.remove()
        if (!bookmarks.length) libraryPanel(true)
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
    panel.append(button(action, () => { toggleBookmark(ref, text); dialog.close() }, 'action','bookmark'))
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
    results.replaceChildren()
    if (!input.value.trim()) examples()
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const query = input.value.trim().normalize('NFC')
    if (!query) return examples()
    const id = ++searchId
    const inactive = () => searchId !== id || !dialog.open || !form.isConnected
    const status = el('p','note')
    status.setAttribute('role','status')
    results.replaceChildren(status)
    const ref = reference(query, e)
    try {
      if (ref) {
        if (ref.invalid || (ref.v && !(await getBook(e,ref.b))[ref.c-1].verses[ref.v-1])) {
          status.textContent = t('No such passage in this translation.', 'Няма такъв откъс в този превод.')
        } else if (!inactive()) go({ e, b:ref.b, c:ref.c, v:ref.v, alt:current.alt })
        return
      }
      const progress = n => { if (!inactive()) status.textContent = t('Searching… ', 'Търсене… ') + n + ' / ' + editions[e].books.length }
      progress(0)
      const hits = await search(query, e, progress, inactive)
      if (inactive()) return
      status.textContent = hits.length ? hits.length + t(' results',' резултата') : t('No matching verses.','Няма съвпадения.')
      let shown = 0
      const more = button(t('Show more','Още резултати'), displayMore,'control')
      function displayMore() {
        more.remove()
        for (const hit of hits.slice(shown, shown + 30)) {
          const row = button('', () => go({ e, b:hit.b, c:hit.c, v:hit.v, alt:current.alt }), 'result')
          const pos = normalize(hit.text).indexOf(normalize(query))
          const span = el('span')
          span.lang = languageOf(e)
          span.append(hit.text.slice(0, pos), el('mark','',hit.text.slice(pos, pos + query.length)), hit.text.slice(pos + query.length))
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
  $('#hebrew').onclick = wordPanel
  $('#read').onclick = bookPanel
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
  $('#theme').onclick = () => changeSetting('theme', settings.theme === 'dark' ? 'light' : 'dark')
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
  window.addEventListener('resize', updateChooserLabel)
  window.addEventListener('scroll', updateChooserLabel, { passive:true })
}

applySettings()
background.use(root.dataset.bg || 'still')
try {
  await init()
  bind()
  route()
} catch (error) {
  console.error(error)
  errorPanel(passage, () => location.reload())
}
