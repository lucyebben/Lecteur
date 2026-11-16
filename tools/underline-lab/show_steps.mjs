// Debug view, part 1: runs the detector on one page and saves what it saw around one spot.
// Then run show_steps.py to turn that into a picture (photo / ink / strokes, with truth and detections).
// Usage: node tools/underline-lab/show_steps.mjs <folder> <page name> <x0> <y0> <x1> <y1> ['{settings}']
import { readFileSync, writeFileSync } from 'node:fs';
const { detectUnderlines, DEFAULT_SETTINGS } = await import('../../src/pipeline/underline/detectUnderlines.ts');

const [dir, name, ...rest] = process.argv.slice(2);
const [x0, y0, x1, y1] = rest.slice(0, 4).map(Number);
const settings = { ...DEFAULT_SETTINGS, ...(rest[4] ? JSON.parse(rest[4]) : {}) };
const { width, height } = JSON.parse(readFileSync(`${dir}/${name}.size.json`, 'utf8'));
const image = { width, height, data: new Uint8Array(readFileSync(`${dir}/${name}.gray`)) };
const words = JSON.parse(readFileSync(`${dir}/${name}.words.json`, 'utf8'));

const result = detectUnderlines(image, words, settings, (step, pixels, area) => {
  const w = x1 - x0;
  const out = new Uint8Array(w * (y1 - y0));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ax = x - area.x;
      const ay = y - area.y;
      const inside = ax >= 0 && ay >= 0 && ax < area.width && ay < area.height;
      const v = inside ? pixels[ay * area.width + ax] : 0;
      out[(y - y0) * w + (x - x0)] = step === 'darkness' ? v : v * 255;
    }
  }
  writeFileSync(`${dir}/steps_${step}.raw`, out);
});
const here = result.segments.filter((s) => s.x1 > x0 && s.x0 < x1 && Math.max(s.y0, s.y1) > y0 && Math.min(s.y0, s.y1) < y1);
writeFileSync(`${dir}/steps_segments.json`, JSON.stringify(here));
writeFileSync(`${dir}/steps_crop.json`, JSON.stringify({ name, x0, y0, x1, y1 }));
console.log(`text height ${result.textHeight} px; ${here.length} strokes in this area`);
