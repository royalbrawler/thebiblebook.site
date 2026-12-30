# Holy Bible · Библия

[Read the Bible](https://thebiblebook.site/) in English, Bulgarian or New Testament Greek. Chapters load as you scroll, and the site returns to the verse where you stopped. Hover over a linked word or tap it to see its Hebrew or Greek meaning. The line above the text is the whole Bible, book by book, and shows how far you are. Bookmarks, history and your place stay in your browser.

## Editions

- [Berean Standard Bible](https://ebible.org/engbsb/copyright.htm) (BSB) is the default English edition and the source for Hebrew and Greek word links.
- [World English Bible](https://ebible.org/engwebu/copyright.htm) (WEB) includes additional Orthodox books in English.
- [American Standard Version](https://ebible.org/eng-asv/copyright.htm) (ASV) uses English from 1901.
- [Библия — Синодално издание](https://chitanka.info/book/1435-biblija-star-zavet) (BG) includes all 77 books of the Bulgarian Orthodox Bible.
- [Greek New Testament](https://berean.bible/downloads.htm) (GRK) follows the Greek text and verse numbering of the Berean tables, without punctuation.

## Run locally

GitHub Pages publishes `main` → `/docs` (32.6 MB). Books load on demand. No build or API key is needed.

```sh
python -m http.server 4173 --bind 127.0.0.1 --directory docs
```

Open [Genesis 1](http://127.0.0.1:4173/#BSB/genesis/1) or [Битие 1](http://127.0.0.1:4173/#BG/genesis/1).

Run `python scripts/test_reader.py` with Python 3.10+ and Playwright Chromium to check the data and reader.

## Sources

Word links use the [Berean tables](https://berean.bible/downloads.htm). English and Bulgarian matching is automated and partial. Psalm comparisons account for [Orthodox numbering](https://www.oca.org/liturgics/outlines/septuagint-numbering-psalms). Other books are paired by number.

Dictionary forms and short definitions adapt [TBESH and TBESG](https://stepbible.github.io/STEPBible-Data/) by Tyndale House and [STEP Bible](https://www.stepbible.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with simplified transliterations, edited definitions and added Bulgarian meanings.

To regenerate the data, run `python scripts/import_bibles.py`, then `python scripts/import_hebrew.py` and `python scripts/import_greek.py`. Add `--check` to compare without rewriting.
