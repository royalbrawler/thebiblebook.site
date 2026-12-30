// All paths are relative so the same files work at / and /repository/.
export let books, editions
let psalms
export async function init() {
  const response = await fetch('data/catalog.json', { cache: 'no-cache' })
  if (!response.ok) throw new Error('Bible catalog unavailable')
  const catalog = await response.json()
  psalms = catalog.psalms
  editions = catalog.editions
  books = catalog.books.map((book, b) => ({
    ...book, b, bg: catalog.bg[book.code], slug: book.name.toLowerCase().replaceAll(' ', '-').replace(/[()]/g, '')
  }))
  for (const edition of Object.values(editions)) {
    edition.books = Object.keys(edition.counts).map(code => books.find(book => book.code === code))
  }
}

export const count = (e, b) => editions[e].counts[books[b].code] || 0
// The Greek edition uses the names in the interface's language.
export const name = (e, b) => e === 'BG' || (e === 'GRK' && document.documentElement.lang === 'bg') ? books[b].bg : books[b].name
export const isNew = b => b >= 39 && b < 66

// Each run records the Synodal chapter and verse, English chapter and verse,
// and length. A zero verse reserves space for a separately numbered line.
export function psalmPairs({ e, b, c }, other) {
  if (books[b].code !== 'PSA' || !other || (e === 'BG') === (other === 'BG')) return
  const rows = []
  for (const [bg, bv, en, ev, length] of psalms) {
    const [chapter, first, alt, second] = e === 'BG' ? [bg, bv, en, ev] : [en, ev, bg, bv]
    if (chapter !== c) continue
    for (let i = 0; i < length; i++) rows.push([first && first + i, alt, second && second + i])
  }
  return rows
}

export function translated(ref, e) {
  const rows = psalmPairs(ref, e)
  if (!rows) return { ...ref, e }
  const match = rows.findIndex(([v]) => v === ref.v && v)
  const [, c, v] = rows[Math.max(0, match)]
  // The second half of a merged Psalm starts partway through its counterpart.
  const target = match < 0 ? (v > 1 ? v : 0) : v || rows[match - 1]?.[2] || 0
  // Verse numbers can merge or split within a Psalm. Map the actual endpoint.
  const end = ref.to && rows.findIndex(([v]) => v === ref.to)
  let to
  if (target && end > match) {
    for (let i = match + 1; i <= end && rows[i][1] === c; i++) {
      if (rows[i][2] > target) to = rows[i][2]
    }
  }
  return { ...ref, e, c, v: target, to }
}

const cache = new Map()
export function getBook(e, b) {
  const file = 'data/' + e + '/' + books[b].code + '.json'
  if (!cache.has(file)) {
    cache.set(file, fetch(file).then(response => {
      if (!response.ok) throw new Error('Book unavailable')
      return response.json()
    }).catch(error => {
      cache.delete(file)
      throw error
    }))
  }
  return cache.get(file)
}

// A passage can end at a later verse of the same chapter: John 3:16-18.
const verses = (v, to) => v + (to > v ? '-' + to : '')
// Check the catalog-wide limit before downloading the chapter. The reader
// also checks the actual verse numbers once the chapter is available.
const validVerses = (first, last) => (!first || (+first >= 1 && +first <= 176)) &&
  (!last || (+last >= +first && +last <= 176))
export function label({ e, b, c, v, to }) {
  return name(e, b) + ' ' + c + (v ? ':' + verses(v, to) : '')
}

export function hash({ e, b, c, v, to, alt }) {
  return '#' + e + (alt ? '+' + alt : '') + '/' + books[b].slug + '/' + c + (v ? '/' + verses(v, to) : '')
}

export function parse(hash) {
  const match = /^#([A-Z]+)(?:\+([A-Z]+))?\/([\w-]+)\/(\d+)(?:\/(\d+)(?:-(\d+))?)?$/i.exec(hash)
  if (!match) return null
  const [, primary, secondary, slug, chapter, verse, last] = match
  const e = primary.toUpperCase()
  const alt = secondary?.toUpperCase()
  const book = books.find(book => book.slug === slug.toLowerCase())
  if (!book || !editions[e] || +chapter < 1 || +chapter > count(e, book.b) ||
      (alt && (!editions[alt] || e === alt)) ||
      !validVerses(verse, last)) return null
  return { e, b: book.b, c: +chapter, v: Number(verse) || 0, to: Number(last) || undefined, alt }
}

export function adjacent({ e, b, c, alt }, step) {
  c += step
  if (c < 1 || c > count(e, b)) {
    const order = editions[e].books
    const next = order[order.indexOf(books[b]) + step]
    if (!next) return null
    b = next.b
    c = step > 0 ? 1 : count(e, b)
  }
  return { e, b, c, alt }
}

const aliases = {
  ps: 'PSA', psalm: 'PSA', songofsongs: 'SOL', song: 'SOL', canticles: 'SOL',
  mt: 'MAT', mk: 'MAR', lk: 'LUK', jn: 'JOH', jhn: 'JOH', '1jn': '1JO',
  '2jn': '2JO', '3jn': '3JO', jas: 'JAM', php: 'PHI', revelations: 'REV',
  псалми: 'PSA', псалом: 'PSA', псалм: 'PSA', пс: 'PSA', йоан: 'JOH', йн: 'JOH', ин: 'JOH',
  йов: 'JOB', йона: 'JON', '1йоан': '1JO', '2йоан': '2JO', '3йоан': '3JO',
  йеремия: 'JER', юда: 'JUD', яков: 'JAM', юдит: 'JDT', йоил: 'JOE'
}
const clean = str => str.toLowerCase().replace(/[. \-]/g, '')
export function findBooks(text, e) {
  const term = clean(text)
  const list = editions[e].books
  const exact = list.find(book => clean(book.name) === term || (book.bg && clean(book.bg) === term) ||
    clean(book.code) === term || aliases[term] === book.code)
  return exact ? [exact] : list.filter(book => clean(book.name).startsWith(term) ||
    clean(book.bg || '').startsWith(term))
}

export function reference(text, e) {
  // "John 3", "Jn 3:16", "John 3.16", "John 3 16" or "John 3:16-18"
  const match = /^([1-4]?\s*[\p{L}. -]+?)\s*(?:(\d+)(?:\s*[:.,\s]\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?)?$/iu.exec(text)
  if (!match) return null
  const c = match[2] ? +match[2] : 1
  let matches = findBooks(match[1], e)
  if (matches.length > 1) matches = matches.filter(({ b }) => count(e, b) >= c)  // "Phil 4" is not Philemon.
  if (matches.length !== 1) return null
  const { b } = matches[0]
  if (!match[2] && clean(match[1]) !== clean(name(e,b))) return null
  const v = match[3] ? +match[3] : 0
  return { b, c, v, to: +match[4] || undefined, invalid: c < 1 || c > count(e, b) || !validVerses(match[3], match[4]) }
}

// Greek matches without accents. Every replacement keeps the length, so that a
// position in the result is the same position in the text.
export function normalize(text) {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
    .replace(/[\u0370-\u03ff\u1f00-\u1fff]/g, letter => letter.normalize('NFD')[0]).replaceAll('ς', 'σ')
}

// Words separated by spaces, with every position one further than in the text.
const letter = /[\p{L}\p{N}]/u
const plain = text => ' ' + normalize(text).replace(/[^\p{L}\p{N}]/gu, (sign, i, all) =>
  sign === "'" && letter.test(all[i - 1] || '') && letter.test(all[i + 1] || '') ? sign : ' ')

// Finds verses with every term, in any order. A term matches the start of a word.
export function matcher(query) {
  const terms = plain(query).split(' ').filter(Boolean)
  if (!terms.length) return () => null
  const phrase = new RegExp(' ' + terms.join(' +'), 'g')
  const any = new RegExp(' (?:' + [...terms].sort((a, b) => b.length - a.length).join('|') + ')', 'g')
  return text => {
    const line = plain(text)
    const together = [...line.matchAll(phrase)]
    if (!together.length && !terms.every(term => line.includes(' ' + term))) return null
    return {
      exact: together.length > 0,
      marks: (together.length ? together : [...line.matchAll(any)]).map(m => [m.index, m.index + m[0].length - 1])
    }
  }
}

// Bound concurrent downloads. A direct reference never needs this full-text scan.
export async function search(text, e, progress, cancelled) {
  const match = matcher(text)
  let next = 0, complete = 0
  const list = editions[e].books
  const results = []
  async function scan() {
    while (next < list.length && !cancelled()) {
      const index = next++
      const { b } = list[index]
      const chapters = await getBook(e, b)
      results[index] = []
      chapters.forEach(({ verses }, i) => verses.forEach((verse, j) => {
        const found = verse && match(verse)
        if (found) results[index].push({ b, e, c: i + 1, v: j + 1, text: verse, ...found })
      }))
      progress(++complete)
    }
  }
  await Promise.all(Array.from({ length: 6 }, scan))
  return results.flat().sort((a, b) => b.exact - a.exact)  // The phrase itself comes first.
}
