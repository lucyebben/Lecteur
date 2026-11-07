// Draws a fake "photo" of a book page as an SVG image, and returns the word boxes on it.
//
// Why generate it instead of using a real photo? Because we lay out every word ourselves, we know
// exactly where each one is — so this gives us realistic-looking mock OCR output whose boxes line
// up perfectly with the picture. Real OCR (milestone 3) will replace the word boxes; real photos
// (milestone 2) will replace the picture.

import type { OcrWord } from '../types/models';
import { stripEdgePunctuation } from '../utils/phraseHelpers';

const PAGE_WIDTH = 1000;
const MARGIN_X = 100;
const MARGIN_TOP = 150;
const MARGIN_BOTTOM = 160;
const MIN_PAGE_HEIGHT = 1450; // real book pages are tall and narrow (roughly 2:3)
const FONT_SIZE = 30;
const LINE_HEIGHT = 54;
const SPACE_WIDTH = FONT_SIZE * 0.34;

export interface MockPageSpec {
  text: string;
  pageNumber: number;
  underlined: string[]; // phrases to draw a pencil line under
}

export interface MockPageDrawing {
  imageUrl: string;
  width: number;
  height: number;
  words: OcrWord[];
  underlinedWordIds: string[][]; // one list of word ids per underlined phrase
}

export function drawMockPage(pageId: string, spec: MockPageSpec): MockPageDrawing {
  const words = layOutWords(pageId, spec.text);
  const lineCount = words[words.length - 1].lineIndex + 1;
  const height = Math.max(MIN_PAGE_HEIGHT, MARGIN_TOP + lineCount * LINE_HEIGHT + MARGIN_BOTTOM);
  const underlinedWordIds = spec.underlined.map((phrase) => findPhraseWordIds(words, phrase));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_WIDTH}" height="${height}" viewBox="0 0 ${PAGE_WIDTH} ${height}">
  <defs>
    <linearGradient id="spine" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#000" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="#f6f1e6"/>
  <rect width="90" height="100%" fill="url(#spine)"/>
  ${words.map(wordToSvgText).join('\n  ')}
  ${underlinedWordIds.map((ids) => pencilLinesUnder(words, ids)).join('\n  ')}
  <text x="${PAGE_WIDTH / 2}" y="${height - 70}" font-family="Georgia, serif" font-size="24" fill="#555" text-anchor="middle">${spec.pageNumber}</text>
</svg>`;

  return {
    imageUrl: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg),
    width: PAGE_WIDTH,
    height,
    words,
    underlinedWordIds,
  };
}

/** Wraps the text into lines, giving every word a box — the same shape real OCR will give us. */
function layOutWords(pageId: string, text: string): OcrWord[] {
  const words: OcrWord[] = [];
  let x = MARGIN_X;
  let lineIndex = 0;

  text.split(/\s+/).forEach((token, i) => {
    const width = estimateWidth(token);
    if (x + width > PAGE_WIDTH - MARGIN_X) {
      lineIndex += 1;
      x = MARGIN_X;
    }
    const baseline = MARGIN_TOP + lineIndex * LINE_HEIGHT;
    words.push({
      id: `${pageId}-w${i}`,
      text: token,
      confidence: 0.92,
      bbox: { x0: x, y0: baseline - FONT_SIZE * 0.75, x1: x + width, y1: baseline + FONT_SIZE * 0.25 },
      lineIndex,
    });
    x += width + SPACE_WIDTH;
  });
  return words;
}

/** Rough width of a word in Georgia: narrow letters like "i" and "l" count less, wide ones like "m" more. */
function estimateWidth(word: string): number {
  let ems = 0;
  for (const char of word) {
    if (/[iljtfr'’.,;:!]/.test(char)) ems += 0.3;
    else if (/[mwMW]/.test(char)) ems += 0.78;
    else if (/[A-ZÀ-Ý]/.test(char)) ems += 0.68;
    else ems += 0.5;
  }
  return ems * FONT_SIZE;
}

/** Finds the run of consecutive words that spells out `phrase` (ignoring punctuation and case). */
function findPhraseWordIds(words: OcrWord[], phrase: string): string[] {
  const normalize = (s: string) => stripEdgePunctuation(s).toLowerCase();
  const target = phrase.split(' ').map(normalize);
  for (let start = 0; start + target.length <= words.length; start++) {
    const matches = target.every((t, offset) => normalize(words[start + offset].text) === t);
    if (matches) return words.slice(start, start + target.length).map((w) => w.id);
  }
  throw new Error(`Mock phrase not found in page text: "${phrase}"`);
}

function wordToSvgText(word: OcrWord): string {
  const baseline = word.bbox.y1 - FONT_SIZE * 0.25;
  // textLength nudges the letter spacing so the word is drawn exactly as wide as its box.
  return `<text x="${word.bbox.x0}" y="${baseline}" textLength="${word.bbox.x1 - word.bbox.x0}" lengthAdjust="spacing" font-family="Georgia, serif" font-size="${FONT_SIZE}" fill="#222">${escapeXml(word.text)}</text>`;
}

/** Draws a slightly wobbly gray line under the phrase — one stroke per printed line it covers. */
function pencilLinesUnder(words: OcrWord[], wordIds: string[]): string {
  const chosen = words.filter((w) => wordIds.includes(w.id));
  const lines = new Map<number, OcrWord[]>();
  chosen.forEach((w) => lines.set(w.lineIndex, [...(lines.get(w.lineIndex) ?? []), w]));

  return [...lines.values()]
    .map((lineWords) => {
      const x0 = lineWords[0].bbox.x0 - 4;
      const x1 = lineWords[lineWords.length - 1].bbox.x1 + 6;
      const y = lineWords[0].bbox.y1 + 3;
      const mid = (x0 + x1) / 2;
      return `<path d="M ${x0} ${y} Q ${mid} ${y + 4} ${x1} ${y - 2}" stroke="#7d7d7d" stroke-width="2.6" stroke-opacity="0.75" stroke-linecap="round" fill="none"/>`;
    })
    .join('\n  ');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/'/g, '&apos;')
    .replace(/"/g, '&quot;');
}
