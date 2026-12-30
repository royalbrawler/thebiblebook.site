# Holy Bible · Библия

Read in English or Bulgarian, compare translations, search and save verses. Chapters load as you scroll. Hover over or tap a linked Old Testament word to see its Hebrew meaning.

## Editions

- [Berean Standard Bible](https://ebible.org/engbsb/copyright.htm) (BSB) is the default English edition and the source for Hebrew word links.
- [World English Bible](https://ebible.org/engwebu/copyright.htm) (WEB) includes additional Orthodox books in English.
- [American Standard Version](https://ebible.org/eng-asv/copyright.htm) (ASV) uses English from 1901.
- [Библия — Синодално издание](https://chitanka.info/book/1435-biblija-star-zavet) (BG) includes all 77 books of the Bulgarian Orthodox Bible.

## Run locally

The static site is in `docs/` (28.1 MB). It loads books as needed and requires no build or API key.

```sh
python -m http.server 4173 --bind 127.0.0.1 --directory docs
```

Open [Genesis 1](http://127.0.0.1:4173/#BSB/genesis/1) or [Битие 1](http://127.0.0.1:4173/#BG/genesis/1).

## Hebrew word guide

Word links use the [Berean translation tables](https://berean.bible/downloads.htm) and [selected English and Bulgarian word forms](scripts/hebrew-glosses.txt). Matching is automated and coverage is partial. The dictionary adapts [TBESH](https://stepbible.github.io/STEPBible-Data/) by Tyndale House and [STEP Bible](https://www.stepbible.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with simplified transliterations, edited definitions and added Bulgarian meanings.
