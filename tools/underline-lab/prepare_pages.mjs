// Step 2: for each pageN.jpg in the folder, runs the app's OCR (Tesseract + our conversion) and caches:
//   pageN.blocks.json   Tesseract's raw output (so the conversion can be re-run quickly: convert_words.mjs)
//   pageN.words.json    the app's OcrWords
// Usage: node tools/underline-lab/prepare_pages.mjs <folder>
import { createRequire } from 'node:module';
import { readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createWorker } = require('tesseract.js');
const { convertTesseractOutput } = await import('../../src/pipeline/ocr/convertTesseractOutput.ts');
const dir = process.argv[2];
const langPath = fileURLToPath(new URL('../../node_modules/@tesseract.js-data/fra/4.0.0_best_int', import.meta.url));

const worker = await createWorker('fra', 1, { langPath, cacheMethod: 'none' }); // 'none': don't drop a cache file in the repo
for (const file of readdirSync(dir).filter((f) => /^page\d+\.jpg$/.test(f)).sort()) {
  const name = file.replace('.jpg', '');
  const { data } = await worker.recognize(`${dir}/${file}`, {}, { blocks: true });
  writeFileSync(`${dir}/${name}.blocks.json`, JSON.stringify(data.blocks));
  const words = convertTesseractOutput(name, data.blocks);
  writeFileSync(`${dir}/${name}.words.json`, JSON.stringify(words));
  console.log(`${name}: ${words.length} words`);
}
await worker.terminate();
