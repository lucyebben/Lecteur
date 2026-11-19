// Scores underline detection on REAL photos, at the level of words.
//
// Real photos have no pixel-exact truth, so pageN.words-truth.json just lists the underlined words: their text,
// left/right edge and baseline, read off the photo (see real-photos.md). From that:
//
//   found          an underlined word counts as found if detected strokes lying in the band under it
//                  (from just above its baseline to 0.8 × text height below) cover at least half its width
//   false strokes  detected strokes that aren't (mostly) under an underlined word
//   wrong words    OCR words that are NOT underlined but would look underlined by the same rule — the mistakes
//                  that would end up in your phrase list
//
// Usage: node tools/underline-lab/score_words.mjs <folder> ['{"inkDarkness":0.1}'] [-v]
import { readdirSync, readFileSync } from 'node:fs';
const { detectUnderlines, DEFAULT_SETTINGS, lineY } = await import('../../src/pipeline/underline/detectUnderlines.ts');

const dir = process.argv[2];
const overrides = process.argv[3]?.startsWith('{') ? JSON.parse(process.argv[3]) : {};
const verbose = process.argv.includes('-v');
const settings = { ...DEFAULT_SETTINGS, ...overrides };

/** Fraction of [x0, x1] covered by strokes lying between `top` and `bottom` (as functions of x). */
function coverage(segments, x0, x1, top, bottom) {
  let covered = 0;
  for (let x = Math.ceil(x0); x < x1; x++) {
    if (segments.some((s) => s.x0 <= x && x <= s.x1 && lineY(s, x) >= top && lineY(s, x) <= bottom)) covered++;
  }
  return covered / Math.max(1, x1 - x0);
}

let found = 0;
let total = 0;
let falseStrokes = 0;
let allStrokes = 0;
let wrongWords = 0;
let milliseconds = 0;
const pages = readdirSync(dir).filter((f) => /^page\d+\.words-truth\.json$/.test(f)).map((f) => f.split('.')[0]).sort();

for (const name of pages) {
  const { width, height } = JSON.parse(readFileSync(`${dir}/${name}.size.json`, 'utf8'));
  const image = { width, height, data: new Uint8Array(readFileSync(`${dir}/${name}.gray`)) };
  const words = JSON.parse(readFileSync(`${dir}/${name}.words.json`, 'utf8'));
  const truth = JSON.parse(readFileSync(`${dir}/${name}.words-truth.json`, 'utf8')).underlined;

  const started = performance.now();
  const { segments, textHeight: T } = detectUnderlines(image, words, settings);
  milliseconds += performance.now() - started;
  const band = (baseline) => [baseline - 0.15 * T, baseline + 0.8 * T];

  for (const t of truth) {
    const [top, bottom] = band(t.baseline);
    const c = coverage(segments, t.x0, t.x1, top, bottom);
    total++;
    if (c >= 0.5) found++;
    else if (verbose) console.log(`  ${name} MISSED "${t.text}" (covered ${Math.round(c * 100)}%)`);
  }

  for (const s of segments) {
    allStrokes++;
    const length = s.x1 - s.x0;
    const underTruth = truth.some((t) => {
      const overlap = Math.min(s.x1, t.x1) - Math.max(s.x0, t.x0);
      const y = lineY(s, (Math.max(s.x0, t.x0) + Math.min(s.x1, t.x1)) / 2);
      const [top, bottom] = band(t.baseline);
      return overlap > 0.5 * Math.min(length, t.x1 - t.x0) && y >= top && y <= bottom;
    });
    if (!underTruth) {
      falseStrokes++;
      if (verbose) console.log(`  ${name} false stroke x ${Math.round(s.x0)}–${Math.round(s.x1)} y ${Math.round(lineY(s, (s.x0 + s.x1) / 2))}`);
    }
  }

  // Words that aren't underlined but would look it (judged with OCR's own baselines, as the app would).
  for (const w of words) {
    const isTruth = truth.some((t) => Math.abs(w.baseline - t.baseline) < 0.6 * T && Math.min(w.bbox.x1, t.x1) - Math.max(w.bbox.x0, t.x0) > 0);
    if (isTruth || w.confidence < 0.5) continue;
    const [top, bottom] = band(w.baseline);
    if (coverage(segments, w.bbox.x0, w.bbox.x1, top, bottom) >= 0.5) {
      wrongWords++;
      if (verbose) console.log(`  ${name} WRONG WORD "${w.text}" at x ${Math.round(w.bbox.x0)}, baseline ${w.baseline}`);
    }
  }
}

console.log(
  `found ${found}/${total} underlined words (${Math.round((100 * found) / total)}%), ` +
    `${falseStrokes} of ${allStrokes} strokes false, ${wrongWords} wrong words, ${Math.round(milliseconds / pages.length)} ms per page`,
);
