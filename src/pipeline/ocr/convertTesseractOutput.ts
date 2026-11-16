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
  const words: OcrWord[] = [];
  let lineIndex = 0;

  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const kept = line.words
          .map((word) => ({ ...word, text: word.text.trim() }))
          .filter((word) => isRealWord(word.text));
        if (kept.length === 0) continue;

        const baselines = estimateBaselines(kept);
        kept.forEach((word, i) => {
          words.push({
            id: `${pageId}-w${words.length}`,
            text: word.text,
            confidence: word.confidence / 100,
            bbox: { ...word.bbox },
            baseline: baselines[i],
            lineIndex,
          });
        });
        lineIndex += 1;
      }
    }
  }
  return words;
}

/**
 * Drops "words" that contain no letters or digits at all, like "|", "—" or "~".
 * On photos these are almost always noise: the edge of the page, the spine's shadow, a speck.
 * (A real dash in dialogue is lost too, but it was never going to be vocabulary.)
 */
function isRealWord(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/** Characters that hang below the baseline: letters with tails, plus commas and brackets. */
const HANGS_BELOW = /[gjpqyçµQ,;()[\]]/;

/**
 * Where each word's baseline is — the line its letters sit on — for the words of one printed line.
 *
 * Why not use Tesseract's own baseline? Tesseract gives one *straight* baseline per printed line. Near a
 * book's spine the line curves, so a straight line drifts several pixels off the real baseline in the
 * middle. Instead we work word by word, using "anchor" words whose box bottom *is* the baseline:
 *
 *  1. Candidates: words with nothing hanging below the line (e.g. "revint", as opposed to "rongé").
 *  2. Drop candidates whose bottom sits clearly *below* the line through their neighbours. That happens
 *     when Tesseract includes a pencil underline in the word's box — so underlined words, the ones we
 *     care most about, would otherwise get the worst baselines.
 *  3. Every word that isn't an anchor gets its baseline from the nearest anchors on each side (a straight
 *     line between them). Anchors are only a word or two apart, so this follows a tilt *or* a curve.
 */
function estimateBaselines(lineWords: TesseractWord[]): number[] {
  const middle = (word: TesseractWord) => (word.bbox.x0 + word.bbox.x1) / 2;
  const heights = lineWords.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  const typicalHeight = heights[Math.floor(heights.length / 2)];
  const tolerance = typicalHeight * 0.2; // how far below its neighbours' line a bottom may sit

  const candidates: Point[] = lineWords
    .filter((word) => !HANGS_BELOW.test(word.text))
    .map((word) => ({ x: middle(word), y: word.bbox.y1 }));

  const anchors = candidates.filter((point, i) => {
    const others = [...candidates.slice(0, i), ...candidates.slice(i + 1)];
    const expected = lineThrough(others, point.x);
    return expected === null || point.y <= expected + tolerance;
  });

  return lineWords.map((word) => {
    const y = lineThrough(anchors, middle(word)) ?? word.bbox.y1 - (word.bbox.y1 - word.bbox.y0) * 0.28;
    return Math.round(Math.min(word.bbox.y1, Math.max(word.bbox.y0, y))); // never outside the word's own box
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
  const exact = points.find((p) => p.x === x);
  if (exact) return exact.y;
  const leftSide = points.filter((p) => p.x < x);
  const rightSide = points.filter((p) => p.x > x);

  let a: Point | undefined;
  let b: Point | undefined;
  if (leftSide.length && rightSide.length) [a, b] = [leftSide.at(-1), rightSide[0]];
  else if (rightSide.length >= 2) [a, b] = [rightSide[0], rightSide[1]];
  else if (leftSide.length >= 2) [a, b] = [leftSide.at(-2), leftSide.at(-1)];
  else return (leftSide[0] ?? rightSide[0])?.y ?? null;

  return a!.y + ((x - a!.x) / (b!.x - a!.x)) * (b!.y - a!.y);
}
