// Step 3: runs the app's underline detector on every prepared page and scores it against the truth.
//
//   found         a real underline counts as found if detected strokes at the right height cover
//                 at least 60% of its length (pieces of a broken stroke add up)
//   false alarms  detected strokes that aren't part of any real underline, grouped by where they sit
//                 relative to the nearest word's baseline (helps tell *what* is fooling the detector)
//
// Usage: node tools/underline-lab/score_strokes.mjs <folder> ['{"inkDarkness":0.1}'] [-v]
//   The optional JSON overrides detector settings (see DEFAULT_SETTINGS in detectUnderlines.ts),
//   so you can try a value without editing code. -v lists every miss and false alarm.
import { readdirSync, readFileSync } from 'node:fs';
const { detectUnderlines, DEFAULT_SETTINGS, lineY } = await import('../../src/pipeline/underline/detectUnderlines.ts');

const dir = process.argv[2];
const overrides = process.argv[3]?.startsWith('{') ? JSON.parse(process.argv[3]) : {};
const verbose = process.argv.includes('-v');
const settings = { ...DEFAULT_SETTINGS, ...overrides };

let found = 0;
let total = 0;
let falseAlarms = 0;
let milliseconds = 0;
const kinds = {};
const pages = readdirSync(dir).filter((f) => /^page\d+\.truth\.json$/.test(f)).map((f) => f.split('.')[0]).sort();

for (const name of pages) {
  const { width, height } = JSON.parse(readFileSync(`${dir}/${name}.size.json`, 'utf8'));
  const image = { width, height, data: new Uint8Array(readFileSync(`${dir}/${name}.gray`)) };
  const words = JSON.parse(readFileSync(`${dir}/${name}.words.json`, 'utf8'));
  const truth = JSON.parse(readFileSync(`${dir}/${name}.truth.json`, 'utf8')).underlines;

  const started = performance.now();
  const { segments, textHeight } = detectUnderlines(image, words, settings);
  milliseconds += performance.now() - started;

  const partOfRealUnderline = new Set();
  for (const u of truth) {
    const [[sx, sy], [mx, my], [ex, ey]] = u.app;
    const trueY = (x) => sy + ((ey - sy) * (x - sx)) / (ex - sx) + (my - (sy + ey) / 2);
    const covered = new Set();
    segments.forEach((s, k) => {
      const overlap = Math.min(s.x1, ex) - Math.max(s.x0, sx);
      const middle = (Math.max(s.x0, sx) + Math.min(s.x1, ex)) / 2;
      if (overlap > 0.5 * (s.x1 - s.x0) && Math.abs(lineY(s, middle) - trueY(middle)) <= 0.35 * textHeight) {
        partOfRealUnderline.add(k);
        for (let x = Math.ceil(Math.max(s.x0, sx)); x < Math.min(s.x1, ex); x++) covered.add(x);
      }
    });
    total++;
    if (covered.size >= 0.6 * (ex - sx)) found++;
    else if (verbose) {
      const st = u.style;
      console.log(`  ${name} MISSED "${u.words.join(' ')}" (pencil gray ${st.gray}, width ${st.width}, gap ${st.gap.toFixed(1)}${st.broken ? ', broken' : ''})`);
    }
  }

  segments.forEach((s, k) => {
    if (partOfRealUnderline.has(k)) return;
    falseAlarms++;
    const cx = (s.x0 + s.x1) / 2;
    const cy = lineY(s, cx);
    const near = words
      .filter((w) => w.bbox.x0 - 20 < s.x1 && w.bbox.x1 + 20 > s.x0)
      .sort((a, b) => Math.abs(a.baseline - cy) - Math.abs(b.baseline - cy))[0];
    const below = near ? (cy - near.baseline) / textHeight : 9; // in text heights; + = below the baseline
    const kind =
      below < -0.5 ? 'up in the letters' : below < -0.15 ? 'mid-letter' : below < 0.12 ? 'at the baseline' : below < 0.8 ? 'below the baseline' : 'away from text';
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    if (verbose) {
      console.log(`  ${name} false alarm, ${kind}: x ${Math.round(s.x0)}–${Math.round(s.x1)}, y ${Math.round(cy)}, length ${((s.x1 - s.x0) / textHeight).toFixed(1)}× text height, near "${near?.text ?? '?'}"`);
    }
  });
}

console.log(
  `found ${found}/${total} underlines (${Math.round((100 * found) / total)}%), ${falseAlarms} false alarms ` +
    `${JSON.stringify(kinds)}, ${Math.round(milliseconds / pages.length)} ms per page`,
);
