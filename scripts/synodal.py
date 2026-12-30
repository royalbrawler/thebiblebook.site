"""Import the Bulgarian Synodal translation from Chitanka book 1435 (SFB)."""
import re
from zipfile import ZipFile

URL = "https://chitanka.info/book/1435-biblija-star-zavet"
ORDER = (
    "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH 1ES TOB JDT EST "
    "JOB PSA PRO ECC SOL WIS SIR ISA JER LAM LJE BAR EZE DAN HOS JOE AMO OBA JON MIC "
    "NAH HAB ZEP HAG ZEC MAL 1MA 2MA 3MA 4ES MAT MAR LUK JOH ACT JAM 1PE 2PE 1JO 2JO "
    "3JO JUD ROM 1CO 2CO GAL EPH PHI COL 1TH 2TH 1TI 2TI TIT PHM HEB REV"
).split()
NAMES = dict(zip(ORDER, (
    "Битие|Изход|Левит|Числа|Второзаконие|Иисус Навин|Съдии|Рут|1 Царства|2 Царства|"
    "3 Царства|4 Царства|1 Паралипоменон|2 Паралипоменон|1 Ездра|Неемия|2 Ездра|Товит|"
    "Иудит|Естир|Иов|Псалтир|Притчи|Еклисиаст|Песен на песните|Премъдрост Соломонова|"
    "Сирах|Исаия|Иеремия|Плач Иеремиев|Послание на Иеремия|Варух|Иезекиил|Даниил|"
    "Осия|Иоил|Амос|Авдий|Иона|Михей|Наум|Авакум|Софония|Агей|Захария|Малахия|"
    "1 Макавейска|2 Макавейска|3 Макавейска|3 Ездра|Матей|Марк|Лука|Иоан|Деяния|"
    "Иаков|1 Петър|2 Петър|1 Иоан|2 Иоан|3 Иоан|Иуда|Римляни|1 Коринтяни|2 Коринтяни|"
    "Галатяни|Ефесяни|Филипяни|Колосяни|1 Солуняни|2 Солуняни|1 Тимотей|2 Тимотей|"
    "Тит|Филимон|Евреи|Откровение"
).split("|"), strict=True))


def psalm_spans(bg, english):
    """Runs of corresponding verses, with 0 for an unpaired heading or verse.

    Chapter divisions follow https://www.oca.org/liturgics/outlines/septuagint-numbering-psalms
    The Synodal text also numbers some superscriptions and joins three verse pairs.
    """
    split = {
        9: [(9, 1, 20), (10, 1, 18)], 113: [(114, 1, 8), (115, 1, 18)],
        114: [(116, 1, 9)], 115: [(116, 10, 10)],
        146: [(147, 1, 11)], 147: [(147, 12, 9)],
    }
    for c, chapter in enumerate(bg, 1):
        if c > len(english):
            continue
        en = c + int(10 <= c <= 112 or 116 <= c <= 145)
        runs = split.get(c, [(en, 1, len(english[en-1]["verses"]))])
        joined = {12: 6, 86: 2, 89: 6}.get(c)
        heading = len(chapter["verses"]) - sum(n for _, _, n in runs) + bool(joined)
        assert 0 <= heading <= 2, c
        if heading:
            yield c, 1, en, 0, heading
        v = 1 + heading
        for ec, ev, length in runs:
            if joined:
                yield c, v, ec, ev, joined - 1
                yield c, 0, ec, joined, 1
                v += joined - 1
                ev += joined
                length -= joined
            if length:
                yield c, v, ec, ev, length
                v += length


def parse_chapter(code, number, title, rows):
    chapter = {}
    prefix = title.partition(". ")[2] if number != 151 else title
    # The source puts some numbered superscriptions in the chapter title.
    if code == "PSA":
        first = int(rows[1].split(".")[0]) - 1
        rows[0] = f"{first}. " + rows[0]
        if first > 1:
            rows.insert(0, "1. " + prefix)
            prefix = ""
    if code == "PRO" and number in (25, 30, 31):
        rows.insert(0, "1. " + prefix)
        prefix = ""
    if prefix:
        chapter["headings"] = {1: prefix}
    if code == "2CH" and number == 36:
        chapter["outro"] = rows[-2:]
        rows = rows[:-2]
    if code == "EST" and number == 1:
        chapter["intro"] = [rows.pop(0)]
    if (code, number) in (("EST", 10), ("JOB", 38)):
        i = -1 if code == "EST" else 0
        rows[i] = re.sub(r"^\((\d+)\. ", r"\1. (", rows[i])

    # Transcription fixes checked against bg-patriarshia.bg/bible-old-testament-{17,22,23,29}.
    if code == "PRO" and number == 9:
        rows.insert(0, "1. Премъдростта си съгради дом, издяла седемте му стълба,")
    if code == "PSA" and number == 57:
        rows[7] = rows[7].replace(" Да изчезнат като разпуснал", " 9. Да изчезнат като разпуснал")
    verses = []
    for row in rows:
        for part in re.split(r" (?=\d+\. )", row):
            n, verse = part.split(". ", 1)
            actual = int(n)
            expected = len(verses) + 1
            if (code, number, actual, expected) in {
                ("1ES", 4, 8, 7), ("PSA", 138, 118, 18), ("JER", 48, 22, 21), ("JER", 48, 21, 22)
            }:
                actual = expected
            if actual != expected or not verse:
                raise ValueError(f"{code} {number} {actual} expected {expected}")
            verses.append(verse)
    if not verses:
        raise ValueError(f"Empty chapter {code} {number}")
    chapter["verses"] = verses
    return chapter


def read_synodal(path):
    with ZipFile(path) as z:
        raw = z.read(next(name for name in z.namelist() if name.endswith(".sfb"))).decode("utf-8-sig")
    # Multiple consecutive top-level headings introduce the Pentateuch books.
    sections = re.split(r"^>\t.*\n", raw.partition("\nI>")[0], flags=re.M)
    sections = [section for section in sections if "\n\t" in section]
    books = {}
    for code, section in zip(ORDER, sections, strict=True):
        section = re.sub(r"^\t\[\*.*\]$", "", section, flags=re.M).replace("*", "")
        if code == "LJE":
            section = ">>\tГлава 1.\n" + section
        chunks = re.split(r"^>>\t", section, flags=re.M)[1:]
        intro = chunks.pop(0).strip().splitlines() if code == "SIR" else []
        chapters = books[code] = []
        for number, chunk in enumerate(chunks, 1):
            title, *rows = [line.strip() for line in chunk.splitlines() if line.strip()]
            if number != 151 and int(re.search(r"\d+", title)[0]) != number:
                raise ValueError(f"Check chapter in {code}")
            chapters.append(parse_chapter(code, number, title, rows))
        if intro:
            chapters[0]["intro"] = [line.strip() for line in intro if line.strip()]
    if sum(map(len, books.values())) != 1361:
        raise ValueError("Check Synodal chapter counts")
    return books
