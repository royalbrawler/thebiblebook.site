"""Build per-book Hebrew word indexes. No changes to the scripture files."""
from collections import defaultdict, Counter
from pathlib import Path
import re
import json
import subprocess
from difflib import SequenceMatcher

from import_bibles import CACHE, DATA, ROOT, NAMES, CODES, write

OUT = ROOT / "docs" / "hebrew"
TABLE = "https://bereanbible.com/bsb_tables.tsv"
LEXICON = ("https://raw.githubusercontent.com/STEPBible/STEPBible-Data/master/Lexicons/"
           "TBESH%20-%20Translators%20Brief%20lexicon%20of%20Extended%20Strongs"
           "%20for%20Hebrew%20-%20STEPBible.org%20CC%20BY.txt")
TOKEN = re.compile(r"[^\W_]+(?:['’][^\W_]+)*")
IGNORE = set("""a an the and or that for of about by to upon with without who whom whose which
    in into on at from now so but as if than there here then this these those its his their her
    my your our yours his him them they she it he himself herself itself themselves you i we
    us me also all each any nor both what when how why therefore shall will may must do does
    did had have has yet more most even o through out up down very indeed just too every no
    about above across after again against along already also among another around away because before
    behind below beside between beyond both can could during else ever for further however including
    let like might must near once only other own over perhaps please rather should since some still such
    surely than though throughout toward towards until under unless unto whatever where whether while
    would yes yourselves ourselves themselves any thus here there into s according vvv""".split())
BE = set("is are was were be am being been".split())
# These commonly omitted words have their own source row in some verses.
# Retain them only when directly translated by the indicated Hebrew key.
DIRECT = {
    3605: {"all", "each", "every"}, 3966: {"very"}, 996: {"between"},
    3808: {"no"}, 408: {"no"}, 8478: {"under", "below"},
    8432: {"between", "among"}, 2009: {"indeed"},
}
# Some BSB translations encompass a whole idiom or a different sense from the
# short glossary. Leave those unlinked rather than assign an unrelated gloss.
SENSES = {
    1254: r"creat\w*",
    3068: r"lord|god|yahweh",
    430: r"gods?|goddess|deities",
    7363: r"hover\w*|flutter\w*",
    7462: r"shepherd\w*|feed\w*|graz\w*|pastur\w*|herdsmen|tend\w*|flocks?",
    1121: r"sons?|children|child|descendants?|boys?|offspring|youths?",
    3478: r"israel\w*",
    3063: r"judah\w*|judea\w*",
    226: r"signs?|tokens?|banners?|standards?|omens?|evidence|proof",
    4327: r"kinds?|species|types?",
    6757: r"shadow\w*|darkness|gloom",
    2403: r"sins?|sinfulness|offenses?",
    7704: r"fields?|countryside|country|land|ground|outdoors|wild",
    6030: r"answer\w*|repl\w*|respond\w*|testif\w*",
    5774: r"fly\w*|flies|flew|flown|soar\w*|flutter\w*",
    4938: r"staff|staffs|staves|cane|support",
    7356: r"merc\w*|compassion\w*|pity|tenderness",
    3722: r"aton\w*|forg\w*|expiat\w*|cleanse\w*",
    1350: r"redeem\w*|rans\w*|aveng\w*|kinsm\w*",
    8577: r"serpents?|dragons?|monsters?|creatures?|snakes?",
    1876: r"sprout\w*|bring|produce\w*",
    1878: r"anoint\w*|prosper\w*|rich\w*|fat\w*|refresh\w*",
    6887: r"enem\w*|adversar\w*|besieg\w*|distress\w*|bind\w*|confin\w*|oppress\w*",
    5643: r"shelter\w*|hid\w*|secret\w*|cover\w*|protection|refuge|conceal\w*",
    5526: r"cover\w*|shield\w*|protect\w*|wove\w*|knit\w*|weav\w*",
    3563: r"cups?|portion\w*|goblets?",
    5483: r"horse\w*|steeds?|stallions?",
    4519: r"manasseh\w*",
    1984: r"prais\w*|boast\w*|shin\w*|glor\w*|exalt\w*|hallelujah",
    3581: r"strength|power\w*|ability|might\w*|vigor|force\w*|wealth|capacity",
}
# Some Strong numbers cover more than one dictionary spelling. Pick by lemma,
# never by the order of records in a particular TBESH download.
HEADWORDS = {
    1004: "bayit", 7462: "raah", 2403: "chattat", 7704: "sadeh",
    6030: "anah", 5774: "uph", 4938: "mishenet", 7356: "rachamim",
    3722: "kipher", 1350: "gaal", 8577: "tannin", 5643: "seter", 5526: "sakhakh",
}


def source(url, file):
    dest = CACHE / file
    if not dest.exists():
        CACHE.mkdir(exist_ok=True)
        tmp = dest.with_suffix(".part")
        subprocess.run(["curl", "-fsSL", "--retry", "2", url, "-o", str(tmp)], check=True)
        tmp.replace(dest)
    return dest


def vocabulary():
    extra = {}
    bulgarian = defaultdict(set)
    english = defaultdict(set)
    for line in (ROOT / "scripts/hebrew-glosses.txt").read_text("utf8").splitlines():
        if not line or line.startswith("#"):
            continue
        key, en, bg, forms, *aliases = line.split("|")
        n = int(key)
        assert n not in extra and en and bg and len(aliases) <= 1, line
        extra[n] = [en, bg]
        for token in forms.lower().split():
            bulgarian[token].add(n)
        for token in " ".join(aliases).split():
            english[token].add(n)

    # Use only the TBESH headwords, transliterations and Tyndale short glosses.
    # The long third-party definitions are intentionally excluded.
    variants = defaultdict(list)
    for line in source(LEXICON, "tbesh.txt").read_text("utf8").splitlines():
        row = line.split("\t")
        if len(row) < 7 or not re.fullmatch(r"H\d{4}[a-z]?", row[0]):
            continue
        if "Part of" in row[1] or row[5].startswith("A:"):
            continue
        n = int(row[0][1:5])
        word, latin, _, gloss = row[3:7]
        if not word or not latin or not gloss or ("(" in gloss and "-" in gloss):
            continue
        variants[n].append((word.replace("֫", ""), latin, gloss))

    terms = {}
    for n, rows in variants.items():
        if n in HEADWORDS:
            rows = [r for r in rows if r[1].replace(".", "") == HEADWORDS[n]]
            assert rows, n
        word, latin, _ = rows[0]
        if n == 4325:
            word = "מַיִם"
        if n in (3068, 3069):
            word, latin = "יהוה", "YHWH"
        if n in extra:
            glosses = extra[n]
        else:
            # A plain Strong number cannot distinguish differently spelled lemmas.
            if len({r[1] for r in rows}) != 1:
                continue
            senses = []
            for _, _, gloss in rows:
                base = gloss.partition(":")[0].strip()
                if base and not base.startswith("(") and base.lower() not in {s.lower() for s in senses}:
                    senses.append(base)
            if not senses or len(senses) > 4:
                continue
            glosses = [", ".join(senses)]
        terms[n] = [word, latin.replace(".", ""), *glosses]
    assert not (extra.keys() - terms.keys()), extra.keys() - terms.keys()
    return terms, bulgarian, english


def tokens(text):
    return TOKEN.findall((text or "").replace("’", "'"))


def english_index(verse, phrases, terms, counts):
    # Compare words after dropping markup. Never move an alignment over a text edit.
    source_words, ids = [], []
    for phrase, strong in phrases:
        supplied = {s.lower() for part in re.findall(r"\[([^\]]+)\]", phrase) for s in tokens(part)}
        candidates = []
        for word in tokens(phrase):
            term = word.lower()
            source_words.append(term)
            valid = (strong in terms and strong != 853 and term not in supplied
                     and not (strong == 2617 and term == "loving" and "devotion" in phrase)
                     and (term not in IGNORE or term in DIRECT.get(strong, ()))
                     and not term.isdigit() and (term not in BE or strong == 1961))
            if valid and (strong not in SENSES or re.fullmatch(SENSES[strong], term.removesuffix("'s"))):
                candidates.append((counts[strong, term], len(ids)))
            ids.append(0)
        # If several English words translate a single source word, mark only a
        # unique, recurring match. Equal candidates remain unmarked.
        candidates.sort(reverse=True)
        if len(candidates) == 1 or (candidates and candidates[0][0] > candidates[1][0]):
            ids[candidates[0][1]] = strong
    target = [s.lower() for s in tokens(verse)]
    if target == source_words:
        return ids
    result = [0] * len(target)
    for i, j, length in SequenceMatcher(None, source_words, target, autojunk=False).get_matching_blocks():
        if length >= 2:
            result[j:j+length] = ids[i:i+length]
    return result


def unique(keys):
    return next(iter(keys)) if len(keys) == 1 else 0


def other_english(verse, bsb, ids, candidates, english):
    # Only use a word if the source text unambiguously associates it with one lemma.
    lookup = defaultdict(set)
    for token, n in zip(tokens(bsb), ids, strict=True):
        lookup[token].add(n)
    result = []
    for token in tokens(verse):
        # Preserve the distinction between LORD (the name) and Lord (a title).
        base = token.removesuffix("'s")
        keys = lookup.get(token) or lookup.get(base)
        if not keys:
            aliases = english.get(base, ()) or english.get(base.lower(), ())
            keys = candidates.intersection(aliases)
        result.append(unique(keys))
    return result


def bulgarian_index(verse, candidates, bulgarian):
    result = []
    previous = ""
    for token in tokens(verse):
        word = token.lower()
        matches = candidates.intersection(bulgarian.get(word, ()))
        # In e.g. Psalm 22:2, "ме води" is a verb and "тихи води" a noun.
        if word == "води":
            if previous in {"ме", "те", "го", "я", "ни", "ви", "ги"}:
                matches.discard(4325)
            elif 4325 in matches and len(matches) > 1:
                matches = {4325} if previous == "тихи" else set()
        result.append(unique(matches))
        previous = word
    return result


def bg_reference(code, chapter, verse, book, bsb):
    # The Synodal Psalter numbers some superscriptions and splits/joins certain Psalms.
    # Skip split and merged Psalms rather than mapping by approximate verse number.
    if code == "PSA":
        if chapter in (9, 113, 114, 115, 146, 147, 151):
            return None
        src = chapter + (1 if 10 <= chapter <= 112 or 116 <= chapter <= 145 else 0)
        offset = len(book[chapter-1]["verses"]) - len(bsb[src-1]["verses"])
        if offset not in (0, 1, 2) or verse <= offset:
            return None
        return src, verse - offset
    if chapter > len(bsb) or len(book[chapter-1]["verses"]) != len(bsb[chapter-1]["verses"]):
        return None
    return chapter, verse


def collect():
    current = None
    blocks = defaultdict(list)
    names = dict(zip(NAMES, CODES))
    names["Psalm"] = "PSA"
    with source(TABLE, "bsb_tables.tsv").open(encoding="utf-8-sig") as file:
        next(file)
        for line in file:
            r = line.rstrip("\r\n").split("\t")
            if r[4] == "Greek":
                break
            if r[12]:
                name, address = r[12].rsplit(" ", 1)
                code = names[name]
                if current and current != code:
                    yield current, blocks
                    blocks = defaultdict(list)
                current = code
                ref = tuple(map(int, address.split(":")))
            if r[18].strip() and r[18].strip() != "-":
                strong = int(r[10]) if r[4] == "Hebrew" and r[10].isdigit() else 0
                blocks[ref].append((r[18], strong))
    yield current, blocks


def main(check):
    terms, bg, english = vocabulary()
    used = Counter()
    matched = Counter()
    codes = []
    for code, blocks in collect():
        codes.append(code)
        counts = Counter((strong, token.lower()) for phrases in blocks.values()
                         for phrase, strong in phrases for token in tokens(phrase))
        bsb = json.loads((DATA / "BSB" / (code + ".json")).read_bytes())
        indexes = {}
        # A Hebrew word may be present even when an English rendering omits
        # it. Allow curated matches from the source verse. For words with
        # multiple senses, still require a matching BSB translation.
        sources = {key: {n for _, n in phrases if n in terms and n not in SENSES}
                   for key, phrases in blocks.items()}
        for edition in ("BSB", "WEB", "ASV", "BG"):
            book = json.loads((DATA / edition / (code + ".json")).read_bytes())
            output = []
            for c, chapter in enumerate(book, 1):
                rows = []
                for v, verse in enumerate(chapter["verses"], 1):
                    ids = []
                    if edition == "BSB":
                        ids = english_index(verse, blocks[c, v], terms, counts)
                        indexes[c, v] = ids.copy()
                        sources.setdefault((c, v), set()).update(ids)
                    elif edition == "BG":
                        key = bg_reference(code, c, v, book, bsb)
                        ids = bulgarian_index(verse, sources.get(key, set()), bg)
                    elif (c, v) in indexes:
                        ids = other_english(verse, bsb[c-1]["verses"][v-1], indexes[c, v],
                                            sources[c, v], english)
                    while ids and not ids[-1]:
                        ids.pop()
                    used.update(ids)
                    matched[edition] += sum(bool(n) for n in ids)
                    rows.append(ids)
                output.append(rows)
            write(OUT / edition / (code + ".json"), output, check)
    assert codes == CODES[:39]
    used.pop(0, None)
    write(OUT / "terms.json", {n:terms[n] for n in sorted(used)}, check)
    print(len(used), "Hebrew entries.", dict(matched))


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    main(parser.parse_args().check)
