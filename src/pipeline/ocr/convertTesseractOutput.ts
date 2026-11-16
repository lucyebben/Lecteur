// Converts Tesseract's nested output into our flat list of OcrWords.
//
// Tesseract describes a page as a tree: blocks (columns / text regions) → paragraphs → lines → words.
// The rest of the app only needs the words, in reading order, each knowing which line it's on.
// This is a "pure" function — plain data in, plain data out, no browser APIs — so it's easy to test.
import type { OcrWord } from '../../types/models';

// The few fields we use from Tesseract's output. (Tesseract.js has full types, but describing just
// what we read keeps this file independent of the library's exact version.)
interface TesseractBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface TesseractWord {
  text: string;
  confidence: number; // 0–100
  bbox: TesseractBox;
}
interface TesseractLine {
  words: TesseractWord[];
}
export interface TesseractBlock {
  paragraphs: { lines: TesseractLine[] }[];
}

export function convertTesseractOutput(pageId: string, blocks: TesseractBlock[]): OcrWord[] {
  // Pass 1: the real words, in reading order, with their line number.
  const found: { word: TesseractWord; lineIndex: number }[] = [];
  let lineIndex = 0;
  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const kept = line.words
          .map((word) => ({ ...word, text: word.text.trim() }))
          .filter((word) => isRealWord(word.text));
        if (kept.length === 0) continue;
        kept.forEach((word) => found.push({ word, lineIndex }));
        lineIndex += 1;
      }
    }
  }

  // Pass 2: baselines need page-wide measurements (how tall each kind of word is on this page).
  const baselines = estimateBaselines(found);
  return found.map(({ word, lineIndex }, i) => ({
    id: `${pageId}-w${i}`,
    text: word.text,
    confidence: word.confidence / 100,
    bbox: { ...word.bbox },
    baseline: Math.round(Math.min(word.bbox.y1, Math.max(word.bbox.y0, baselines[i]))), // never outside its box
    lineIndex,
  }));
}

/**
 * Drops "words" that contain no letters or digits at all, like "|", "—" or "~".
 * On photos these are almost always noise: the edge of the page, the spine's shadow, a speck.
 * (A real dash in dialogue is lost too, but it was never going to be vocabulary.)
 */
function isRealWord(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

// ---------------------------------------------------------------------------------------------------------
// Baselines
//
// The baseline is the line the letters sit on. Underline detection needs it to know where "just below the
// text" is. The obvious shortcuts fail on real photos:
//
//  - Tesseract's own baseline is one *straight* line per printed line, which drifts off where the page
//    curves near the spine.
//  - A word's box is often stretched by pencil: Tesseract tends to include an underline in the box of the
//    word above it (moving the box's *bottom* down), or the underline of the previous line (moving the
//    box's *top* up). It sometimes even stretches one word's box across a whole underlined phrase.
//
// So each word gets two independent estimates:
//    from the top      top of box + the typical top-to-baseline height for words like it
//    from the bottom   bottom of box − the typical tail depth if it has letters like g, p, q
// A clean box makes them agree, and we average them. A stretched box makes them disagree; then we take
// whichever agrees with the clean words next to it on the same printed line. Each word is measured on its
// own, so a tilted or curved line doesn't matter.

/** How tall a word is above its baseline depends on its tallest kind of letter. */
type HeightClass = 'tall' | 'midTall' | 'accented' | 'short';

const TALL = /[bdfhkl\p{Lu}\p{N}'’!?]/u; //  full ascender height: b d f h k l, capitals, digits, apostrophes
const MID_TALL = /[tij]/; //                  t, and the dots of i and j, stop a bit lower
const ACCENTED = /[àâäéèêëîïôöùûüÿ]/; //       accents
/** Characters that hang below the baseline (a box bottom that's *not* the baseline). */
const HANGS_BELOW = /[gjpqyçµQ,;()[\]]/;

function heightClass(text: string): HeightClass {
  if (TALL.test(text)) return 'tall';
  if (ACCENTED.test(text)) return 'accented';
  if (MID_TALL.test(text)) return 'midTall';
  return 'short';
}

interface PageMetrics {
  aboveBaseline: Record<HeightClass, number>; // typical top-to-baseline height for each kind of word
  tail: number; // typical depth of tails below the baseline
  tolerance: number; // how far a box's height may be off before we call it "stretched"
}

const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);

/**
 * Measures this page's typical word heights. Medians, so the minority of words whose box was stretched
 * by an underline don't skew them.
 */
function measurePage(words: TesseractWord[]): PageMetrics {
  const samples: Record<HeightClass, number[]> = { tall: [], midTall: [], accented: [], short: [] };
  for (const word of words) {
    if (!HANGS_BELOW.test(word.text)) samples[heightClass(word.text)].push(word.bbox.y1 - word.bbox.y0);
  }
  const tallMeasured = median(samples.tall);
  const shortMeasured = median(samples.short);
  const tall = Number.isFinite(tallMeasured) ? tallMeasured : shortMeasured / 0.62;
  // If a kind is missing on this page (very little text), fall back to typical book-typeface proportions.
  const pick = (measured: number, ratio: number) => (Number.isFinite(measured) ? measured : tall * ratio);
  const aboveBaseline = {
    tall,
    midTall: pick(median(samples.midTall), 0.82),
    accented: pick(median(samples.accented), 0.85),
    short: pick(shortMeasured, 0.62),
  };

  const tails = words
    .filter((w) => HANGS_BELOW.test(w.text))
    .map((w) => w.bbox.y1 - w.bbox.y0 - aboveBaseline[heightClass(w.text)]);
  const tail = Number.isFinite(median(tails)) && median(tails) > 0 ? median(tails) : tall * 0.3;
  return { aboveBaseline, tail, tolerance: tall * 0.15 };
}

function estimateBaselines(found: { word: TesseractWord; lineIndex: number }[]): number[] {
  if (found.length === 0) return [];
  const page = measurePage(found.map((f) => f.word));
  if (!Number.isFinite(page.aboveBaseline.tall)) return found.map((f) => f.word.bbox.y1);

  const estimates = found.map(({ word }) => {
    const above = page.aboveBaseline[heightClass(word.text)];
    const hangs = HANGS_BELOW.test(word.text);
    const fromTop = word.bbox.y0 + above;
    const fromBottom = word.bbox.y1 - (hangs ? page.tail : 0);
    const expectedHeight = above + (hangs ? page.tail : 0);
    const clean = Math.abs(word.bbox.y1 - word.bbox.y0 - expectedHeight) <= page.tolerance;
    return { fromTop, fromBottom, clean, x: (word.bbox.x0 + word.bbox.x1) / 2 };
  });

  return found.map(({ lineIndex }, i) => {
    const e = estimates[i];
    if (e.clean) return (e.fromTop + e.fromBottom) / 2;

    // A stretched box: trust whichever estimate agrees with the clean words around it on this line.
    const neighbours: Point[] = [];
    found.forEach((f, j) => {
      if (j !== i && f.lineIndex === lineIndex && estimates[j].clean) {
        neighbours.push({ x: estimates[j].x, y: (estimates[j].fromTop + estimates[j].fromBottom) / 2 });
      }
    });
    neighbours.sort((a, b) => a.x - b.x);
    // Prefer the top: pencil usually stretches a box's *bottom* (an underline under this word), and only
    // sometimes its top (an underline from the line above). So switch to the bottom only when the top is
    // clearly out of line with the neighbours and the bottom isn't.
    const expected = lineThrough(neighbours, e.x);
    if (expected === null) return e.fromTop;
    const agrees = (y: number) => Math.abs(y - expected) <= page.tolerance * 1.5;
    return !agrees(e.fromTop) && agrees(e.fromBottom) ? e.fromBottom : e.fromTop;
  });
}

interface Point {
  x: number;
  y: number;
}

/**
 * The height at `x` of a line through the nearest points around it: between the nearest point on each
 * side, or — at the start or end of a printed line — continuing the line through the two nearest points.
 * (Points must be in left-to-right order.) Returns null if there are no points at all.
 */
function lineThrough(points: Point[], x: number): number | null {
  const left = points.filter((p) => p.x < x);
  const right = points.filter((p) => p.x >= x);
  let a: Point | undefined;
  let b: Point | undefined;
  if (left.length && right.length) [a, b] = [left[left.length - 1], right[0]];
  else if (right.length >= 2) [a, b] = [right[0], right[1]];
  else if (left.length >= 2) [a, b] = [left[left.length - 2], left[left.length - 1]];
  else return (left[0] ?? right[0])?.y ?? null;
  if (b.x === a.x) return (a.y + b.y) / 2;
  return a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
}
