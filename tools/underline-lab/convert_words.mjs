// Re-runs only the conversion (Tesseract blocks → OcrWords), after a change to convertTesseractOutput.ts.
// Usage: node tools/underline-lab/convert_words.mjs <folder>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const { convertTesseractOutput } = await import('../../src/pipeline/ocr/convertTesseractOutput.ts');
const dir = process.argv[2];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.blocks.json'))) {
  const name = file.replace('.blocks.json', '');
  const blocks = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
  writeFileSync(`${dir}/${name}.words.json`, JSON.stringify(convertTesseractOutput(name, blocks)));
}
