# Real test photos

Phone photos of real pages, underlined in gray pencil, with a hand-made list of what's underlined on each.
These are the reference for tuning underline detection; the synthetic pages from `make_pages.py` are a
second check.

The photos are **not in git** (they're pages of a published book). To use these truth files, put the photos
in this folder under these names:

| File | Page | Underlined words |
|---|---|---|
| `page0.jpg` | p. 39 | 18 |
| `page1.jpg` | p. 37 | 4 |
| `page2.jpg` | p. 36 | 23 |

They must be the size the app stores (these were 1512 × 2016, under the 3200 px cap, so used as-is).

## Truth format: `pageN.words-truth.json`

```json
{ "notes": "…", "underlined": [ { "text": "faubourg", "x0": 457, "x1": 631, "baseline": 254 }, … ] }
```

One entry per underlined word: its text, left and right edge, and baseline, in photo pixels. Read off the photo
(or from the OCR output, `pageN.words.json`, when OCR got the word right). A phrase is just several entries.

## Running

```bash
python3 tools/underline-lab/to_gray.py tools/underline-lab/real-photos
```

```bash
node tools/underline-lab/prepare_pages.mjs tools/underline-lab/real-photos
```

```bash
node tools/underline-lab/score_words.mjs tools/underline-lab/real-photos -v
```

```bash
node tools/underline-lab/score_phrases.mjs tools/underline-lab/real-photos -v
```

## Adding more photos

Name them `page3.jpg`, `page4.jpg`, …, write a `pageN.words-truth.json` for each, and rerun the three steps.
More photos — different lighting, books, and pencil pressure — make the numbers far more trustworthy than three.
