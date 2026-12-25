# Lecteur — Architecture & Implementation Plan

> Status: **all 8 milestones done** — online at https://lectrice.vercel.app. This doc is the living plan. When we make a decision, it goes in the
> [Decision log](#9-decision-log) at the bottom so we can always see *why* things are the way they are.

---

## 1. The big picture

Lecteur turns a photo of a book page into a list of the words you underlined, plus their English translations.
Everything except translation happens inside your browser.

```
 ┌──────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌─────────────┐
 │  Photo   │──▶│  Preprocess  │──▶│     OCR      │──▶│   Matching   │──▶│ Translation │
 │ (upload) │   │ rotate/scale │   │ Tesseract.js │   │ words ↔ lines│   │  (online)   │
 └──────────┘   └──────┬───────┘   └──────────────┘   │  → phrases   │   └──────┬──────┘
                       │           ┌──────────────┐   │  + context   │          │
                       └──────────▶│  Underline   │──▶│              │          │
                                   │  detection   │   └──────┬───────┘          │
                                   └──────────────┘          │                  │
                                                             ▼                  ▼
                                              ┌─────────────────────────────────────┐
                                              │   IndexedDB (Dexie): photos, OCR    │
                                              │   JSON, phrases, translation cache  │
                                              └─────────────────────────────────────┘
```

The important idea: **OCR and underline detection are two independent measurements of the same photo.**
OCR answers *"what words are here, and where?"* Underline detection answers *"where are the pen strokes?"*
Neither one alone knows what you marked. The **matching** step overlaps the two geometrically (this word box
has a line just below it → it's underlined) and that's where the real work is.

---

## 2. Key architectural decisions (proposed)

Each of these is a recommendation, not a done deal. The alternatives are listed so you can push back.

### 2.1 OCR: Tesseract.js, self-hosted
- **Use** Tesseract.js (Tesseract compiled to WebAssembly — a binary format that lets C/C++ code run in the
  browser at near-native speed, *as opposed to* being rewritten in JavaScript).
- **Self-host** the three pieces it needs — the worker script, the WASM core, and `fra.traineddata` (the French
  language model) — in our own `public/` folder, rather than letting Tesseract.js fetch them from a CDN
  (a third-party file server) on first use. Same-origin files are much easier for our service worker to cache
  reliably, which is what makes offline OCR work.
- Tesseract.js already runs in a **Web Worker** (a background thread), so the UI won't freeze during the
  5–20 seconds a full page might take.
- **Alternative considered:** cloud OCR (Google Vision, etc.) is more accurate on photos, but violates the
  local-first requirement. Newer in-browser ML OCR models exist but are heavier and less mature for French.

### 2.2 Computer vision: hand-written TypeScript first, OpenCV.js only if needed
- The operations underline detection needs are few: grayscale, adaptive threshold, a horizontal
  "morphological opening" (explained in §3), and connected-components. That's roughly 200–300 lines of
  readable TypeScript working on a `Uint8Array` of pixels.
- **The alternative** is OpenCV.js: hugely capable, but ~8–10 MB to download and cache, and its API requires
  manual memory management (every image object must be `.delete()`d by hand or it leaks). For our narrow needs
  that's a lot of weight and footguns.
- We'll **revisit** this if we end up needing perspective correction or page dewarping (straightening the curve
  near the book's spine), where OpenCV would genuinely save us time.
- CV code also runs in a Web Worker.

### 2.3 Storage: Dexie.js over IndexedDB
- IndexedDB is the browser's built-in database, but its raw API is notoriously clunky (callbacks, manual
  transactions). Dexie is a thin wrapper that gives us promises, schema versioning, and — via
  `dexie-react-hooks` — a `useLiveQuery()` hook that re-renders React components automatically when data changes.
  That hook means **we don't need a separate state library** (like Redux) at all.
- Images are stored as **Blobs** (raw binary), *as opposed to* base64 strings, which are ~33% larger.
- We also store a small **thumbnail** per page so the library grid doesn't decode 12-megapixel photos.
- We'll call `navigator.storage.persist()` to ask the browser not to auto-delete our data under storage pressure.

### 2.4 Translation: a tiny serverless proxy (the one non-local piece)
- **The problem:** any API key shipped inside a browser app is visible to anyone who opens DevTools.
  Also, DeepL (the strongest French→English option) deliberately blocks direct browser requests.
- **Proposal:** one Vercel serverless function, `api/translate.ts`, ~30 lines. The browser sends it
  `{ phrase, context }`; it adds the secret key and forwards to the translation provider.
  Only selected phrases (plus a sentence of context) ever leave your machine — never photos.
- Translation is hidden behind a `TranslationProvider` interface, so swapping providers is a one-file change.
- **Provider options:**

  | Provider | Quality (FR→EN) | Free tier | Notes |
  |---|---|---|---|
  | DeepL | Excellent | 500k chars/month | Has a `context` parameter — translates the phrase *as used in that sentence* |
  | Google Cloud Translate | Very good | Limited free credit | Needs a Google Cloud project |
  | An LLM (e.g. Claude) | Excellent + can explain | Paid per use | Can return the dictionary form ("s'était évanouie" → *s'évanouir*, to faint) and notes |
  | MyMemory / LibreTranslate | Fair | Free / self-host | No key needed, works from browser, weaker quality |

- Results are cached in IndexedDB keyed by `(normalized phrase, context hash, provider)` so nothing is ever
  translated twice and everything stays readable offline.

### 2.5 PWA: `vite-plugin-pwa` (Workbox under the hood)
- A service worker (a script the browser runs *between* your app and the network, able to answer requests from a
  local cache) needs a list of every file to pre-cache. Vite gives built files hashed names like
  `index-a8f3c1.js` that change every build, so writing that list by hand is error-prone.
  `vite-plugin-pwa` generates it automatically. One extra dev dependency, a lot of avoided bugs.

### 2.6 Smaller choices
- **Routing:** React Router — so each page has a real URL and the browser back button works.
- **Styling:** CSS Modules (built into Vite, zero dependencies), *as opposed to* Tailwind or a component library.
- **Testing:** Vitest for unit tests. The matching/phrase-grouping logic will be pure functions
  (data in → data out, no browser APIs) specifically so it's easy to test.

---

## 3. Underline detection — the hard part

### 3.1 Why it's hard
- **Photos aren't scans.** Uneven lighting, shadows near the spine, slight rotation, and page curvature.
- **Underlines touch letters.** Descenders (the tails on g, p, q, y) sit right where underlines go. A naïve
  "is there ink below this word?" check will think every word with a *p* is underlined.
- **Hand-drawn lines** wobble, slope, break in the middle, and overshoot the word.
- **Underlines can hurt OCR.** A pen line running through descenders can make Tesseract misread or merge words.

### 3.2 Proposed approach (a hybrid)
1. **Normalize the image:** apply phone EXIF rotation, downscale to ~2500 px on the long side (a 12 MP photo
   is overkill and slow).
2. **Adaptive threshold:** convert to black/white using a *local* brightness threshold per neighborhood,
   *as opposed to* one global cutoff, which fails when one side of the page is in shadow.
3. **Find long horizontal strokes:** a horizontal *morphological opening* — a filter that erases any dark shape
   that can't contain a wide, flat rectangle. Letters are tall and narrow, so they vanish; underlines are long and
   flat, so they survive. The result is a "line mask."
4. **Match to OCR words (word-centric check):** for each OCR word box, look in a thin band just below its
   baseline and measure **coverage** — what fraction of the word's width has line-mask pixels in that band.
   Underlined words score ~70–100%; a descender alone scores far lower.
5. **Group into phrases:** adjacent underlined words on the same line whose underline is *continuous across the
   space between them* form one phrase. Two separate pen strokes = two phrases. A phrase ending at the end of a
   line merges with an underlined first word on the next line (and hyphenated breaks like
   *inté-* / *ressant* rejoin).
6. **Context:** grab ~6 OCR words before and after each phrase, plus the full sentence.

**Optional experiment:** because the line mask doesn't depend on OCR, we can compute it *first*, paint those
pixels white, and run OCR on the cleaned image. That might fix the "underlines hurt OCR" problem. We'll measure
both orders.

### 3.3 The single biggest variable: what you underline with
- **Colored pen (red, blue, green):** detection becomes dramatically easier — select pixels by hue
  (color) instead of darkness, and printed black text simply disappears from the mask. It also lets us cleanly
  remove the ink before OCR.
- **Black pen:** workable via the morphology approach above, but less robust.
- **Pencil:** the hardest — faint, low contrast, close to gray print.

### 3.4 How we'll know it works
- A folder of **real photos** of your pages in `tests/fixtures/`, each paired with a hand-written JSON file of
  what you actually underlined (the "ground truth").
- A test script reports **precision** (of the phrases we found, how many were really underlined?) and
  **recall** (of the phrases you underlined, how many did we find?). Every tweak to the algorithm gets judged by
  those two numbers, *as opposed to* eyeballing one photo.
- A **debug overlay** in the UI that draws OCR boxes, the line mask, and coverage scores on the photo.

### 3.5 Safety net: manual selection
Detection will never be 100%. The page view will let you **tap any OCR word to toggle it** into/out of a phrase.
That makes the app useful even on photos where detection struggles, and it's cheap to build because the OCR word
boxes already exist.

### 3.6 Findings from milestone 3 (OCR on a synthetic test photo)
Measured on a generated phone-style photo: French book text, 1.8° tilt, a curve near the spine, uneven
lighting, blur, grain, and 8 words underlined with wobbly gray pencil.
- **OCR accuracy: 98.2%** of words exactly right; **all 8 underlined words read correctly.** Pencil underlines
  don't seem to hurt Tesseract, so the "erase underlines before OCR" experiment (§3.2) isn't urgent.
- **Tesseract sometimes includes the pencil line in an underlined word's box.** So a word's box bottom is *not*
  a reliable baseline exactly on the words we care about. (Flip side: a box that pokes below its neighbours'
  baseline is itself a hint that the word is underlined.)
- **Tesseract's per-line baseline is a straight line**, which drifts off on curved lines. We estimate each word's
  baseline from nearby words instead (see `convertTesseractOutput.ts`). Error vs. the true baseline: median
  1.7 px, 90% within 4 px, worst ~13 px (word height ≈ 32 px). The worst cases are words at the start of a line
  right at the spine, where the word itself is tilted. **Milestone 4 should search for pencil in a band that
  tolerates ~±10 px**, or refine the baseline from the actual ink.

### 3.7 How the detector got here (milestone 4)
Measured on 6 synthetic phone photos (63 underlines; see `tools/underline-lab/`). Varied: typeface, tilt,
spine curve, lighting, blur, grain, pencil darkness (some very faint), thickness, gap, wobble, broken strokes.

**Result: 59 of 63 underlines found (94%), ~0.3 s per page.** 99 false alarms remain, almost all short
pieces sitting at the baseline (a row of serif feet). Milestone 5 removes them by requiring a stroke to
cover most of a word's width.

What the measurements changed, in order:
1. **"Keep long horizontal ink" alone: 86% found, 870 false alarms.** Blur fuses neighbouring letters, so rows
   through the middle of a word look like long strokes.
2. **Blank out the letters using OCR boxes** (everything above each word's baseline): false alarms dropped
   to ~100–200. This made the detector depend on good baselines.
3. **Baselines were worst on underlined words** — Tesseract stretches a word's box to include pencil under it
   (or above it, from the previous line). `convertTesseractOutput.ts` now estimates each baseline twice
   (from the box top and from the bottom) and, when they disagree, keeps the one that fits the neighbouring
   words. Error on underlined words: 90% within 2.9 px (was 6.7).
4. **Remove letter parts that poke below the baseline** (serif feet, tails, commas): narrow ink blobs touching
   a letter body. An underline touching the letters forms a *long* blob, so it survives.
5. **Ink cutoff lowered to 12% darker than paper** to catch faint pencil: 84% → 94% found.
6. **Tried and dropped:** bridging small gaps along a stroke (it mostly chained letter fragments together:
   +100 false alarms for no gain).
7. **Shape checks:** strokes steeper than ~7° or much taller than a line are dropped. This removed diagonal
   "strokes" that came from two em dashes on consecutive lines merging into one blob. A bug here (the line fit
   was weighted wrongly and gave wild slopes) briefly cut recall to 60%; the scorer caught it immediately.

**Still missed (4 of 63):** very faint *and* thin strokes, and one broken stroke drawn touching the letters.
**Caveat:** all of this is on synthetic photos. Real pencil on real paper will differ; the settings in
`DEFAULT_SETTINGS` are the knobs to re-tune once real test photos exist.

### 3.8 Retuning on real photos (2026-11-19)
Three real phone photos of pencil-underlined pages (*La Peste*, pp. 36, 37, 39; 45 underlined words), scored word
by word with `tools/underline-lab/score_words.mjs`. The photos aren't in git; their truth files are, in
`tools/underline-lab/real-photos/`.

| | Underlined words found | Wrong words | False strokes |
|---|---|---|---|
| Milestone 4 detector, real photos | 35 of 45 (78%) | 22 | 143 of 175 |
| Retuned, real photos | 44 of 45 (98%) | 1 | 24 of 58 |
| **+ length in character widths**, real photos | **44 of 45 (98%)** | **0** | **5 of 37** |
| Same, real photos enlarged to app size (2400 × 3200) | 43 of 45 (96%) | 1 | 5 of 37 |
| Same, synthetic set | 48 of 63 underlines (76%, was 94%) | — | 0 (was 99) |

What real photos taught us, in the order the fixes were made:
1. **Real pencil sits well below the text** (a quarter to half a line height) and is a smooth curve, not a jittery
   straight line like the synthetic pencil.
2. **Tesseract's boxes are often wrong on real photos**: stretched upward over the previous line's underline,
   covering two lines near the spine, stopping a letter short, or missing words entirely. Blanking letters from
   the top of OCR's box erased underlines. Fix: blank from the baseline up by a letter's height instead.
3. **Tesseract reads some pencil lines as "words"** (e.g. "08", 22% confidence). Low-confidence words with few
   letters are no longer used for blanking.
4. **Baselines are now measured from the ink**, not OCR's boxes: along every printed line, short pieces find the
   bottom edge of the dense lowercase band. Each spot takes a vote from nearby pieces that leans upward, because
   underlined pieces vote too low. The blanking then covers whole lines, including words OCR missed and dashes.
5. **Only the page's own column** is searched, found from where OCR's words cluster. That ignores the facing page
   and margin marks (arrows, ticks).
6. **Final check — evenness.** Remaining false strokes were slivers along letter bottoms whose darkness flickers;
   real pencil is steady. Strokes with evenness below 0.5 are dropped.
7. **Final check — length, in character widths** (your suggestion). Measured: every false stroke was 1.8–3.7
   characters long; real underline strokes had a median of 7.6, and the only short ones were *fragments* of longer
   underlines. So broken strokes are first rejoined across gaps of up to 2.5 characters (less than a short word
   plus its spaces, so separate underlines stay separate), then strokes shorter than 3 characters are dropped.
   Character width is measured per page from OCR's words, so it works at any photo distance.
8. **Tried and rejected:** a sloped line fitted through the baseline votes (followed the bad votes), stopping the
   blanking a little above the baseline (recovers touching underlines but adds ~70 wrong words), a minimum stroke
   thickness (in pixels, so resolution-dependent, and it cuts thin pencil), a longer minimum stroke length
   (loses short underlined words).

**Known limits.** A pencil line drawn *touching* the letters can't be told apart from the bottoms of the letters
(that's most of the synthetic misses; none of the real underlines touch). About five stray strokes remain across the three pages; none
covers enough of a word to make it look underlined. The synthetic set loses some single short words (*et*, *les*)
to the length check; a 3.5-character minimum would remove the last strays on the real photos at the cost of
3-letter words. **Three pages is a small sample**: more real photos would make these numbers trustworthy.

### 3.9 From strokes to phrases (milestone 5)
`src/pipeline/match/findUnderlinedPhrases.ts`, pure functions:
1. **Underlined words:** a word is underlined if pencil strokes lie under at least half its width, in the band
   from 0.15 × text height above its baseline to 0.9 below. (More room above let a stray mark through the bottom
   of "Les" count; 0.15 removes it without losing anything.) OCR junk "words" are ignored.
2. **Phrases:** neighbouring underlined words join when the pencil continues across the space between them; two
   separate strokes stay two phrases. A phrase reaching the end of a line continues onto an underlined first word
   of the next line ("allées / fleuries").
3. **Text:** words hyphenated across a line break are rejoined ("sai-" + "gnaient," → "saignaient"), only when
   the next line starts lowercase (so an OCR'd "estompées-" + "Oui" stays apart). Edge punctuation is trimmed.
4. **Facing page:** OCR can put fragments of the facing page on the same line as this page's words, past the
   spine. Each line's *main run* of words (split at gaps over 4 × text height) defines "first/last word of a
   line", and fragments are skipped for grouping and for the 6 words of context either side.

| Whole chain (detection + matching) | Underlined words found | Wrong words | Phrases |
|---|---|---|---|
| Real photos | 44 of 45 (98%) | 0 | 31 |
| Real photos at app size (2400 × 3200) | 43 of 45 (96%) | 1 | 32 |
| Synthetic pages | 92 of 120 (77%) | 2 | 51 |

Every phrase on the real photos matches what was underlined, except where OCR garbled the word itself
("regonflait" read as "on ait."): the phrase is there and highlighted, but its text needs a quick edit.
Running "Find underlines" again replaces only automatically found phrases (after asking); hand-added ones are kept.

## 3b. Translation (milestone 6)

- **Path:** app → `/api/translate` (our serverless function, holds the key) → DeepL → back. Only phrases and a few
  words of context are sent; never photos. The function refuses requests from other websites and caps request size,
  so a stranger can't drain the DeepL quota through it (a password check is planned for deployment, milestone 8).
- **Fast by design:** all of a page's phrases go in ONE DeepL request (DeepL takes up to 50 texts per call), with each
  phrase's sentence fragment as DeepL's `context` (guides the meaning; not translated, not charged). The request
  starts the moment phrases are found, in parallel with saving them, and the UI never waits: translations drop into
  the phrase cards as they arrive. A wake-up call when OCR starts means the function is already running (no cold
  start) by the time phrases are ready.
- **Cache:** every translation is kept on the device, keyed by phrase + context, so re-running detection or
  revisiting a page never goes back to DeepL, and translations are readable offline.
- **Measured against a fake DeepL** (250 ms per request, about DeepL's typical speed): translations appear ~0.25 s
  after the phrases; re-running from the cache takes ~40 ms. Real DeepL timing is shown by Reglos → Test translation.

## 3c. Online (milestone 7)
- **Vercel** builds the app from GitHub (`npm run build`) on every push to `main` and serves `dist/`; it runs
  `api/translate.ts` as a serverless function. `vercel.json` answers any address that isn't a file or `/api/…` with
  the app (so `/pages/…` links and refreshes work), and sets caching for the built files and Tesseract's files.
- **Translation password:** once online, anyone who finds the address could call the function. With `APP_PASSWORD`
  set on Vercel, requests must carry it (header `X-Lecteur-Password`, typed once per device in Reglos and kept in that
  browser). Compared in constant time. Unset locally, so `npm run dev` needs no password.
- **Home screen:** a web app manifest + icons + Apple tags, so "Add to Home Screen" gives a full-screen app with its
  own icon. On iPhone that also protects the app's data from Safari's 7-day cleanup. Offline use needs the service
  worker in milestone 8.
- **Data stays per device and per address:** a library built at `localhost:5173` is not visible at the Vercel
  address (each website has its own storage). Export/import (milestone 8) will move libraries between them.
- Tested with `npm run preview` (the finished build, as Vercel serves it): password refused/accepted, deep links,
  manifest and icons, and the full photo → OCR → underlines → translation flow.

## 3d. Offline and backups (milestone 8)
- **Service worker** generated by `vite-plugin-pwa` (configured in `vite.config.ts`). The app's own files (~430 KB)
  are saved on first visit and refreshed automatically after each deploy. Tesseract's files are saved "cache first"
  when first loaded: each device needs only one of the three engine builds (~4.6 MB with the French data, instead of
  ~12 MB for all three). Soon after the app first opens online, `prepareOcrForOffline()` starts the OCR engine once in
  the background, so OCR works offline even before it's first used. Tesseract's thread is started from its file's
  address (not an in-memory copy) so its downloads reliably go through the service worker on Safari.
- **Translation offline:** phrases stay untranslated; when the app opens or the device comes back online,
  `translateAllPending()` translates them (one request; nothing sent if none are pending).
- **Backups** (`src/db/backup.ts`): one JSON file with every table, photos as data URLs (~⅓ bigger than the photos).
  Import only adds pages that aren't on the device yet, so it never overwrites edits and can be repeated safely.
  Very large libraries (hundreds of pages) would make a large file held in memory at once; fine for now.
- **Tested offline in the built app** (Chromium): app opens with the network cut; upload → OCR → underlines all work;
  12 phrases translate by themselves on reconnect; export → import into an empty browser profile restores the page,
  photo, phrases and translations; a second import skips the duplicate.

---

## 4. Data model

The live definitions are in `src/types/models.ts` (shapes) and `src/db/database.ts` (tables + indexes).
Below is the full picture, including fields later milestones will add.

```ts
Page        { id, title, createdAt, image: Blob, thumbnail: Blob,          // ✅ milestone 2
              width, height, status: 'new'|'text-recognized'|'phrases-found'|'translated' }

OcrResult   { pageId, engine, createdAt, words: OcrWord[] }              // ✅ milestone 3
              // raw output kept so we can re-run matching without re-running OCR
OcrWord     { id, text, confidence: 0–1, bbox:{x0,y0,x1,y1},              // ✅ milestone 3
              baseline,       // y of the line the letters sit on, at this word (see §3.6)
              lineIndex }     // which printed line, counted down the page

UnderlineResult { pageId, algorithm, createdAt, textHeight,               // ✅ milestone 4
              segments: { x0, y0, x1, y1, thickness, darkness, evenness }[] }   // pencil strokes only

PagePhoto   { pageId, image: Blob, thumbnail: Blob }                     // ✅ version 3: written once, never rewritten
              // (Safari invalidates in-use Blobs when their record is rewritten — see models.ts)

Phrase      { id, pageId, text,                 // "s'était évanouie"          ✅ milestone 5
              wordIds: string[],
              contextBefore: string, contextAfter: string,
              source: 'detected'|'manual',
              translation: string,              // '' = not translated yet       ✅ milestone 6
              createdAt }

CachedTranslation { key: text + context, text, translation, provider, createdAt }   // ✅ milestone 6
```

**Database tables (version 1):** `pages` (indexed by `createdAt`), `ocrResults` (keyed by `pageId`),
`phrases` (indexed by `pageId`, `createdAt`). **Version 2** adds `underlineResults` (keyed by `pageId`).
**Version 3** moves photos out of `pages` into `pagePhotos` (keyed by `pageId`). **Version 4** adds the
`translations` cache (keyed by phrase + context).
New tables or indexes get added as a new `db.version(n)`;
Dexie upgrades existing data in place.

**Stored image:** rotated upright (EXIF orientation baked in), long side capped at 3200 px, JPEG quality 0.9;
thumbnail 400 px, quality 0.75. The original file is not kept. See `src/pipeline/image/preparePhoto.ts`.

Storing `engine` / `algorithmVersion` lets us re-process old pages when the detector improves, without
re-uploading anything.

---

## 5. Project structure

Flat folders, one file per component, each component's styles in a `.module.css` file beside it.
Folders get added only when the milestone that needs them arrives.

```
lecteur/
├── index.html                     # the single HTML page; React takes over from here
├── src/
│   ├── main.tsx                   # entry point: starts React + the router
│   ├── App.tsx                    # routes: which URL shows which screen
│   ├── styles/global.css          # colors, fonts, button/input defaults
│   ├── types/models.ts            # Page, OcrResult, OcrWord, Phrase — the shared data shapes
│   ├── views/                     # one file per screen
│   │   ├── BiblioView.tsx         #   "/"               grid of pages + Add page
│   │   ├── PageView.tsx           #   "/pages/:pageId"  photo + overlay + phrases (the workspace)
│   │   ├── VocabView.tsx          #   "/vocabulary"     every phrase, searchable
│   │   ├── ReglosView.tsx         #   "/settings"       translation, storage, backup, sample pages
│   │   └── NotFoundView.tsx
│   ├── components/                # pieces the screens are built from
│   │   ├── AppLayout.tsx          #   header + nav (bottom tabs on phone, top on iPad/desktop)
│   │   ├── UploadButton.tsx       #   pick/take photos → saved pages
│   │   ├── PageCard.tsx           #   one page in the library grid
│   │   ├── StatusBadge.tsx
│   │   ├── EditableTitle.tsx      #   page title + Rename
│   │   ├── PagePhoto.tsx          #   photo + SVG word-box overlay, tap-to-select
│   │   ├── ProcessingSteps.tsx    #   Read text → Find underlines → Translate
│   │   ├── PhraseList.tsx
│   │   └── PhraseCard.tsx         #   view/edit/delete one phrase
│   ├── db/                        # the local database (IndexedDB via Dexie)
│   │   ├── database.ts            #   tables + schema versions
│   │   ├── libraryHooks.ts        #   READ: usePages(), usePhrasesForPage()… (live-updating)
│   │   └── libraryActions.ts      #   WRITE: addPageFromPhoto(), deletePage(), savePhrase()…
│   ├── pipeline/                  # image/text processing — no React in here
│   │   ├── image/preparePhoto.ts  #   rotate upright, resize, make thumbnail
│   │   ├── ocr/
│   │   │   ├── recognizeText.ts   #   runs Tesseract (background thread, self-hosted files)
│   │   │   └── convertTesseractOutput.ts  # Tesseract's tree → our OcrWord list + baselines (pure)
│   │   ├── underline/
│   │   │   ├── detectUnderlines.ts       # the detector: pixels + words → pencil strokes (pure)
│   │   │   ├── underlineWorker.ts        # runs it on a background thread
│   │   │   └── findUnderlineStrokes.ts   # what the app calls
│   │   └── match/
│   │       └── findUnderlinedPhrases.ts  # strokes + words → underlined phrases (pure)
│   ├── samples/                   # opt-in sample pages ("Load sample pages" in Reglages)
│   │   ├── samplePages.ts         #   the three sample pages + addSamplePages()
│   │   └── drawSamplePage.ts      #   draws a fake page photo as SVG, with matching word boxes
│   └── utils/
│       ├── phraseHelpers.ts       #   build a Phrase (text + context) from OCR words
│       ├── useObjectUrl.ts        #   turn a stored Blob into an <img>-able URL (and clean it up)
│       ├── createId.ts
│       └── comingSoon.ts          #   placeholder for buttons from later milestones
├── tools/underline-lab/           # measure + tune detection outside the app (see its README)
├── scripts/copyTesseractFiles.mjs # copies Tesseract's engine + French data into public/tesseract/
├── public/tesseract/              # (generated, not in git) served by the app itself, never a CDN
└── docs/PLAN.md                   # this file
```

Milestone 6 added `api/translate.ts` (the DeepL function), `src/pipeline/translate/` (the app's side of it) and
`src/db/translationActions.ts` (cache, background translation). During `npm run dev`, a small plugin in
`vite.config.ts` serves `/api/translate` from the same file Vercel will run.

The rule of thumb: **`pipeline/` knows nothing about React, and `views/` knows nothing about pixels.**
And: **views read through `libraryHooks.ts` and write through `libraryActions.ts`**, never touching the
database directly, so rules like "deleting a page deletes its phrases" live in one place.

---

## 6. Milestones (revised)

Changes from your original list are marked **(changed)**.

| # | Milestone | You can test it by… |
|---|---|---|
| 1 | **UI skeleton** with mock data: Library, Page view (photo + clickable word overlay + phrase panel), Vocabulary, Settings; navigation and all buttons | clicking through every screen in `npm run dev` |
| 2 | Upload, image normalization + thumbnails, IndexedDB storage, real library | uploading photos, reloading, seeing them persist |
| 3 | Local OCR in a worker, self-hosted assets, OCR JSON stored; word-box overlay on the photo | seeing boxes drawn around every recognized word |
| 3½ | **(new) Underline feasibility spike** + fixture test set with ground truth | a precision/recall number on *your* photos |
| 4 | **(changed)** Underline detection producing line segments (geometry only) + debug overlay | seeing the detected lines drawn on the photo |
| 5 | **(changed)** Matching: words ↔ lines → phrases + ~6-word context, stored as JSON; manual tap-to-toggle | underlined phrases highlighted and listed |
| 6 | Translation proxy + provider + cache | phrases getting English translations, reloading offline and still seeing them |
| 7 | **(changed, done)** Online on Vercel: deploy config, translation password, home-screen name + icon | opening the app on your phone without `npm run dev` |
| 8 | **(changed, done)** Offline (service worker caching the app + Tesseract), **export/import backup**, auto-translate when back online | turning on airplane mode and running OCR; moving a library between devices |

**Why the 4/5 change:** in your original list, milestone 4 stores phrases and surrounding words — but
underline detection alone only sees pen strokes; it can't know *words* until it's combined with OCR. So
milestone 4 now produces just the lines, and milestone 5 does the combining. Same work, cleaner boundary.

**Why the 3½ spike:** if detection turns out to be unreliable on your real photos, we want to find out *before*
building polish on top of it — it may change how much the UI leans on manual selection.

**Why export/import:** with local-first, the browser *is* your only copy. Clearing site data or switching
computers would wipe your vocabulary. A JSON (+ images) export is cheap insurance.

---

## 7. Other risks worth knowing about

- **Safari storage eviction:** Safari deletes a website's stored data after 7 days of not visiting it, *unless*
  the site is installed to the home screen as a PWA. Another reason for export/import, and to install the app.
- **HEIC photos:** iPhones save photos as HEIC, which Chrome/Firefox can't decode. Uploading from an iPhone's
  own browser usually auto-converts to JPEG; AirDropping a HEIC file to a desktop and uploading it there won't.
  We'll detect and show a clear error (or add a converter later if it's a real problem).
- **Local dev with the serverless function:** `npm run dev` (Vite) doesn't run Vercel functions. In milestone 6
  we'll either use `vercel dev` or a Vite dev-server proxy — a small wrinkle, flagged now.
- **OCR accuracy on curved pages:** text near the spine curves. Tesseract handles mild curvature; heavy curvature
  might need dewarping (the one place OpenCV.js would earn its keep). Flat-ish photos help a lot.
- **First-load size:** Tesseract core + French data is several MB. Fine once cached, but the very first visit
  needs a connection.

---

## 8. Open questions

- None right now. (Earlier questions were answered on 2026-11-07; see the decision log.)

---

## 9. Decision log

| Date | Decision | Status |
|---|---|---|
| 2026-11-07 | Initial architecture proposed (this document) | Reviewed |
| 2026-11-07 | OCR: Tesseract.js, assets self-hosted | Approved |
| 2026-11-07 | Storage: Dexie.js over IndexedDB; `useLiveQuery` instead of a state library | Approved |
| 2026-11-07 | Translation: Option A — Vercel serverless proxy + DeepL, plain translation only (no dictionary forms, no LLM) | Approved |
| 2026-11-07 | Target devices: iPhone first (installed as a PWA), also iPad and desktop | Approved |
| 2026-11-07 | No grouping of pages by book; flat library | Approved |
| 2026-11-07 | Underlines are gray pencil; detection is shape-based, not color-based | Approved |
| 2026-11-07 | No dewarping; must tolerate slight curvature near the spine | Approved |
| 2026-11-07 | Milestone order kept (UI → storage → OCR); underline prototyping deferred until test photos exist | Approved |
| 2026-11-07 | UI: React Router for URLs, CSS Modules for styling, no UI component library | Done (milestone 1) |
| 2026-11-07 | Manual selection: tap a word to start a phrase, tap the next word to extend it | Done (milestone 1) |
| 2026-11-16 | Store only the prepared image (upright, ≤3200 px JPEG) + thumbnail, not the original file | Done (milestone 2) |
| 2026-11-16 | Sample pages are opt-in (button in Reglages), not loaded automatically | Done (milestone 2) |
| 2026-11-16 | Unsaved "+ Add phrase" drafts stay in memory until saved, so no blank phrases are left behind | Done (milestone 2) |
| 2026-11-16 | Picking one photo opens it; picking several stays in the library | Done (milestone 2) |
| 2026-11-16 | OCR: Tesseract.js 7, LSTM engine only, French `4.0.0_best_int` data (most accurate model, 0.7 MB) | Done (milestone 3) |
| 2026-11-16 | Tesseract files copied from node_modules into `public/tesseract/` before dev/build, not committed | Done (milestone 3) |
| 2026-11-16 | Tesseract.js loaded on demand (only when "Read text" is pressed); one worker reused per session | Done (milestone 3) |
| 2026-11-16 | OCR runs when you press "Read text", not automatically on upload (may automate in milestone 7) | Done (milestone 3) |
| 2026-11-16 | OCR "words" with no letters or digits (\|, —, specks) are discarded as noise | Done (milestone 3) |
| 2026-11-16 | Per-word baseline estimated from neighbouring words, not Tesseract's straight line (§3.6) | Done (milestone 3) |
| 2026-11-16 | No accents in UI words (Bibliotheque, Reglages) | Done |
| 2026-11-16 | Underline detection is hand-written TypeScript (no OpenCV), run in a Web Worker | Done (milestone 4) |
| 2026-11-16 | Detector uses OCR word boxes to blank out letters, so it runs after "Read text" | Done (milestone 4) |
| 2026-11-16 | Milestone 4 stores strokes only; matching strokes to words is milestone 5 | Done (milestone 4) |
| 2026-11-16 | Baselines: two estimates per word (from box top and bottom), neighbours break ties (§3.7) | Done (milestone 4) |
| 2026-11-16 | "Read text again" only while a page has no phrases; it clears that page's strokes | Done (milestone 4) |
| 2026-11-16 | Test tools live in `tools/underline-lab/`; generated photos are not committed | Done (milestone 4) |
| 2026-11-19 | Real photos (truth files only, not the photos) are the main reference for tuning detection | Done |
| 2026-11-19 | Detector measures baselines from the ink along whole lines; OCR boxes are only a starting point | Done |
| 2026-11-19 | Detector only searches the page's main text column (ignores facing page and margins) | Done |
| 2026-11-19 | Underline detection algorithm "long-strokes v2" (pages processed by v1 show the old strokes until re-run) | Done |
| 2026-11-19 | Stroke lengths measured in character widths: rejoin gaps ≤ 2.5 chars, drop strokes < 3 chars | Done |
| 2026-11-19 | Word underlined if pencil covers ≥ 50% of its width in the band under it; phrases split where the pencil breaks | Done (milestone 5) |
| 2026-11-19 | Hyphenated words rejoined in phrase text; facing-page fragments skipped for grouping and context | Done (milestone 5) |
| 2026-11-19 | Re-running "Find underlines" replaces detected phrases only (after confirming); hand-added phrases kept | Done (milestone 5) |
| 2026-12-17 | Photos stored in their own table, written once (fixes the Safari "?" image / reload bug) | Done |
| 2026-12-17 | Translation: one DeepL request per page with per-phrase context, started in parallel with saving | Done (milestone 6 prototype) |
| 2026-12-17 | Translations cached on the device by phrase + context; a translation never overwrites an edit | Done (milestone 6 prototype) |
| 2026-12-17 | Dev server serves /api/translate from the same file as Vercel (no `vercel dev` needed) | Done (milestone 6 prototype) |
| 2026-12-17 | Deploy before offline/export: milestone 7 = online on Vercel, milestone 8 = offline + export/import | Done (milestone 7) |
| 2026-12-17 | Translation function protected by an `APP_PASSWORD` (typed once per device in Reglos) | Done (milestone 7) |
| 2026-12-25 | Offline via vite-plugin-pwa; Tesseract files cached on first use (one engine build per device), prepared in the background | Done (milestone 8) |
| 2026-12-25 | Backups as one JSON file (photos as data URLs); import adds missing pages only | Done (milestone 8) |
| 2026-12-25 | Untranslated phrases translated automatically when the app opens or the device comes back online | Done (milestone 8) |
