// Scores the whole chain — stroke detection + matching strokes to words — on REAL photos, word by word,
// and prints the phrases the app would create.
//
//   found        an underlined word (from pageN.words-truth.json) counts as found if the app marks as
//                underlined an OCR word at the same spot (OCR sometimes splits or garbles a word, so any OCR
//                word overlapping it on the same line will do)
//   wrong words  OCR words the app marks as underlined that aren't
//
// Usage: node tools/underline-lab/score_phrases.mjs <folder> ['{"minCoverage":0.6}'] [-v]
//   The optional JSON overrides matching settings (MATCH_SETTINGS in findUnderlinedPhrases.ts).
//   -v prints every phrase found, and every miss and wrong word.
import { readdirSync, readFileSync } from 'node:fs';
const { detectUnderlines, DEFAULT_SETTINGS } = await import('../../src/pipeline/underline/detectUnderlines.ts');
const { findUnderlinedWords, findUnderlinedPhrases, MATCH_SETTINGS } = await import(
  '../../src/pipeline/match/findUnderlinedPhrases.ts'
);

const dir = process.argv[2];
const overrides = process.argv[3]?.startsWith('{') ? JSON.parse(process.argv[3]) : {};
const verbose = process.argv.includes('-v');
const settings = { ...MATCH_SETTINGS, ...overrides };

let found = 0;
let total = 0;
let wrong = 0;
let phraseCount = 0;
const pages = readdirSync(dir).filter((f) => /^page\d+\.words-truth\.json$/.test(f)).map((f) => f.split('.')[0]).sort();

for (const name of pages) {
  const { width, height } = JSON.parse(readFileSync(`${dir}/${name}.size.json`, 'utf8'));
  const image = { width, height, data: new Uint8Array(readFileSync(`${dir}/${name}.gray`)) };
  const words = JSON.parse(readFileSync(`${dir}/${name}.words.json`, 'utf8'));
  const truth = JSON.parse(readFileSync(`${dir}/${name}.words-truth.json`, 'utf8')).underlined;

  const { segments, textHeight: T } = detectUnderlines(image, words, DEFAULT_SETTINGS);
  const underlined = findUnderlinedWords(words, segments, T, settings);
  const phrases = findUnderlinedPhrases(words, segments, T, settings);
  phraseCount += phrases.length;

  // OCR words standing for each truth word: same line, overlapping at least a third of the OCR word.
  const standsFor = (t, w) =>
    Math.abs(w.baseline - t.baseline) < 0.6 * T &&
    Math.min(w.bbox.x1, t.x1) - Math.max(w.bbox.x0, t.x0) > (w.bbox.x1 - w.bbox.x0) / 3;

  for (const t of truth) {
    total++;
    if (words.some((w, i) => underlined.has(i) && standsFor(t, w))) found++;
    else if (verbose) console.log(`  ${name} MISSED "${t.text}"`);
  }
  for (const i of underlined) {
    if (truth.some((t) => standsFor(t, words[i]))) continue;
    wrong++;
    if (verbose) console.log(`  ${name} WRONG "${words[i].text}" (x ${Math.round(words[i].bbox.x0)}, baseline ${words[i].baseline})`);
  }
  if (verbose) console.log(`  ${name} phrases: ${phrases.map((p) => `[${p.text}]`).join(' ')}`);
}

console.log(`found ${found}/${total} underlined words (${Math.round((100 * found) / total)}%), ${wrong} wrong words, ${phraseCount} phrases`);
