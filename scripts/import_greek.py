"""Build the Greek New Testament and per-book Greek word indexes from the Berean tables."""
from collections import Counter, defaultdict
import json
import re
import unicodedata

from import_bibles import DATA, ROOT, NAMES, CODES, write
from import_hebrew import (TABLE, bulgarian_index, english_index, glossary,
                           other_english, source, tokens)

OUT = ROOT / "docs" / "greek"
SOURCE = "https://berean.bible/downloads.htm"
LEXICON = ("https://raw.githubusercontent.com/STEPBible/STEPBible-Data/master/Lexicons/"
           "TBESG%20-%20Translators%20Brief%20lexicon%20of%20Extended%20Strongs"
           "%20for%20Greek%20-%20STEPBible.org%20CC%20BY.txt")
# Otherwise ignored English words that directly translate these Greek words.
DIRECT = {
    3956: {"all", "each", "every"}, 537: {"all"}, 3650: {"all"}, 1538: {"each", "every"},
    243: {"other", "another"}, 2087: {"other", "another"}, 2398: {"own"}, 3441: {"only"},
    297: {"both"},
}
# BG and WEB verses whose number differs from the BSB: the closing words of Romans
# stand in chapter 14, and some final verses are joined or split.
MOVED = {
    ("ROM", 14, 24): [(16, 25)], ("ROM", 14, 25): [(16, 26)], ("ROM", 14, 26): [(16, 27)],
    ("ACT", 19, 40): [(19, 40), (19, 41)], ("2CO", 11, 32): [(11, 32), (11, 33)],
    ("2CO", 13, 12): [(13, 12), (13, 13)], ("2CO", 13, 13): [(13, 14)],
    ("PHM", 1, 23): [(1, 23), (1, 24)], ("PHM", 1, 24): [(1, 25)], ("3JO", 1, 15): [(1, 14)],
}


def read_greek():
    """Return the Greek books, a Strong number for every word, and the BSB's phrases."""
    names = dict(zip(NAMES, CODES))
    verses = defaultdict(list)
    with source(TABLE, "bsb_tables.tsv").open(encoding="utf-8-sig") as file:
        next(file)
        for line in file:
            r = line.rstrip("\r\n").split("\t")
            if r[4] != "Greek":
                continue
            if r[12]:
                name, address = r[12].rsplit(" ", 1)
                ref = (names[name], *map(int, address.split(":")))
            verses[ref].append(r)
    books, keys, phrases = {}, {}, defaultdict(dict)
    for (code, c, v), rows in verses.items():
        words, ids = [], []
        joined = False
        for r in sorted(rows, key=lambda r: int(r[1])):
            # A tie joins two dictionary words written as one. A broken bar separates
            # two written words that share a dictionary entry.
            text = unicodedata.normalize("NFC", r[5].strip().replace("¦", " ").replace("᾽", "’"))
            if not text:
                continue
            if joined:
                words[-1] += text.rstrip("‿")
            else:
                parts = text.rstrip("‿").split()
                words += parts
                ids += [int(r[11])] * len(parts)
            joined = text.endswith("‿")
        assert len(tokens(" ".join(words))) == len(ids), (code, c, v)
        for store, value in (books, {"verses": []}), (keys, []):
            chapters = store.setdefault(code, [])
            if len(chapters) < c:
                chapters.append(value)
        assert len(books[code]) == c and len(keys[code][-1]) == v - 1, (code, c, v)
        # Verses found only in later manuscripts have no text here, as in the BSB.
        books[code][-1]["verses"].append(" ".join(words) or None)
        keys[code][-1].append(ids)
        phrases[code][c, v] = [(r[18], int(r[11] or 0)) for r in rows
                               if r[18].strip() and r[18].strip() != "-"]
    assert list(books) == CODES[39:]
    return books, keys, phrases


def vocabulary():
    extra, bulgarian, english = glossary("greek-glosses.txt")
    terms = {}
    # Use the base Strong entry or its primary sense (G), never a related
    # individual (e.g. the wife of Peter) that shares the numeric key.
    with source(LEXICON, "tbesg.txt").open(encoding="utf-8-sig") as file:
        for line in file:
            row = line.rstrip("\r\n").split("\t")
            if len(row) < 7 or not re.fullmatch(r"G\d{4}", row[0]):
                continue
            if row[1].partition(" ")[0] not in (row[0], row[0] + "G"):
                continue
            n = int(row[0][1:])
            lemma, latin, _, gloss = row[3:7]
            # Keep the short gloss only. A plain number cannot identify sub-senses.
            gloss = gloss.partition(":")[0].replace("Feast|Festival", "Feast").replace("/", ", ")
            terms[n] = [unicodedata.normalize("NFC", lemma), latin, *extra.get(n, [gloss])]
    # Glossary entries without Bulgarian forms are grammar words. Explain them in the
    # Greek text, but do not link every "and" or "the" in a translation.
    grammar = extra.keys() - set().union(*bulgarian.values())
    return terms, grammar, bulgarian, english


def main(check):
    _, keys, phrases = read_greek()
    terms, grammar, bg, english = vocabulary()
    linked = terms.keys() - grammar
    used, matched = set(), Counter()
    for code, chapters in keys.items():
        blocks = phrases[code]
        counts = Counter((strong, token.lower()) for rows in blocks.values()
                         for phrase, strong in rows for token in tokens(phrase))
        texts = {e: json.loads((DATA / e / (code + ".json")).read_bytes()) for e in ("BSB", "WEB", "ASV", "BG")}
        bsb = texts["BSB"]
        output = {e: [] for e in texts}
        output["GRK"] = chapters
        for edition, book in texts.items():
            for c, chapter in enumerate(book, 1):
                rows = []
                moved = len(chapter["verses"]) != len(bsb[c-1]["verses"])
                assert not moved or code == "ROM" or any(key[:2] == (code, c) for key in MOVED), (edition, code, c)
                for v, verse in enumerate(chapter["verses"], 1):
                    refs = moved and MOVED.get((code, c, v)) or [(c, v)]
                    present = linked & {n for x, y in refs for n in chapters[x-1][y-1]}
                    if edition == "BG":
                        ids = bulgarian_index(verse, present, bg)
                    else:
                        x, y = refs[0]
                        original = bsb[x-1]["verses"][y-1]
                        ids = english_index(original, blocks[x, y], linked, counts, {}, DIRECT, 0)
                        if edition != "BSB":
                            ids = other_english(verse, original, ids, present, english)
                    while ids and not ids[-1]:
                        ids.pop()
                    rows.append(ids)
                output[edition].append(rows)
        for edition, index in output.items():
            words = [n for rows in index for ids in rows for n in ids if n]
            used.update(words)
            matched[edition] += len(words)
            write(OUT / edition / (code + ".json"), index, check)
    for n in used:
        if not terms.get(n) or not all(terms[n]):
            raise ValueError(f"Missing Greek dictionary entry G{n}")
    write(OUT / "terms.json", {n: terms[n] for n in sorted(used)}, check)
    print(len(used), "Greek entries.", dict(matched))


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    main(parser.parse_args().check)
