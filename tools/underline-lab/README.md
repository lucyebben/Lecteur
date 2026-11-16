# Underline lab

Tools for measuring and tuning underline detection **outside the app**, with numbers instead of eyeballing.
They run the app's own code (`src/pipeline/…`) in Node, so what you measure here is what the app does.

Why outside the app? Each experiment takes seconds instead of minutes of clicking, and you can try a setting
without touching the code. Everything here was used to build milestone 4; see "How the detector got here"
in `docs/PLAN.md` §3.7.

## Setup

You need Node (already required by the app) and Python 3 with two packages:

```bash
pip install numpy pillow
```

Pick a scratch folder outside the repo for the generated files (they're large), e.g. `/tmp/lab`.

## The steps

```bash
python3 tools/underline-lab/make_pages.py /tmp/lab
```

Generates 6 synthetic phone photos of pencil-underlined French pages, plus `pageN.truth.json` with exactly
where every underline and every word's baseline is. Same pages every time (fixed random seeds).

```bash
python3 tools/underline-lab/to_gray.py /tmp/lab
```

Converts each photo to the raw grayscale the detector reads.

```bash
node tools/underline-lab/prepare_pages.mjs /tmp/lab
```

Runs OCR on each page once (about 3 s per page) and caches the results.

```bash
node tools/underline-lab/score_strokes.mjs /tmp/lab
```

Runs underline detection on every page and scores it, in under a second per page. Add `-v` to list every
miss and false alarm. To try different settings without editing code, pass them as JSON:

```bash
node tools/underline-lab/score_strokes.mjs /tmp/lab '{"inkDarkness":0.1,"minStrokeLength":1.2}'
```

```bash
python3 tools/underline-lab/score_baselines.py /tmp/lab
```

Scores the per-word baselines from OCR (underline detection depends on them).

If you change `src/pipeline/ocr/convertTesseractOutput.ts`, re-convert from the cached OCR output (fast)
instead of running OCR again:

```bash
node tools/underline-lab/convert_words.mjs /tmp/lab
```

## Seeing what the detector sees

```bash
node tools/underline-lab/show_steps.mjs /tmp/lab page3 500 620 1130 720
```

```bash
python3 tools/underline-lab/show_steps.py /tmp/lab
```

Saves `/tmp/lab/steps.png` for the given rectangle of a page (x0 y0 x1 y1, in app pixels): the photo, the
ink left after blanking the letters, and the long strokes found. Green = true underline, red = detected.

## Current results (milestone 4)

| | |
|---|---|
| Underlines found | 59 of 63 (94%) |
| False alarms | 99, mostly short pieces at the baseline (filtered out in milestone 5) |
| Baselines, underlined words | median error 1.8 px, 90% within 3.1 px |
| Speed | ~0.3 s per page |

## Real photos

The scorers work on any folder of `pageN.jpg` + `pageN.truth.json`. Real photos need to be app-sized first
(long side 3200 px), and hand-made truth files. For real photos, a simpler word-level truth format
("these phrases were underlined") is planned for milestone 5.
