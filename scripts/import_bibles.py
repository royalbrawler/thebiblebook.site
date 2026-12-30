"""Rebuild the static book files from eBible.org, Chitanka and the Berean tables. Requires Python 3.10+ and curl."""
import argparse
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile
import synodal

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
DATA = ROOT / "docs" / "data"

EDITIONS = [
    ("BSB", "Berean Standard Bible", "engbsb", 31086),
    ("WEB", "World English Bible Updated", "engwebu", 38029),
    ("ASV", "American Standard Version", "eng-asv", 31086),
]
NAMES = (
    "Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|"
    "1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|"
    "Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|"
    "Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|"
    "Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|"
    "Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|"
    "Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation"
).split("|")
CODES = (
    "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO "
    "ECC SOL ISA JER LAM EZE DAN HOS JOE AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL "
    "MAT MAR LUK JOH ACT ROM 1CO 2CO GAL EPH PHI COL 1TH 2TH 1TI 2TI TIT PHM HEB JAM "
    "1PE 2PE 1JO 2JO 3JO JUD REV"
).split()
COUNTS = [
    50,40,27,36,34,24,21,4,31,24,22,25,29,36,10,13,10,42,150,31,12,8,66,52,5,48,
    12,14,3,9,1,4,7,3,3,3,2,14,4,28,16,24,21,28,16,16,13,6,6,4,4,5,3,6,4,3,1,13,
    5,5,3,5,1,1,1,22
]
USFM = dict(zip("SNG EZK JOL NAM MRK JHN PHP JAS 1JN 2JN 3JN".split(),
                "SOL EZE JOE NAH MAR JOH PHI JAM 1JO 2JO 3JO".split()))
EXTRA = {
    "TOB": ("Tobit", 14), "JDT": ("Judith", 16), "ESG": ("Esther (Greek)", 10),
    "WIS": ("Wisdom of Solomon", 19), "SIR": ("Sirach", 51), "BAR": ("Baruch", 6),
    "1MA": ("1 Maccabees", 16), "2MA": ("2 Maccabees", 15), "1ES": ("1 Esdras", 9),
    "PRM": ("Prayer of Manasseh", 1), "3MA": ("3 Maccabees", 7), "4ES": ("2 Esdras", 16),
    "4MA": ("4 Maccabees", 18), "DNG": ("Daniel (Greek)", 14), "LJE": ("Letter of Jeremiah", 1)
}


def download_archive(url, dest, refresh):
    if refresh or not dest.exists():
        download = dest.with_suffix(".part")
        subprocess.run(["curl", "-fsSL", "--retry", "2", url, "-o", str(download)], check=True)
        with ZipFile(download) as z:
            if z.testzip():
                raise ValueError(f"Corrupt archive {url}")
        download.replace(dest)


def archive(source, suffix, refresh):
    dest = CACHE / (source + ("" if suffix == "vpl" else "_" + suffix) + ".zip")
    download_archive(f"https://ebible.org/Scriptures/{source}_{suffix}.zip", dest, refresh)
    return ZipFile(dest)


def add_headings(books, refresh):
    """Keep the BSB's own level-one section headings separate from verse text."""
    with archive("engbsb", "usfm", refresh) as z:
        for file in z.namelist():
            if not file.endswith(".usfm"):
                continue
            heading = None
            for line in z.read(file).decode("utf-8-sig").splitlines():
                tag, _, value = line.strip().partition(" ")
                if tag == r"\id":
                    code = value.split()[0]
                    book = books[USFM.get(code, code)]
                elif tag == r"\c":
                    chapter = book[int(value) - 1]
                elif tag == r"\s1":
                    heading = value
                elif tag == r"\v" and heading:
                    number = int(value.split()[0])
                    if not chapter["verses"][number - 1]:
                        raise ValueError(f"Missing verse for {heading}")
                    chapter.setdefault("headings", {})[number] = heading
                    heading = None


def read_edition(source, expected, refresh):
    counts = dict(zip(CODES, COUNTS, strict=True))
    order = CODES
    if source == "engwebu":
        order = CODES[:39] + [k for k in EXTRA if k != "LJE"] + CODES[39:]
        counts.update({k: v[1] for k, v in EXTRA.items()})
        counts["PSA"] = 151
    books = {code: [{"verses": []} for _ in range(counts[code])] for code in order}
    with archive(source, "vpl", refresh) as z:
        lines = z.read(source + "_vpl.txt").decode("utf-8-sig").splitlines()
    total = 0
    for line in lines:
        code, address, text = line.split(" ", 2)
        chapter, number = map(int, address.split(":"))
        if code == "PSX":
            code, chapter = "PSA", 151
        verses = books[code][chapter - 1]["verses"]
        if number <= len(verses) or chapter < 1:
            raise ValueError(line)
        # Some editions skip numbers or provide blank placeholders. Never renumber.
        verses.extend([None] * (number - 1 - len(verses)))
        verses.append(text or None)
        total += bool(text)
    if total != expected or not all(any(c["verses"]) for b in books.values() for c in b):
        raise ValueError(f"{source} has changed. Check coverage and numbering before updating.")
    if source == "engbsb":
        add_headings(books, refresh)
    return books


def write(path, data, check):
    content = (json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
    if check:
        if path.read_bytes() != content:
            raise ValueError(f"Mismatch in {path}")
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    return len(content)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Download fresh source archives")
    parser.add_argument("--check", action="store_true", help="Compare sources with site files without writing")
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    assert len(NAMES) == len(CODES) == len(COUNTS) == 66 and sum(COUNTS) == 1189
    names = dict(zip(CODES, NAMES))
    names.update({k: v[0] for k, v in EXTRA.items()})
    catalog = {"books": [dict(code=c, name=n) for c, n in names.items()], "editions": {}}

    def publish(edition, name, source, books, expected):
        counts = {code: len(chapters) for code, chapters in books.items()}
        catalog["editions"][edition] = dict(name=name, source=source, counts=counts)
        size = sum(write(DATA / edition / f"{code}.json", book, args.check) for code, book in books.items())
        print(f"{edition}  {len(books)} books  {sum(counts.values())} chapters  "
              f"{expected:,} nonempty verses  {size/1e6:.3f} MB")

    for edition, name, source, expected in EDITIONS:
        books = read_edition(source, expected, args.refresh)
        if edition == "WEB":
            english_psalms = books["PSA"]
        publish(edition, name, f"https://ebible.org/{source}/copyright.htm", books, expected)

    archive_path = CACHE / "syn.zip"
    download_archive(synodal.URL + ".sfb.zip", archive_path, args.refresh)
    books = synodal.read_synodal(archive_path)
    assert sum(len(c["verses"]) for b in books.values() for c in b) == 37084
    publish("BG", "Библия — Синодално издание", synodal.URL, books, 37084)
    catalog["psalms"] = list(synodal.psalm_spans(books["PSA"], english_psalms))

    from import_greek import SOURCE, read_greek  # Imports this module.
    publish("GRK", "Ἡ Καινὴ Διαθήκη", SOURCE, read_greek()[0], 7941)
    catalog["bg"] = synodal.NAMES
    write(DATA / "catalog.json", catalog, args.check)


if __name__ == "__main__":
    main()
