"""Browser smoke test, including GitHub project Pages paths. Requires Playwright."""
import json
import re
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "docs"


class ProjectSite(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    def do_GET(self):
        if not self.path.startswith("/web_bible/"):
            self.send_error(404)
            return
        self.path = self.path.removeprefix("/web_bible")
        super().do_GET()

    def log_message(self, *args):
        pass


def verify_files():
    assert (SITE / "CNAME").read_text("ascii").splitlines() == ["thebiblebook.site"]
    catalog = json.loads((SITE / "data/catalog.json").read_bytes())
    counts = {"BG": (77,1361,37084), "WEB": (80,1402,38029),
              "ASV": (66,1189,31086), "BSB": (66,1189,31086), "GRK": (27,260,7941)}
    for key, expected in counts.items():
        edition = catalog["editions"][key]
        verses = chapters = 0
        for code, count in edition["counts"].items():
            book = json.loads((SITE / "data" / key / (code + ".json")).read_bytes())
            assert len(book) == count
            if code == "PSA":
                # Each side must retain every original verse in order, even in split Psalms.
                j = 0 if key == "BG" else 2
                mapped = [(row[j], row[j+1]+i) for row in catalog["psalms"]
                          if row[j] <= count and row[j+1] for i in range(row[4])]
                assert mapped == [(c, v) for c, ch in enumerate(book, 1)
                                  for v in range(1, len(ch["verses"])+1)], key
            for chapter in book:
                chapters += 1
                assert 1 <= len(chapter["verses"]) <= 176
                assert any(chapter["verses"])
                verses += sum(bool(text) for text in chapter["verses"])
        assert (len(edition["counts"]), chapters, verses) == expected
    print("Validated every book and chapter in the published files.")
    lexicons = {k: json.loads((SITE / k / 'terms.json').read_bytes()) for k in ("hebrew", "greek")}
    assert lexicons["greek"]["1812"][2] == "six hundred"
    assert lexicons["greek"]["3755"][2] == "until"
    words = re.compile(r"[^\W_]+(?:['’][^\W_]+)*")
    for i, book in enumerate(catalog["books"][:66]):
        language = "hebrew" if i < 39 else "greek"
        lexicon = lexicons[language]
        for edition in counts:
            if edition == "GRK" and i < 39:
                continue
            path = Path(edition) / (book["code"] + ".json")
            indexes = json.loads((SITE / language / path).read_bytes())
            text = json.loads((SITE / 'data' / path).read_bytes())
            for chapter, refs in zip(text, indexes, strict=True):
                for verse, keys in zip(chapter["verses"], refs, strict=True):
                    assert len(keys) <= len(words.findall(verse or "")), (path, verse)
                    if edition == "GRK":
                        assert len(keys) == len(words.findall(verse or "")) and all(keys), (path, verse)
                if language == "greek":
                    assert any(any(keys) for keys in refs), (path, "chapter without links")
                for keys in refs:
                    for key in keys:
                        if key:
                            entry = lexicon[str(key)]
                            assert all(entry) and len(entry) >= (4 if edition == "BG" else 3)
    print("Validated the Hebrew and Greek indexes for all editions.")


def choose_text(page, key):
    page.click("#language")
    page.locator(".translation").filter(has=page.locator("strong", has_text=re.compile(f"^{key}$"))).click()


def choose_menus(page, language):
    page.click("#language")
    page.click(f"dialog .control.{language}")
    expect(page.locator("html")).to_have_attribute("lang", language)
    expect(page.locator(f"dialog .control.{language}")).to_have_attribute("aria-pressed", "true")
    page.click("#close")


def fixed_background(page, name="still", **settings):
    """Keep one background, so that a random one cannot change the result."""
    page.add_init_script("localStorage.getItem('bible.settings') || localStorage.setItem('bible.settings', "
                         f"JSON.stringify({json.dumps({'background': name, **settings})}))")
    return page


def run_backgrounds(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: message.type == "error" and errors.append(message.text))
    current = lambda: page.evaluate("document.documentElement.dataset.bg")
    added = page.locator("canvas, .page-light, .ridge-label, .giant, .opening, .root-card, .tally")
    page.goto(url + "#BSB/john/1", wait_until="networkidle")
    seen = []
    for _ in range(5):
        page.reload()
        expect(page.locator("#verse-1")).to_be_visible()
        page.wait_for_timeout(300)
        seen.append(current())
        picture = page.evaluate("performance.getEntriesByType('resource').some(file => file.name.endsWith('valley.webp'))")
        assert picture == (seen[-1] == "lamp"), seen  # 434 KB that the others never show.
    assert set(seen) <= {"lamp", "roots", "terrain"} and all(a != b for a, b in zip(seen, seen[1:])), seen

    page.click("#type")
    # Each background replaces everything the previous one added.
    pieces = {"lamp": 2, "roots": 5, "terrain": 3, "still": 0}  # Two of them add the dots.
    for name in ("still", "terrain", "roots", "lamp", "still", "roots"):
        page.click(f"dialog .control.{name}")
        expect(page.locator(f"dialog .control.{name}")).to_have_attribute("aria-pressed", "true")
        expect(added).to_have_count(pieces[name])
        if name == "lamp":
            expect(page.locator(".hero canvas")).to_have_count(1)
            expect(page.locator(".page-light")).to_have_count(0)
        assert current() == name
    for name in ("lamp", "terrain", "roots", "terrain"):  # Faster than they load.
        page.locator(f"dialog .control.{name}").evaluate("button => button.click()")
    page.wait_for_timeout(600)
    expect(added).to_have_count(pieces["terrain"])
    page.reload()
    expect(added).to_have_count(pieces["terrain"])
    assert current() == "terrain"
    # The verse named beside the mouse is the one that opens, and no other verse is shaded.
    for x, y in ((420, 270), (640, 300), (900, 280)):
        page.goto(url + "#BSB/john/3")
        page.wait_for_timeout(1300)
        page.mouse.move(x, y - 6)
        page.mouse.move(x, y, steps=4)
        page.wait_for_timeout(500)
        verse = page.locator(".ridge-label").get_attribute("data-v")
        page.mouse.click(x, y)
        expect(page).to_have_url(url + f"#BSB/john/3/{verse}")
        page.wait_for_timeout(300)
        assert page.evaluate("""[...document.querySelectorAll('.verse')].filter(verse =>
            getComputedStyle(verse).backgroundColor !== 'rgba(0, 0, 0, 0)').map(verse => verse.parentElement.dataset.v)""") == [verse]
    # A ripple stays beside the text: a dot between words looks like punctuation.
    page.mouse.click(720, 700)
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    beside, under = page.locator(".dots").evaluate("""dots => {
        const text = document.querySelector('#passage').getBoundingClientRect(), pen = dots.getContext('2d')
        return [[0, text.left - 20], [text.left, text.width]].map(([x, wide]) =>
            pen.getImageData(x, 0, wide, dots.height).data.some((value, i) => i % 4 === 3 && value)) }""")
    assert beside and not under
    # A verse that a link points at keeps its colour under the mouse.
    target = page.locator(".target .verse")
    colour = target.evaluate("verse => getComputedStyle(verse).backgroundColor")
    target.hover()
    page.wait_for_timeout(300)
    assert target.evaluate("verse => getComputedStyle(verse).backgroundColor") == colour
    page.goto(url + "#BSB/john/1")
    page.wait_for_timeout(600)  # The header slides back.
    page.click("#compare")
    expect(page).to_have_url(url + "#BSB+WEB/john/1")
    page.wait_for_timeout(1500)
    # A tap arrives without any hovering before it.
    page.locator(".hero").dispatch_event("click", {"clientX": 300, "clientY": 290})
    expect(page).to_have_url(re.compile(r"#BSB\+WEB/john/1/\d+$"))

    page.goto(url + "#GRK+BSB/john/1")
    page.click("#type")
    page.click("dialog .control.roots")
    page.click("dialog .control.on")
    page.click("#close")
    expect(page.locator(".opening b")).to_have_text("en")
    for edition, key in [("GRK", 3588), ("BSB", 3056)]:
        selector = f'.verse[data-edition="{edition}"] [data-strong="{key}"]'
        page.locator("#verse-1 " + selector).first.click()
        count = page.locator(".chapter:first-child " + selector).count()
        expect(page.locator("#definition .tally")).to_have_text(f"{count} linked words in this chapter · {edition}")
        page.keyboard.press("Escape")

    # The words behind the toolbar and the timeline do not answer the mouse.
    page.goto(url + "#BSB/john/3")
    page.set_viewport_size({"width": 1400, "height": 800})
    page.wait_for_timeout(1200)
    line = page.locator("#timeline").bounding_box()
    for x in range(75, 330, 24):
        page.mouse.move(x, line["y"] + 14)
        expect(page.locator(".root-card")).to_be_hidden()
        page.mouse.click(x, line["y"] + 14)
        page.wait_for_timeout(100)
        page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    assert page.evaluate("scrollY") == 0

    # A device that cannot keep up gets still dots, which follow the theme and the size of the window.
    slow = page.context.browser.new_page()
    slow.add_init_script("{ let at = 0; const real = requestAnimationFrame.bind(window); window.requestAnimationFrame = draw => real(() => draw(at += 50)) }")
    slow.goto(url + "#BSB/john/3")
    slow.click("#type")
    slow.click("dialog .control.lamp")
    slow.click("#close")
    look = lambda: slow.locator(".dots").evaluate("""dots => {
        const data = dots.getContext('2d').getImageData(0, 0, dots.width, dots.height).data
        let most = 0
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] > data[most + 3]) most = i
        return [dots.width, data[most] > 128] }""")  # How wide, and whether the dots are light.
    slow.wait_for_timeout(3000)
    before = look()
    slow.click("#theme")
    slow.set_viewport_size({"width": 1000, "height": 700})
    slow.wait_for_timeout(1100)
    assert look() == [1000, not before[1]], (before, look())
    slow.close()

    # A blocked background leaves the ordinary picture and a working reader.
    assert not errors, errors
    page.route("**/backgrounds/roots.js", lambda route: route.abort())
    page.reload()
    page.wait_for_function("document.documentElement.dataset.bg === 'still'")
    expect(added).to_have_count(0)
    expect(page.locator("#verse-1")).to_be_visible()
    print("Backgrounds: random choice, live switching, saved choice and fallback passed.")


def run_psalms(page, url):
    page.set_default_timeout(6000)
    find = page.locator
    page.goto(url + "#BSB+BG/psalms/23/1", wait_until="networkidle")
    expect(find(".parallel-ref").first).to_have_text("Psalms 23 · Псалтир 22")
    expect(find('#verse-1 [data-edition=BG] [data-strong="7462"]')).to_have_count(1)
    page.click("#verse-1 [lang=bg] .number")
    expect(find("#dialog-title")).to_have_text("Псалтир 22:1 · BG")
    page.click("#close")
    choose_text(page, "BG")
    expect(page).to_have_url(url + "#BG+BSB/psalms/22/1")
    for source, verse, dest in [("BG+BSB/psalms/9", 22, "#BSB/psalms/10/1"),
                                ("BG+WEB/psalms/50", 3, "#WEB/psalms/51/1"),
                                ("ASV+BG/psalms/116", 10, "#BG/psalms/115/1"),
                                ("BG+WEB/psalms/147", 1, "#WEB/psalms/147/12")]:
        page.goto(url + "#" + source)
        expect(find(f"#verse-{verse} .verse").last).to_have_attribute("data-ref", dest)
    page.goto(url + "#BG/psalms/113/9")
    expect(find(".target")).to_have_id("verse-9")
    choose_text(page, "ASV")
    expect(page).to_have_url(url + "#ASV/psalms/115/1")
    page.goto(url + "#BG/psalms/115")
    expect(find("#title")).to_have_text("Псалтир 115")
    choose_text(page, "ASV")
    expect(page).to_have_url(url + "#ASV/psalms/116/10")
    page.goto(url + "#ASV/psalms/90/5-7")
    expect(find(".target")).to_have_count(3)
    choose_text(page, "BG")
    expect(page).to_have_url(url + "#BG/psalms/89/6-7")
    expect(find(".target")).to_have_count(2)
    page.goto(url + "#BSB/psalms/116/9-11")
    expect(find("#title")).to_have_text("Psalms 116")
    choose_text(page, "BG")
    expect(page).to_have_url(url + "#BG/psalms/114/9")
    expect(find("#toast")).to_contain_text("chapter")
    print("Psalm comparisons, verse links, numbering and language switching passed.")


def run_recovery(page, url):
    page.emulate_media(reduced_motion="reduce")
    page.add_init_script("""localStorage.setItem('bible.history', '{}')
                            localStorage.setItem('bible.bookmarks', '[null]')""")
    page.goto(url, wait_until="networkidle")
    expect(page.locator("html")).to_have_attribute("data-bg", "still")
    expect(page.locator("#verse-1")).to_be_visible()
    page.click("#save")
    page.click("#bookmarks")
    expect(page.locator(".entry")).to_contain_text("Genesis 1")
    print("Reduced motion and recovery from damaged local data passed.")


def top_verse(page):
    return page.evaluate("""() => {
      const top = document.querySelector('.tools-wrap').getBoundingClientRect().bottom
      const row = [...document.querySelectorAll('.verse-row')].find(row => row.getBoundingClientRect().bottom > top)
      return [document.querySelector('#title').textContent, row.id, Math.round(row.getBoundingClientRect().top - top)]
    }""")


def run_returning(page, url):
    """The reader comes back to the same verse, and slow or failed loads say so."""
    page.set_default_timeout(6000)
    find = page.locator
    same = lambda a, b: a[:2] == b[:2] and abs(a[2] - b[2]) <= 3
    def settle():
        expect(find("#passage .verse").first).to_be_visible()
        page.wait_for_timeout(450)  # The place is saved 200 ms after the last scroll.
        return top_verse(page)
    page.goto(url + "#WEB/luke/15")
    settle()
    find("#verse-18").evaluate("row => scrollBy(0, row.getBoundingClientRect().top - 190)")
    place = settle()
    assert place[0] == "Luke 15" and place[1] in ("verse-17", "verse-18"), place
    page.reload()
    assert same(settle(), place), (top_verse(page), place)
    page.goto("about:blank")
    page.goto(url)  # The plain address, on a later visit.
    assert same(settle(), place), (top_verse(page), place)
    expect(page).to_have_url(url + "#WEB/luke/15")
    page.evaluate("location.hash = '#WEB/romans/8'")
    expect(find("#title")).to_have_text("Romans 8")
    assert settle()[1] == "verse-1"
    page.go_back()
    expect(find("#title")).to_have_text("Luke 15")
    assert same(settle(), place), (top_verse(page), place)

    page.route("**/data/WEB/ACT.json", lambda route: (time.sleep(1), route.continue_()))
    page.evaluate("location.hash = '#WEB/acts/2'")
    expect(find("#title")).to_have_text("Acts 2", timeout=300)
    expect(find("#passage .loading")).to_have_text("Loading Acts 2…")
    expect(find("#verse-1")).to_be_visible()
    expect(find(".loading")).to_have_count(0)

    # A slow request's loading notice must not overwrite a newer passage.
    page.evaluate("""() => {
      const request = window.fetch
      window.fetch = async (...args) => {
        if (String(args[0]).endsWith('/MAT.json')) await new Promise(resolve => setTimeout(resolve, 750))
        return request(...args)
      }
      location.hash = '#WEB/matthew/1'
    }""")
    expect(find("#title")).to_have_text("Matthew 1")
    page.evaluate("location.hash = '#WEB/acts/2'")
    expect(find("#title")).to_have_text("Acts 2")
    page.wait_for_timeout(900)
    expect(find("#verse-1")).to_be_visible()
    expect(find(".loading")).to_have_count(0)

    page.route("**/library.js", lambda route: route.abort())
    page.reload()
    expect(find("#failed")).to_contain_text("could not load")
    expect(find("#failed")).to_contain_text("не се зареди")
    page.unroute("**/library.js")
    page.click("#failed button")
    expect(find("#failed")).to_be_hidden()
    expect(find("#title")).to_have_text("Acts 2")
    print("Reading place, loading message and failed start passed.")


def run_first_visit(page, url):
    """A new visitor whose browser is Bulgarian and whose device is dark."""
    page.set_default_timeout(6000)
    find = page.locator
    page.goto(url)
    expect(find("#title")).to_have_text("Битие 1")
    expect(page).to_have_url(url + "#BG/genesis/1")
    expect(find("#choose")).to_have_accessible_name("Книги и глави · Битие 1")
    expect(find("html")).to_have_attribute("data-theme", "dark")
    page.emulate_media(color_scheme="light")
    expect(find("html")).to_have_attribute("data-theme", "light")
    choose_text(page, "WEB")  # Another translation leaves the menus alone.
    expect(find("#title")).to_have_text("Genesis 1")
    expect(find("#choose")).to_have_accessible_name("Книги и глави · Genesis 1")
    page.click("#type")
    page.click("dialog .control.paper")
    page.click("#close")
    for theme in ("dark", "paper"):
        page.click("#theme")
        expect(find("html")).to_have_attribute("data-theme", theme)
    choose_menus(page, "en")
    expect(find("#title")).to_have_text("Genesis 1")
    expect(find("#choose")).to_have_accessible_name("Books & Chapters · Genesis 1")
    print("Bulgarian first visit, device theme, separate menu language and Sepia passed.")


def run(page, url):
    errors = []
    requests = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: requests.append(request.url))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.set_default_timeout(6000)
    page.goto(url, wait_until="networkidle")
    find = page.locator
    click = page.click
    title = find("#title")
    expect(title).to_have_text("Genesis 1")
    assert [r.split("data/")[1] for r in requests if "data/" in r] == ["catalog.json", "BSB/GEN.json"]
    assert not any("terms.json" in r for r in requests)
    assert page.evaluate("document.fonts.check('16px \"Source Serif\"')")
    print("First load in bytes before HTTP compression:", page.evaluate("""() =>
        [...performance.getEntriesByType('resource'), ...performance.getEntriesByType('navigation')]
        .reduce((n,r) => n + r.decodedBodySize, 0)"""))
    assert page.evaluate("""async () => {
      const {editions, adjacent, count, hash, parse} = await import('./library.js')
      let total = 0
      for (const [e, edition] of Object.entries(editions)) {
        let last = null
        for (const { b } of edition.books) for (let c=1; c<=count(e,b); c++) {
          const ref = {e,b,c}
          const prev = adjacent(ref,-1)
          if (hash(parse(hash(ref))) !== hash(ref)) return false
          if (last ? hash(prev)!==hash(last) || hash(adjacent(last,1))!==hash(ref) : prev) return false
          last = ref
          total++
        }
        if (adjacent(last,1)) return false
      }
      return total
    }""") == 5401
    expect(find("[data-step], .chapter-nav")).to_have_count(0)
    word = find('#verse-1 [data-strong="430"]')
    expect(find('#hebrew')).to_have_attribute('aria-pressed', 'true')
    word.hover()
    expect(find('#gloss')).to_contain_text('God')
    click('#hebrew')
    expect(find('#definition')).to_be_hidden()
    page.reload(wait_until='networkidle')
    expect(find('#hebrew')).to_have_attribute('aria-pressed', 'false')
    word.hover()
    page.wait_for_timeout(350)
    expect(find('#definition')).to_be_hidden()
    expect(find('#passage [role=button]')).to_have_count(0)
    word.click()
    expect(find('#dialog-title')).to_have_text('Genesis 1:1 · BSB')
    click('#close')
    click('#hebrew')
    expect(find('#hebrew')).to_have_attribute('aria-pressed', 'true')
    expect(find('#toast')).to_have_text('Select an underlined word to see its Hebrew meaning.')
    before_lookup = len(requests)
    page.mouse.move(0, 0)
    word.hover()
    expect(find('#definition')).to_be_visible()
    expect(find('#lemma')).to_have_text('אֱלֹהִים')
    expect(find('#latin')).to_have_text('elohim')
    expect(find('#gloss')).to_contain_text('God')
    page.keyboard.press('Escape')
    expect(find('#definition')).to_be_hidden()
    find('#verse-1 [data-strong="1254"]').hover()
    expect(find('#latin')).to_have_text('bara')
    expect(find('#gloss')).to_contain_text('create')
    assert sum('terms.json' in r for r in requests[before_lookup:]) == 1
    click('#type')
    click('dialog .link')
    expect(find('#panel')).to_contain_text('Tyndale House')
    find('.hint-option input').uncheck()
    expect(find('html')).to_have_attribute('data-hints', 'false')
    find('.hint-option input').check()
    click('#back')
    expect(find('#dialog-title')).to_have_text('Reading settings')
    click('#close')
    expect(find('html')).to_have_attribute('data-hints', 'true')
    expect(find('#passage [role=button]')).to_have_count(0)  # Screen readers read the verses as plain text.
    find('#verse-1 .word').first.focus()
    page.keyboard.press('ArrowRight')
    expect(find('#passage [role=button]')).to_have_count(1)
    expect(find('#term-code')).to_have_text('Strong’s H430')
    page.keyboard.press('Escape')
    page.evaluate('document.activeElement.blur()')
    expect(find('#verse-11 [data-strong="4327"]')).to_have_text('kind')
    expect(find('#verse-14 [data-strong="226"]')).to_have_text('signs')
    find('#verse-31').scroll_into_view_if_needed()
    expect(find('.chapter-break')).to_have_text('Genesis 2')
    expect(title).to_have_text("Genesis 1")
    find('[data-chapter="0-2"]').evaluate("s => s.scrollIntoView()")
    expect(title).to_have_text("Genesis 2")
    expect(page).to_have_url(url + "#BSB/genesis/2")
    expect(find('#choose span')).to_have_text('Genesis 2')
    page.wait_for_timeout(500)  # The header slides away.
    click('#share')
    expect(find('#panel')).to_contain_text(url + '#BSB/genesis/2')
    click('#close')
    click('#save')
    page.evaluate("window.scrollTo(0,0)")
    expect(title).to_have_text("Genesis 1")
    expect(find('#save')).to_have_attribute('aria-pressed','false')
    click('#bookmarks')
    expect(find('.entry')).to_contain_text('Genesis 2')
    click('.entry .icon')
    expect(find('.entry')).to_have_count(0)
    click('dialog #toast button')  # Undo, above the open panel.
    expect(find('.entry')).to_contain_text('Genesis 2')
    click('.entry .icon')
    click('#close')
    click('#history')
    click('dialog #toast button')
    expect(find('#dialog-title')).to_have_text('Reading history')
    click('#close')
    click('#bookmarks')
    expect(find('.entry')).to_contain_text('Genesis 2')
    click('.entry .icon')
    click('#close')
    page.goto(url + '#BSB/genesis/50')
    expect(title).to_have_text('Genesis 50')
    find('#verse-26').scroll_into_view_if_needed()
    find('[data-chapter="1-1"]').evaluate("s => s.scrollIntoView()")
    expect(title).to_have_text("Exodus 1")
    expect(find('[data-chapter="1-1"] .word').first).to_be_visible()
    click("#choose")
    page.get_by_text("New Testament", exact=True).click()
    page.get_by_text("John", exact=True).click()
    find(".chapters button").nth(2).click()
    expect(title).to_have_text("John 3")
    expect(find('#hebrew b')).to_have_text('α')
    word = find('#verse-16 [data-strong="25"]')
    word.scroll_into_view_if_needed()  # Scrolling closes the definition.
    page.wait_for_timeout(200)
    word.hover()
    expect(find('#lemma')).to_have_text('ἀγαπάω')
    expect(find('#term-code')).to_have_text('Strong’s G25')
    page.keyboard.press('Escape')
    click("#verse-16 .number")
    click("dialog .action")
    expect(find("#verse-16 .verse")).to_have_class("verse saved")
    page.reload(wait_until="networkidle")
    click("#bookmarks")
    click(".entry .result")
    expect(find(".target")).to_have_id("verse-16")
    click("#compare")
    expect(find("#verse-16 .verse")).to_have_count(2)
    click("#columns .column:last-child")
    find(".translation").filter(has_text="ASV").click()
    expect(find("#columns")).to_contain_text("American Standard Version")
    click("#compare")
    click("#save")
    expect(find("#save")).to_have_attribute("aria-pressed","true")
    click("#share")
    expect(find("#panel")).to_contain_text(url + "#BSB/john/3")
    click("#close")
    choose_text(page, "BG")
    expect(title).to_have_text("Иоан 3")
    expect(find("#verse-16")).to_contain_text("Бог")
    choose_menus(page, "bg")
    click("#choose")
    page.get_by_text("Стар завет", exact=True).click()
    expect(find(".grid button")).to_have_count(50)
    page.get_by_text("3 Макавейска", exact=True).click()
    find(".chapters button").last.click()
    expect(title).to_have_text("3 Макавейска 7")
    page.keyboard.press("ArrowRight")
    expect(title).to_have_text("3 Ездра 1")
    page.keyboard.press("/")
    page.fill("input", "Йоан 3:16")
    page.press("input", "Enter")
    expect(find(".target")).to_have_id("verse-16")
    expect(title).to_have_text("Иоан 3")
    click("#search")
    page.fill("input","сътвори небето")
    page.press("input","Enter")
    expect(find(".result").first).to_contain_text("Битие 1:1", timeout=20000)
    find(".result").first.click()
    expect(title).to_have_text("Битие 1")
    click('#verse-1 [data-strong="1254"]')
    expect(find('#gloss')).to_contain_text('сътворявам')
    page.keyboard.press('Escape')
    choose_text(page, "BSB")
    choose_menus(page, "en")
    expect(title).to_have_text("Genesis 1")
    click("#choose")
    page.get_by_text("Deuterocanon", exact=True).click()
    page.get_by_text("Psalm 151", exact=True).click()
    expect(title).to_have_text("Psalms 151")
    expect(find(".chapter:first-child .verse-row")).to_have_count(7)
    expect(find('#hebrew')).to_be_hidden()
    click("#type")
    expect(find("#panel")).to_contain_text("Word meanings are unavailable")
    click("#close")
    click("#search")
    page.fill("input","John 3:99")
    page.press("input","Enter")
    expect(find(".results")).to_contain_text("No such passage in this translation. John 3 has 36 verses.")
    page.fill("input","Йоан 45")
    page.press("input","Enter")
    expect(find(".results")).to_contain_text("John has 21 chapters.")
    find(".results button").click()
    expect(title).to_have_text("John 21")
    click("#search")
    page.fill("input","Let there be light")
    page.press("input","Enter")
    expect(find(".result").first).to_contain_text("Genesis 1:3", timeout=20000)
    find(".result").first.click()
    expect(find(".target")).to_have_id("verse-3")
    click("#search")  # The results are still there.
    expect(find("dialog input")).to_have_value("Let there be light")
    expect(find(".result").first).to_contain_text("Genesis 1:3")
    def look(query):
        page.fill("dialog input", query)
        page.press("dialog input", "Enter")
    look("faith hope and love")
    expect(find(".results .note").first).to_have_text(re.compile(r"^\d+ results?$"))
    expect(find(".result").first).to_contain_text("1 Corinthians 13:13")
    look("shepherd psalm want")
    expect(find(".results .note").first).to_contain_text("Try fewer words")
    look("ark covenant")
    expect(find(".result mark").first).to_have_text(re.compile("^(ark|covenant)$"))
    look("Mahalalel Jared")
    expect(find(".results .note").first).to_have_text(re.compile(r"^\d+ results?$"))
    look("...")
    expect(find(".results .note").first).to_contain_text("No matching verses")
    for query in ("John 3:18-16", "John 3:16-0", "John 3:16-37", "John 3:16-177"):
        look(query)
        expect(find(".results .note").first).to_contain_text("No such passage")
    assert page.evaluate("""async () => {
      const { parse } = await import('./library.js')
      return ['16-0', '18-16', '16-177'].every(range => !parse('#WEB/john/3/' + range))
    }""")
    look("John 3:16-18")
    expect(page).to_have_url(url + "#WEB/john/3/16-18")
    expect(find(".target")).to_have_count(3)
    expect(title).to_have_text("John 3")
    page.goto(url + "#WEB/john/3/16-37")
    expect(page).to_have_url(url + "#WEB/john/3/16")
    expect(find(".target")).to_have_count(1)
    for query, address in [("Jn 3.16", "john/3/16"), ("John 3 16", "john/3/16"), ("Phil 4", "philippians/4")]:
        click("#search")
        look(query)
        expect(page).to_have_url(url + "#WEB/" + address)
    page.keyboard.press("ArrowRight")
    expect(title).to_have_text("Colossians 1")
    page.goto(url + "#ASV/psalms/23")
    expect(find('#verse-1 [data-strong="3068"]')).to_have_text('Jehovah')
    find('#verse-2 [data-strong="5095"]').hover()
    expect(find('#gloss')).to_contain_text('to lead gently')
    page.goto(url + "#WEB/psalms/23")
    expect(find('#verse-4 [data-strong="4938"]')).to_have_text('staff')
    page.goto(url + "#BG/daniel/14")
    expect(title).to_have_text("Даниил 14")
    page.goto(url + "#BG/3-esdras/1")  # Invalid slug
    expect(title).to_have_text("Битие 1")
    page.goto(url + "#BG/2-esdras/16")
    expect(title).to_have_text("3 Ездра 16")
    page.keyboard.press("ArrowRight")
    expect(title).to_have_text("Матей 1")
    page.goto(url + "#ASV/revelation/22/21")
    expect(title).to_have_text("Revelation 22")
    expect(find(".chapter")).to_have_count(1)
    click("#type")
    click(".font-step button:last-child")
    click(".options .dark")
    click("#close")
    page.reload(wait_until="networkidle")
    expect(find("html")).to_have_attribute("data-theme","dark")
    expect(find(".target")).to_have_id("verse-21")
    assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--reading-size')") == "24px"
    click("#theme")
    click("#history")
    expect(find(".entry").first).to_contain_text("Revelation 22")
    click("#close")
    for width in [320,360,390,430,461,620,768,821,1001,1151,1440]:
        page.set_viewport_size({"width":width, "height":820})
        for path in ["#BSB/genesis/1", "#BG+WEB/wisdom-of-solomon/1"]:
            page.goto(url + path)
            expect(title).to_have_text("Genesis 1" if "BSB" in path else "Премъдрост Соломонова 1")
            page.evaluate("document.fonts.ready")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, path)
            if "BSB" in path:
                assert find("#choose span").evaluate("el => el.scrollWidth <= el.clientWidth"), width
    click("#choose")
    expect(find(".grid button")).to_have_count(50)
    assert not errors, errors
    assert all(urlsplit(r).netloc == urlsplit(url).netloc for r in requests)
    print("Reader, deep links, navigation, comparison, settings, search and bookmarks passed.")


def run_timeline(page, url):
    """The line of books, and the header that makes room while reading on."""
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(6000)
    find = page.locator
    bars = find("#timeline i:visible")
    bar = lambda b: find(f'#timeline i[data-b="{b}"]')
    fill = lambda: find("#timeline").evaluate("line => [line.querySelector('.current').dataset.b, +line.style.getPropertyValue('--read')]")
    page.goto(url + "#BSB/amos/6")
    expect(find("#choose span")).to_have_text("Amos 6")
    expect(bars).to_have_count(66)
    assert fill() == ["29", 6 / 9]
    bar(29).hover()
    expect(find(".book-label")).to_have_text("Amoschapter 6 of 9")
    bar(18).hover()
    expect(find(".book-label")).to_have_text("Psalms150 chapters")
    bar(18).click()
    page.wait_for_timeout(300)  # The click must not reach the panel and close it.
    expect(find("#dialog-title")).to_have_text("Psalms")
    expect(find(".book-label")).to_be_hidden()
    find(".chapters button").nth(22).click()
    expect(find("#choose span")).to_have_text("Psalms 23")
    assert fill() == ["18", 23 / 150]
    find('[data-chapter="18-24"]').evaluate("chapter => chapter.scrollIntoView()")  # It fills while reading on.
    expect(find("#title")).to_have_text("Psalms 24")
    assert fill() == ["18", 24 / 150]
    for edition, books in (("WEB", 80), ("BG", 77), ("GRK", 27)):
        choose_text(page, edition)
        expect(bars).to_have_count(books)

    # The chapter before the first one on the page, also when only one of two compared texts has it.
    previous = find("#previous")
    expect(previous).to_be_hidden()  # Matthew 1 is the first chapter in Greek.
    page.goto(url + "#WEB+BSB/matthew/1")
    expect(previous).to_be_visible()
    assert "+" not in previous.get_attribute("href")
    page.goto(url + "#BSB+WEB/john/3")
    expect(previous).to_have_text("John 2")
    previous.click()
    expect(page).to_have_url(url + "#BSB+WEB/john/2")
    expect(find("#title")).to_have_text("John 2")

    page.goto(url + "#BSB/john/3")
    expect(find("#title")).to_have_text("John 3")
    page.mouse.move(640, 600)
    bottom = lambda: round(find(".bar").evaluate("bar => bar.getBoundingClientRect().bottom"))
    def settles(at):
        for _ in range(20):
            if bottom() == at:
                return
            page.wait_for_timeout(100)
        raise AssertionError((bottom(), at))
    page.evaluate("scrollTo(0, 150)")  # The banner is still in view.
    page.wait_for_timeout(400)
    expect(find("body")).not_to_have_class(re.compile("compact"))
    page.evaluate("scrollTo(0, 900)")
    page.wait_for_timeout(60)
    before = find("#verse-9").evaluate("row => row.getBoundingClientRect().top")
    settles(51)
    assert find("#verse-9").evaluate("row => row.getBoundingClientRect().top") == before
    assert find(".masthead").evaluate("head => head.getBoundingClientRect().bottom") <= 0
    box = find("#choose").bounding_box()  # The buttons in the strip stay where they are seen.
    page.mouse.move(box["x"] + 30, box["y"] + 15)
    page.wait_for_timeout(500)
    page.mouse.click(box["x"] + 30, box["y"] + 15)
    expect(find("#dialog-title")).to_have_text("Books & Chapters")
    page.click("#close")
    assert bottom() == 51
    page.evaluate("document.querySelector('#type').focus({ preventScroll: true })")  # Tabbing into a hidden button.
    settles(167)
    page.evaluate("scrollBy(0, 60)")
    settles(51)
    page.evaluate("scrollBy(0, -60)")
    settles(167)
    page.click("#search")
    page.keyboard.type("Romans 8")
    page.keyboard.press("Enter")
    expect(find("#title")).to_have_text("Romans 8")
    page.wait_for_timeout(500)
    page.evaluate("scrollTo(0, 900)")  # The search button has the focus again.
    settles(51)

    # Selecting text across the timeline opens nothing.
    page.evaluate("scrollTo(0, 0)")
    page.wait_for_timeout(600)
    text, line = find("#verse-1 .copy").bounding_box(), find("#timeline").bounding_box()
    page.mouse.move(text["x"] + 60, text["y"] + 10)
    page.mouse.down()
    page.mouse.move(line["x"] + 300, line["y"] + 15, steps=5)
    expect(find(".book-label")).to_be_hidden()
    page.mouse.up()
    page.wait_for_timeout(300)
    expect(find("dialog")).to_be_hidden()

    # A narrow toolbar shortens the name of the book but never the chapter.
    for width in (390, 320):
        page.set_viewport_size({"width": width, "height": 800})
        for place in ("BSB/2-thessalonians/3", "BG/1-corinthians/13"):
            page.goto(url + "#" + place)
            expect(find("#choose span")).to_contain_text(place.split("/")[2])
            assert find("#choose span").evaluate("""box => {
                const range = document.createRange()
                range.selectNodeContents(box.lastChild)
                return range.getBoundingClientRect().right <= box.getBoundingClientRect().right }"""), (width, place)
    assert not errors, errors
    print("Timeline and compact header passed.")


def run_greek(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.set_default_timeout(6000)
    find, click = page.locator, page.click
    page.goto(url + "#BSB/genesis/1", wait_until="networkidle")
    click("#edition")
    expect(find(".translation").filter(has_text="GRK")).to_contain_text("Opens at Matthew 1")
    find(".translation").filter(has_text="GRK").click()
    expect(find("#title")).to_have_text("Matthew 1")
    click("#choose")
    expect(find(".grid button")).to_have_count(27)
    page.get_by_text("John", exact=True).click()
    find(".chapters button").first.click()
    expect(find("#verse-1 .copy")).to_have_text("Ἐν ἀρχῇ ἦν ὁ Λόγος καὶ ὁ Λόγος ἦν πρὸς τὸν Θεόν καὶ Θεὸς ἦν ὁ Λόγος")
    expect(find("#verse-1 .word")).to_have_count(17)
    find('#verse-1 [data-strong="3056"]').first.click()
    expect(find("#lemma")).to_have_text("λόγος")
    expect(find("#lemma")).to_have_attribute("dir", "ltr")
    expect(find("#gloss")).to_contain_text("word")
    page.keyboard.press("Escape")
    click("#search")
    page.fill("input", "λογοσ ην")  # No accents or final sigma.
    page.press("input", "Enter")
    expect(find(".result").first).to_contain_text("John 1:1", timeout=20000)
    expect(find(".result mark").first).to_have_text("Λόγος ἦν")
    expect(find(".result span").first).to_have_attribute("lang", "grc")  # Selects a font with every accent.
    click("#close")
    choose_text(page, "BG")
    choose_menus(page, "bg")
    expect(find("#title")).to_have_text("Иоан 1")
    click('#verse-1 [data-strong="3056"] >> nth=0')
    expect(find("#term-language")).to_have_text("Гръцки")
    expect(find("#gloss")).to_contain_text("слово")
    choose_text(page, "GRK")  # A Bulgarian reader keeps the Bulgarian interface.
    expect(page).to_have_url(url + "#GRK/john/1")
    expect(find("#title")).to_have_text("Иоан 1")
    expect(find("#language span")).to_have_text("BG")
    page.reload(wait_until="networkidle")
    expect(find("#title")).to_have_text("Иоан 1")
    click("#compare")
    expect(page).to_have_url(url + "#GRK+BG/john/1")
    choose_text(page, "BSB")
    expect(page).to_have_url(url + "#BSB+BG/john/1")
    click("#compare")
    expect(page).to_have_url(url + "#BSB/john/1")
    page.goto(url + "#BG+GRK/john/1")
    click('#verse-1 [lang=grc] [data-strong="2316"] >> nth=0')
    expect(find("#gloss")).to_have_text("Бог, бог")
    page.goto(url + "#GRK/matthew/17/21")  # Later manuscripts only.
    expect(find("#verse-20")).to_be_visible()
    expect(page).to_have_url(url + "#GRK/matthew/17")
    expect(find("#verse-21")).to_have_count(0)
    page.goto(url + "#GRK/revelation/22")
    expect(find("#title")).to_have_text("Откровение 22")
    click(".brand")
    expect(find("#title")).to_have_text("Матей 1")
    for width in [320, 390, 1440]:
        page.set_viewport_size({"width": width, "height": 820})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    assert not errors, errors
    print("Greek edition, word meanings, accent-free search and comparison passed.")


def run_touch(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(5000)
    page.goto(url + "#BG/genesis/1", wait_until="networkidle")
    expect(page.locator("#choose span")).to_have_text("Битие 1")
    expect(page.locator("#choose")).to_have_accessible_name(re.compile("Книги и глави"))
    word = '#verse-1 [data-strong="430"]'
    page.tap(word)
    expect(page.locator('#gloss')).to_contain_text('Бог')
    page.tap(word)
    expect(page.locator('#definition')).to_be_hidden()
    for i in range(1, 13):
        page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
        page.wait_for_function("i => document.querySelectorAll('.chapter').length > i", arg=i)
    expect(page.locator("#title")).to_have_text("Битие 12")
    assert page.locator('.chapter:empty').count() >= 4
    page.evaluate('window.scrollTo(0, 0)')
    expect(page.locator('#title')).to_have_text('Битие 1')
    page.tap(word)
    expect(page.locator('#definition')).to_be_visible()
    page.goto(url + '#BG/psalms/22')
    page.tap('#verse-1 [data-strong="7462"]')
    expect(page.locator('#gloss')).to_contain_text('паса')
    # One spelling, two different Hebrew words in the same verse.
    for key, meaning in [(5095, 'водя'), (4325, 'вода')]:
        word = page.locator(f'#verse-2 [data-strong="{key}"]')
        expect(word).to_have_text('води')
        word.tap()
        expect(page.locator('#gloss')).to_contain_text(meaning)
        expect(page.locator('#term-code')).to_have_text(f'Strong’s H{key}')
    page.route('**/data/BSB/EXO.json', lambda route: route.abort(), times=1)
    page.goto(url + '#BSB/genesis/50')
    choose_menus(page, "en")
    expect(page.locator("#choose span")).to_have_text("Genesis 50")
    page.locator('#verse-26').scroll_into_view_if_needed()
    expect(page.locator('#more')).to_contain_text('Try again')
    expect(page.locator('#verse-26')).to_be_visible()
    page.tap('#more button')
    expect(page.locator('.chapter-break')).to_have_text('Exodus 1')
    page.locator('[data-chapter="1-1"]').evaluate('s => s.scrollIntoView()')
    expect(page.locator('#title')).to_have_text('Exodus 1')
    page.wait_for_timeout(500)  # The header slides away.
    page.tap('#compare')
    expect(page.locator('#verse-1 .verse')).to_have_count(2)
    expect(page.locator('#title')).to_have_text('Exodus 1')

    # A finger slides along the timeline, sees the names and lets go. A tap opens a book too.
    spot = lambda b: page.locator(f'#timeline i[data-b="{b}"]').evaluate(
        "bar => { const box = bar.getBoundingClientRect(); return [box.x + box.width / 2, box.bottom - 3] }")
    page.evaluate("scrollTo(0, 0)")
    page.wait_for_timeout(500)
    touch = page.context.new_cdp_session(page)
    send = lambda kind, *point: touch.send("Input.dispatchTouchEvent",
        {"type": kind, "touchPoints": [{"x": point[0], "y": point[1]}] if point else []})
    send("touchStart", *spot(5))
    for b in (9, 15, 18):
        send("touchMove", *spot(b))
    expect(page.locator(".book-label")).to_have_text("Psalms150 chapters")
    send("touchEnd")
    page.wait_for_timeout(400)
    expect(page.locator("#dialog-title")).to_have_text("Psalms")
    page.tap("#close")
    page.touchscreen.tap(*spot(22))
    page.wait_for_timeout(400)
    expect(page.locator("#dialog-title")).to_have_text("Isaiah")
    page.tap("#close")
    page.tap("#choose")
    expect(page.locator("#dialog-title")).to_have_text("Books & Chapters")
    page.tap("#close")
    # The same in the low strip, which a tap does not keep open.
    page.evaluate("scrollTo(0, 900)")
    page.wait_for_timeout(600)
    send("touchStart", *spot(18))
    expect(page.locator(".book-label")).to_be_visible()
    label = page.locator(".book-label").bounding_box()
    send("touchCancel")
    assert label["y"] >= 0 and label["y"] + label["height"] < spot(18)[1], label
    page.tap("#save")
    page.evaluate("scrollBy(0, 200)")
    page.wait_for_timeout(500)
    assert page.locator(".bar").bounding_box()["y"] < 0
    assert not errors, errors
    print("Touch, long scrolling, restored chapters, Synodal word links and failed-load retry passed.")


if __name__ == "__main__":
    verify_files()
    with ThreadingHTTPServer(("127.0.0.1", 0), ProjectSite) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(headless=True)
        try:
            url = f"http://127.0.0.1:{server.server_port}/web_bible/"
            run(fixed_background(browser.new_page()), url)
            run_timeline(fixed_background(browser.new_page()), url)
            run_greek(fixed_background(browser.new_page()), url)
            run_returning(fixed_background(browser.new_page()), url)
            run_first_visit(browser.new_page(locale="bg-BG", color_scheme="dark"), url)
            run_psalms(fixed_background(browser.new_page()), url)
            run_recovery(browser.new_page(), url)
            run_touch(fixed_background(browser.new_page(viewport={"width":390, "height":810}, is_mobile=True, has_touch=True),
                                       language="bg"), url)
            run_backgrounds(browser.new_page(), url)
        finally:
            browser.close()
            server.shutdown()
