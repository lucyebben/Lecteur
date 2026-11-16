// Copies the files Tesseract.js needs into public/tesseract/, so the app serves them itself.
//
// Why: by default Tesseract.js downloads its engine and language data from a third-party CDN the first
// time it runs. Serving them from our own site means (a) the app never depends on someone else's server,
// and (b) in milestone 8 the service worker can cache them, which is what makes OCR work offline.
//
// Why copy instead of committing them to git: they're ~13 MB, and they come from npm packages anyway.
// Copying from node_modules means upgrading Tesseract is just `npm install` — the files follow along.
//
// Runs automatically before `npm run dev` and `npm run build` (see "predev"/"prebuild" in package.json).
import { cpSync, mkdirSync } from 'node:fs';

const OUT = 'public/tesseract';

const files = [
  // The script that runs Tesseract on a background thread (a "Web Worker").
  ['node_modules/tesseract.js/dist/worker.min.js', `${OUT}/worker.min.js`],

  // The OCR engine itself, compiled to WebAssembly. Three builds of the same engine; each device
  // downloads only the fastest one its processor supports (newer chips can do several calculations
  // in a single instruction — "SIMD"). "lstm" = only the modern neural-network recognizer, which is
  // all we use; the older, larger "legacy" engine is left out.
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', `${OUT}/core/tesseract-core-lstm.wasm.js`],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', `${OUT}/core/tesseract-core-simd-lstm.wasm.js`],
  [
    'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
    `${OUT}/core/tesseract-core-relaxedsimd-lstm.wasm.js`,
  ],

  // French language data: the trained model that knows what French letters and words look like.
  // "best_int" = the most accurate model, stored in a compact integer format (~0.7 MB instead of ~6 MB).
  ['node_modules/@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz', `${OUT}/lang/fra.traineddata.gz`],
];

mkdirSync(`${OUT}/core`, { recursive: true });
mkdirSync(`${OUT}/lang`, { recursive: true });
for (const [from, to] of files) cpSync(from, to);
console.log(`Copied ${files.length} Tesseract files to ${OUT}/`);
