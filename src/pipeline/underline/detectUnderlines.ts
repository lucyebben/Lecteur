// Finds pencil underline strokes in a page photo. Pure functions: pixels in, line segments out.
//
// The big idea: letters are built from *short* pieces of ink (stems, bowls, crossbars), while an underline is
// one *long, flat* stroke. So we keep only ink that runs horizontally for longer than a letter could, and
// throw the rest away. Darkness only matters for telling ink from paper — not for telling pencil from print.
//
// Pipeline (each step is a function below):
//   1. measureTextSize       how big the text is in this photo, from the OCR word boxes (sets every other size)
//      findMainColumn        where this page's column of text is (ignoring the facing page and the margins)
//   2. findInk               which pixels are noticeably darker than the paper *around them*
//   3. measureLetterPieces   where the letters sit, measured from the ink itself along every printed line
//                            (OCR's own boxes are too often stretched or shifted on real photos)
//      ignoreLetters         blank out the letters, plus letter pieces that poke below the baseline
//                            (serif feet, tails of g/p/q, commas)
//   4. findLongStrokes       keep only ink that runs horizontally for longer than a letter
//   5. groupStrokes          join touching stroke pixels into separate strokes; fit a straight line to each
//      joinBrokenStrokes     reconnect a stroke that the pencil skipped across
//   6. last checks           drop strokes that are too short, or whose darkness flickers (see minEvenness)
//
// Tuned on real photos of pencil-underlined pages, and on synthetic ones (tools/underline-lab/).
// This file only finds *lines*. Deciding which words a line underlines happens in milestone 5.
import type { OcrWord, StrokeSegment } from '../../types/models';

export type { StrokeSegment };

export const UNDERLINE_ALGORITHM = 'long-strokes v2';

/** A grayscale image: one byte per pixel, 0 = black, 255 = white, row by row. */
export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface DetectionResult {
  segments: StrokeSegment[];
  textHeight: number; // the scale everything was measured against, saved for debugging
}

/** Tuning knobs, all relative to the text height so they work at any photo distance. */
export const DEFAULT_SETTINGS = {
  inkDarkness: 0.12, //        a pixel this much darker than its surrounding paper counts as ink (0–1)
  minStrokeLength: 1.0, //     × text height: shorter horizontal ink is treated as part of a letter
  verticalSlack: 0.07, //      × text height: how far a stroke may wander up/down and still count as "flat"
  maxThickness: 0.35, //       × text height: thicker than this is a blob or bold print, not a pencil line
  minUnderlineChars: 3, //     × character width: shortest finished stroke kept (after rejoining broken pieces).
  //                             Real underlines run the length of a word or more; stray marks are ~2 letters.
  minEvenness: 0.5, //         0–1: pencil is steady along its length; slivers flicker between letters and gaps
  maxSlope: 0.12, //           steepest a stroke may be (0.12 ≈ 7°): pages tilt a little in photos, never a lot
  maxJoinGapChars: 2.5, //     × character width: largest gap bridged when reconnecting a broken stroke —
  //                             less than a short word plus its spaces, so separate underlines stay separate
  voteReach: 2, //             × text height: how far along the line a piece looks for baseline votes
  voteQuantile: 0.1, //        which vote to take, from highest (0) to lowest (1); low = ignore underlined pieces
  bodyMargin: 0, //            × text height: letter bodies are blanked down to this far above the baseline
  letterHeight: 0.8, //        × text height: how far above the baseline letters reach (blanked up to here)
};
export type DetectionSettings = typeof DEFAULT_SETTINGS;

/** Optional: receives each intermediate picture (1 byte per pixel over `area`), for debugging and tuning. */
export type StepWatcher = (step: 'darkness' | 'ink' | 'strokes', pixels: Uint8Array, area: Area) => void;

export function detectUnderlines(
  image: GrayImage,
  words: OcrWord[],
  settings: DetectionSettings = DEFAULT_SETTINGS,
  watch?: StepWatcher,
): DetectionResult {
  const textHeight = measureTextSize(words);
  if (!textHeight) return { segments: [], textHeight: 0 };

  const column = findMainColumn(words, textHeight, image.width);
  words = words.filter((w) => w.bbox.x1 > column.x0 && w.bbox.x0 < column.x1);
  const area = textArea(words, textHeight, image, column);
  const darkness = measureDarkness(image, area, textHeight);
  const ink = findInk(darkness, settings.inkDarkness);
  const minLength = Math.round(textHeight * settings.minStrokeLength);
  const pieces = measureLetterPieces(ink, area, words.filter(isRealWord), textHeight, settings);
  ignoreLetters(ink, area, pieces, textHeight * settings.bodyMargin, textHeight * settings.letterHeight, minLength);
  watch?.('darkness', darkness, area);
  watch?.('ink', ink, area);
  const slack = Math.max(1, Math.round(textHeight * settings.verticalSlack));
  const strokes = findLongStrokes(ink, area, slack, minLength);
  watch?.('strokes', strokes, area);
  const segments = groupStrokes(strokes, area, slack, darkness, textHeight * settings.maxThickness, settings.maxSlope);
  const charWidth = measureCharWidth(words, textHeight);
  const joined = joinBrokenStrokes(segments, charWidth * settings.maxJoinGapChars, slack);
  // Last checks. On real photos the leftover false strokes were short (about 2 letters long) slivers along the
  // bottoms of letters, whose darkness flickers between letter and gap. Real underlines are longer — at least
  // a word — and pencil is steady along its length.
  const kept = joined.filter(
    (s) => s.x1 - s.x0 >= charWidth * settings.minUnderlineChars && s.evenness >= settings.minEvenness,
  );
  return { segments: kept, textHeight };
}

// ---------------------------------------------------------------------------------------------------------
// 1. Scale and search area

/** The typical height of a word box: our ruler for "how big is the text in this photo". */
export function measureTextSize(words: OcrWord[]): number {
  const heights = words
    .filter((w) => w.text.length >= 3)
    .map((w) => w.bbox.y1 - w.bbox.y0)
    .sort((a, b) => a - b);
  return heights.length ? heights[Math.floor(heights.length / 2)] : 0;
}

/**
 * The typical width of one character, in pixels: box width ÷ number of characters, over confidently-read words.
 * A natural ruler for lengths along a line ("as long as a short word").
 */
export function measureCharWidth(words: OcrWord[], textHeight: number): number {
  const widths = words
    .filter((w) => w.confidence >= 0.7 && w.text.length >= 3)
    .map((w) => (w.bbox.x1 - w.bbox.x0) / w.text.length)
    .sort((a, b) => a - b);
  return widths.length >= 5 ? widths[Math.floor(widths.length / 2)] : textHeight * 0.55;
}

/** A rectangle of the image, plus its width/height for indexing arrays that cover only that rectangle. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Only search where the text is (plus a margin), so the table, page edges and shadows are ignored. */
function textArea(words: OcrWord[], textHeight: number, image: GrayImage, column: { x0: number; x1: number }): Area {
  const x0 = Math.max(0, Math.floor(column.x0));
  const y0 = Math.max(0, Math.floor(Math.min(...words.map((w) => w.bbox.y0)) - textHeight * 0.5));
  const x1 = Math.min(image.width, Math.ceil(column.x1));
  const y1 = Math.min(image.height, Math.ceil(Math.max(...words.map((w) => w.bbox.y1)) + textHeight));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/**
 * Finds this page's column of text, left to right.
 *
 * Why: a photo of an open book usually catches a strip of the facing page (word fragments, someone's pencil
 * marks) and the margins (notes, arrows, ticks). None of that should count. The page's own text is where
 * most lines are, so we count, for each slice of the image's width, how many OCR words cover it. The main
 * column is the busy stretch around the busiest slice; it ends where coverage drops away, which is the
 * gutter at the spine or the page's outer edge. A margin of one text height is kept on each side.
 */
function findMainColumn(words: OcrWord[], textHeight: number, imageWidth: number): { x0: number; x1: number } {
  const binWidth = Math.max(4, Math.round(textHeight / 4));
  const bins = new Uint16Array(Math.ceil(imageWidth / binWidth) + 1);
  for (const w of words) {
    if (w.confidence < 0.5) continue;
    for (let b = Math.floor(w.bbox.x0 / binWidth); b <= Math.floor(w.bbox.x1 / binWidth); b++) bins[b]++;
  }
  let peak = 0;
  for (let b = 1; b < bins.length; b++) if (bins[b] > bins[peak]) peak = b;
  // Spaces between words make coverage dip here and there, so a slice only counts as "the column ending"
  // once coverage stays low for more than one text height.
  const busy = (b: number) => bins[b] >= bins[peak] * 0.2;
  const patience = Math.ceil(textHeight / binWidth);
  let left = peak;
  for (let b = peak, quiet = 0; b >= 0 && quiet <= patience; b--) {
    if (busy(b)) [left, quiet] = [b, 0];
    else quiet++;
  }
  let right = peak;
  for (let b = peak, quiet = 0; b < bins.length && quiet <= patience; b++) {
    if (busy(b)) [right, quiet] = [b, 0];
    else quiet++;
  }
  return { x0: left * binWidth - textHeight, x1: (right + 1) * binWidth + textHeight };
}

// ---------------------------------------------------------------------------------------------------------
// 2. Ink

/**
 * How much darker each pixel is than the paper around it, from 0 (paper) to 255 (black).
 *
 * Why "around it"? Photos are lit unevenly — the page is brighter near the window and darker near the spine.
 * With one fixed cutoff, a shadowed corner would count as ink. So we first estimate the paper brightness in
 * each patch (the brightest-ish pixels there, since most of a page is paper), smooth that into a gentle
 * "lighting map", and compare each pixel to its own patch.
 */
function measureDarkness(image: GrayImage, area: Area, textHeight: number): Uint8Array {
  const block = Math.max(16, Math.round(textHeight * 2));
  const cols = Math.ceil(area.width / block);
  const rows = Math.ceil(area.height / block);

  // Paper brightness per block: the 90th-percentile pixel (robust to text, which is dark).
  const paper = new Float32Array(cols * rows);
  const histogram = new Uint32Array(256);
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      histogram.fill(0);
      let count = 0;
      const yEnd = Math.min(area.height, (by + 1) * block);
      const xEnd = Math.min(area.width, (bx + 1) * block);
      for (let y = by * block; y < yEnd; y += 2) {
        const row = (area.y + y) * image.width + area.x;
        for (let x = bx * block; x < xEnd; x += 2) {
          histogram[image.data[row + x]]++;
          count++;
        }
      }
      let seen = 0;
      let value = 255;
      for (let v = 0; v < 256; v++) {
        seen += histogram[v];
        if (seen >= count * 0.9) {
          value = v;
          break;
        }
      }
      paper[by * cols + bx] = Math.max(value, 1);
    }
  }

  // Each pixel compared to the paper brightness at its spot (blended smoothly between block centres).
  const darkness = new Uint8Array(area.width * area.height);
  for (let y = 0; y < area.height; y++) {
    const fy = Math.min(Math.max(y / block - 0.5, 0), rows - 1);
    const by0 = Math.floor(fy);
    const by1 = Math.min(by0 + 1, rows - 1);
    const ty = fy - by0;
    const row = (area.y + y) * image.width + area.x;
    for (let x = 0; x < area.width; x++) {
      const fx = Math.min(Math.max(x / block - 0.5, 0), cols - 1);
      const bx0 = Math.floor(fx);
      const bx1 = Math.min(bx0 + 1, cols - 1);
      const tx = fx - bx0;
      const top = paper[by0 * cols + bx0] * (1 - tx) + paper[by0 * cols + bx1] * tx;
      const bottom = paper[by1 * cols + bx0] * (1 - tx) + paper[by1 * cols + bx1] * tx;
      const paperHere = top * (1 - ty) + bottom * ty;
      const d = (paperHere - image.data[row + x]) / paperHere;
      darkness[y * area.width + x] = d <= 0 ? 0 : d >= 1 ? 255 : Math.round(d * 255);
    }
  }
  return darkness;
}

/** Ink = pixels at least `threshold` (0–1) darker than their paper. 1 = ink, 0 = paper. */
function findInk(darkness: Uint8Array, threshold: number): Uint8Array {
  const cutoff = Math.round(threshold * 255);
  const ink = new Uint8Array(darkness.length);
  for (let i = 0; i < darkness.length; i++) ink[i] = darkness[i] >= cutoff ? 1 : 0;
  return ink;
}

// ---------------------------------------------------------------------------------------------------------
// 3. Where the letters sit, and blanking them out

/** A stretch of letters to blank out: columns x0..x1, sitting on `baseline`. */
interface LetterPiece {
  x0: number;
  x1: number;
  baseline: number;
}

/**
 * Re-measures where the letters sit, from the ink itself, and returns short pieces covering every printed line.
 *
 * Why: on real photos Tesseract's boxes are often stretched or shifted (by pencil lines, page curvature, or
 * neighbouring lines), so a baseline worked out from the box can be off by a third of a letter — enough for
 * the blanking step to miss the bottom half of a word, which then looks like a long horizontal stroke.
 *
 * How: across a piece of a word, count the ink in each row of pixels near OCR's estimate. The lowercase
 * letters form the thickest dense band (the "x-height" band), and the baseline is its bottom edge. Tails of
 * g/p/q below it are too sparse to count, and a pencil line is dense but much thinner than the band.
 * Pieces are short so that a tilted or curved line of text is still level across each one.
 *
 * Which edge of the band to trust: tall letters (l, d, capitals) stretch a piece's band UP, but leave its
 * bottom edge on the baseline. A pencil line drawn close under the letters merges with the band and stretches
 * it DOWN. So every piece votes with its bottom edge, and each spot on the line takes a value from the
 * votes near it that leans upward (the 25th percentile): the too-low votes of underlined pieces are ignored
 * rather than averaged in, as long as most pieces nearby aren't underlined-and-touching.
 * (Tried and rejected: a straight line fitted through the votes. It followed the too-low votes more.)
 */
function measureLetterPieces(
  ink: Uint8Array,
  area: Area,
  words: OcrWord[],
  textHeight: number,
  { voteReach, voteQuantile }: Pick<DetectionSettings, 'voteReach' | 'voteQuantile'>,
): LetterPiece[] {
  const pieceWidth = textHeight;
  const measured = words.map((word) => {
    const count = Math.max(1, Math.round((word.bbox.x1 - word.bbox.x0) / pieceWidth));
    const step = (word.bbox.x1 - word.bbox.x0) / count;
    return Array.from({ length: count }, (_, i) => {
      const x0 = word.bbox.x0 + i * step;
      return { x0, x1: x0 + step, band: measureLetterBand(ink, area, x0, x0 + step, word.baseline, textHeight) };
    });
  });

  // Group the measurements by printed line (OCR's line numbers), each as points along the line.
  const lines = new Map<number, { points: { x: number; y: number }[]; x0: number; x1: number; fallback: number[] }>();
  words.forEach((word, w) => {
    const line = lines.get(word.lineIndex) ?? { points: [], x0: Infinity, x1: -Infinity, fallback: [] };
    line.x0 = Math.min(line.x0, word.bbox.x0);
    line.x1 = Math.max(line.x1, word.bbox.x1);
    line.fallback.push(word.baseline);
    for (const p of measured[w]) {
      if (!p.band) continue;
      if (Math.abs(p.band.bottom - word.baseline) <= textHeight * 0.5) {
        line.points.push({ x: (p.x0 + p.x1) / 2, y: p.band.bottom });
      }
    }
    lines.set(word.lineIndex, line);
  });

  // Then cover each whole line — including gaps between OCR's boxes, and a little past both ends, where OCR
  // often misses a word near the page edge — with short pieces. Each piece's baseline is the median of the
  // measurements near it, so one bad measurement is outvoted by its neighbours.
  const pieces: LetterPiece[] = [];
  const step = textHeight / 2;
  const reach = textHeight * voteReach;
  const beyondEnds = textHeight * 3; // OCR skips dashes and sometimes the first word near the spine
  for (const line of lines.values()) {
    const points = line.points.sort((a, b) => a.x - b.x);
    const fallback = median(line.fallback);
    for (let x0 = line.x0 - beyondEnds; x0 < line.x1 + beyondEnds; x0 += step) {
      const x = x0 + step / 2;
      let near = points.filter((p) => Math.abs(p.x - x) <= reach);
      if (near.length < 3) near = [...points].sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x)).slice(0, 3);
      // Far-away votes are no good on a tilted line; then OCR's own estimate for the line is safer.
      const votes = near.filter((p) => Math.abs(p.x - x) <= reach * 3).map((p) => p.y);
      pieces.push({ x0, x1: x0 + step, baseline: votes.length ? quantile(votes, voteQuantile) : fallback });
    }
  }
  return pieces;
}

function median(values: number[]): number {
  return quantile(values, 0.5);
}

/** The value that `fraction` of the values are below (0.5 = median). */
function quantile(values: number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

interface LetterBand {
  top: number; // image rows
  bottom: number;
}

/** The thickest run of ink-dense rows across columns x0..x1, near a baseline estimate (or null). */
function measureLetterBand(
  ink: Uint8Array,
  area: Area,
  left: number,
  right: number,
  baselineEstimate: number,
  textHeight: number,
): LetterBand | null {
  const x0 = Math.max(0, Math.round(left) - area.x);
  const x1 = Math.min(area.width, Math.round(right) - area.x);
  const yTop = Math.max(0, Math.round(baselineEstimate - textHeight * 0.9) - area.y);
  const yBottom = Math.min(area.height - 1, Math.round(baselineEstimate + textHeight * 0.6) - area.y);
  if (x1 - x0 < 3 || yBottom <= yTop) return null;

  let best: LetterBand | null = null;
  let runTop = -1;
  for (let y = yTop; y <= yBottom + 1; y++) {
    let count = 0;
    if (y <= yBottom) for (let x = x0; x < x1; x++) count += ink[y * area.width + x];
    const dense = y <= yBottom && count / (x1 - x0) >= 0.2;
    if (dense && runTop < 0) runTop = y;
    if (!dense && runTop >= 0) {
      if (!best || y - runTop > best.bottom - best.top) best = { top: runTop, bottom: y };
      runTop = -1;
    }
  }
  if (!best || best.bottom - best.top < textHeight * 0.25) return null;
  return { top: best.top + area.y, bottom: best.bottom + area.y };
}

/**
 * OCR sometimes reads a pencil line itself as a "word" (e.g. "08" with low confidence). Blanking around such
 * a word would erase the very underline we want, so only trust words that look like real text.
 */
function isRealWord(word: OcrWord): boolean {
  const letters = (word.text.match(/\p{L}/gu) ?? []).length;
  return letters >= 1 && (word.confidence >= 0.5 || letters >= 3);
}

/**
 * Blanks out the letters themselves, using the letter pieces measured above, so only marks *under* the text remain.
 *
 * Why: inside a word, the photo's slight blur fills the tiny gaps between neighbouring letters, so a row of
 * pixels through a word can look like one long horizontal stroke. On test pages, most false alarms sat
 * inside the letters, while real underlines sit at or below the baseline. Two steps:
 *
 *  1. Letter pieces that poke below the baseline — serif feet, the tails of g/p/q, commas — are ink blobs
 *     that touch a letter body but are narrower than any underline. Remove those blobs entirely.
 *     (An underline drawn touching the letters joins them all into one *long* blob, so it survives.)
 *  2. Erase the letters along every printed line: from a letter's height above the baseline down to
 *     `margin` above it.
 */
function ignoreLetters(
  ink: Uint8Array,
  area: Area,
  pieces: LetterPiece[],
  margin: number,
  letterHeight: number,
  minLength: number,
): void {
  const { width } = area;
  const body = new Uint8Array(ink.length);
  for (const piece of pieces) {
    const x0 = Math.max(0, Math.floor(piece.x0) - area.x);
    const x1 = Math.min(width, Math.ceil(piece.x1) - area.x);
    // Blank from the baseline up by a letter's height — not from the top of OCR's box: on real photos Tesseract
    // often stretches a box *upward* to swallow the pencil line under the previous line of text.
    const y0 = Math.max(0, Math.floor(piece.baseline - letterHeight) - area.y);
    const y1 = Math.min(area.height, Math.round(piece.baseline - margin) - area.y);
    for (let y = y0; y < y1; y++) body.fill(1, y * width + x0, y * width + x1);
  }

  for (const blob of findBlobs(ink, area)) {
    const narrow = blob.maxX - blob.minX + 1 < minLength;
    if (narrow && blob.runs.some((r) => body.subarray(r.y * width + r.x0, r.y * width + r.x1).includes(1))) {
      for (const r of blob.runs) ink.fill(0, r.y * width + r.x0, r.y * width + r.x1);
    }
  }
  for (let i = 0; i < ink.length; i++) if (body[i]) ink[i] = 0;
}

// ---------------------------------------------------------------------------------------------------------
// 4. Long horizontal strokes

/**
 * Keeps only ink that runs horizontally for at least `minLength` pixels.
 *
 * A hand-drawn line isn't perfectly level: it slopes and wobbles, so in any single row of pixels it breaks
 * into short dashes. To forgive that, we first smear the ink up and down by `slack` pixels — a pixel counts
 * as inked if there's ink within `slack` rows of it. A gently sloping line becomes a solid band that runs a
 * long way along each row, while letters stay what they are: lots of short pieces with gaps between them.
 * (This "keep only long runs" step is what image-processing books call a morphological *opening* with a
 * horizontal line.)
 */
function findLongStrokes(ink: Uint8Array, area: Area, slack: number, minLength: number): Uint8Array {
  const { width, height } = area;

  // Smear vertically: running count of ink in a window of 2×slack+1 rows, column by column.
  const smeared = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    let inWindow = 0;
    for (let y = 0; y < Math.min(slack, height); y++) inWindow += ink[y * width + x];
    for (let y = 0; y < height; y++) {
      const enter = y + slack;
      const leave = y - slack - 1;
      if (enter < height) inWindow += ink[enter * width + x];
      if (leave >= 0) inWindow -= ink[leave * width + x];
      smeared[y * width + x] = inWindow > 0 ? 1 : 0;
    }
  }

  // Keep runs of at least minLength along each row.
  const strokes = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let runStart = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && smeared[row + x] === 1;
      if (on && runStart < 0) runStart = x;
      if (!on && runStart >= 0) {
        if (x - runStart >= minLength) strokes.fill(1, row + runStart, row + x);
        runStart = -1;
      }
    }
  }
  return strokes;
}

// ---------------------------------------------------------------------------------------------------------
// 5. Separate strokes, and rejoining broken ones

interface Run {
  y: number;
  x0: number;
  x1: number; // exclusive
}
interface Blob {
  runs: Run[];
  minX: number;
  maxX: number;
}

/**
 * Splits a 1-bit picture into separate connected blobs. Works on horizontal runs rather than single pixels
 * (much faster): runs in neighbouring rows that overlap belong to the same blob.
 */
function findBlobs(pixels: Uint8Array, area: Area): Blob[] {
  const { width, height } = area;
  const runs: Run[] = [];
  const parent: number[] = [];
  const find = (g: number): number => {
    while (parent[g] !== g) g = parent[g] = parent[parent[g]];
    return g;
  };

  let previousRow: number[] = []; // indexes into runs
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && pixels[y * width + x] === 1;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        const index = runs.length;
        runs.push({ y, x0: start, x1: x });
        parent.push(index);
        for (const above of previousRow) {
          // Touching diagonally counts too (x0 - 1 / x1 + 1).
          if (runs[above].x0 <= x && start <= runs[above].x1) parent[find(index)] = find(above);
        }
        row.push(index);
        start = -1;
      }
    }
    previousRow = row;
  }

  const blobs = new Map<number, Blob>();
  runs.forEach((run, i) => {
    const g = find(i);
    const blob = blobs.get(g) ?? { runs: [], minX: Infinity, maxX: -Infinity };
    blob.runs.push(run);
    blob.minX = Math.min(blob.minX, run.x0);
    blob.maxX = Math.max(blob.maxX, run.x1 - 1);
    blobs.set(g, blob);
  });
  return [...blobs.values()];
}

/** Splits the stroke pixels into separate strokes and describes each as a straight line. */
function groupStrokes(
  strokes: Uint8Array,
  area: Area,
  slack: number,
  darkness: Uint8Array,
  maxThickness: number,
  maxSlope: number,
): StrokeSegment[] {
  const segments: StrokeSegment[] = [];
  for (const blob of findBlobs(strokes, area)) {
    const { minX, maxX } = blob;
    const length = maxX - minX + 1;

    // For each column of the stroke: how many of its pixels are in that column, and their average height.
    const columnCount = new Float64Array(length);
    const columnSumY = new Float64Array(length);
    let pixels = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const r of blob.runs) {
      for (let x = r.x0; x < r.x1; x++) {
        columnCount[x - minX]++;
        columnSumY[x - minX] += r.y;
      }
      pixels += r.x1 - r.x0;
      minY = Math.min(minY, r.y);
      maxY = Math.max(maxY, r.y);
    }

    // The smearing added `slack` rows above and below; take that back off to estimate the real thickness.
    const thickness = Math.max(1, pixels / length - 2 * slack);
    if (thickness > maxThickness) continue;

    // Fit a straight line through the column centres ("least squares": the line that keeps the total
    // squared vertical distance to those centres as small as possible).
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < length; i++) {
      if (!columnCount[i]) continue;
      const x = minX + i;
      const y = columnSumY[i] / columnCount[i];
      n++;
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
    }
    const denominator = n * sxx - sx * sx;
    const slope = Math.abs(denominator) < 1e-9 ? 0 : (n * sxy - sx * sy) / denominator;
    const intercept = (sy - slope * sx) / n;
    const yAt = (x: number) => intercept + slope * x;

    // A line must be roughly level, and only as tall as its thickness plus its tilt. Anything else is a
    // blob that happens to contain long rows (e.g. two em dashes stacked on consecutive lines).
    if (Math.abs(slope) > maxSlope) continue;
    const lineHeight = thickness + 2 * slack + Math.abs(slope) * length;
    if (maxY - minY + 1 > lineHeight * 1.5 + 2) continue;

    const profile = darknessAlong(darkness, area, minX, maxX, yAt, thickness / 2 + slack);
    segments.push({
      x0: minX + area.x,
      y0: yAt(minX) + area.y,
      x1: maxX + area.x,
      y1: yAt(maxX) + area.y,
      thickness,
      darkness: profile.median,
      evenness: profile.median > 0 ? profile.low / profile.median : 0,
    });
  }
  return segments.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/**
 * Walks along the line and, at every other column, takes the darkest pixel within `reach` of it.
 * Returns the median of those (how dark the stroke is) and the 10th percentile (how dark its faintest
 * stretches are), both 0–1.
 */
function darknessAlong(
  darkness: Uint8Array,
  area: Area,
  x0: number,
  x1: number,
  yAt: (x: number) => number,
  reach: number,
): { median: number; low: number } {
  const samples: number[] = [];
  for (let x = x0; x <= x1; x += 2) {
    const yc = Math.round(yAt(x));
    let darkest = 0;
    for (let y = Math.max(0, Math.floor(yc - reach)); y <= Math.min(area.height - 1, Math.ceil(yc + reach)); y++) {
      darkest = Math.max(darkest, darkness[y * area.width + x]);
    }
    samples.push(darkest / 255);
  }
  if (!samples.length) return { median: 0, low: 0 };
  samples.sort((a, b) => a - b);
  return { median: samples[Math.floor(samples.length / 2)], low: samples[Math.floor(samples.length * 0.1)] };
}

/**
 * Reconnects pieces of one stroke: where the pencil skipped, or a long sloping line drifted out of the
 * smearing window and got cut in two. Two pieces are joined if the second starts shortly after the first
 * ends (or overlaps it a little) at about the same height.
 */
function joinBrokenStrokes(segments: StrokeSegment[], maxGap: number, slack: number): StrokeSegment[] {
  const pieces = [...segments].sort((a, b) => a.x0 - b.x0);
  let joinedSomething = true;
  while (joinedSomething) {
    joinedSomething = false;
    outer: for (let i = 0; i < pieces.length; i++) {
      for (let j = 0; j < pieces.length; j++) {
        if (i === j) continue;
        const a = pieces[i];
        const b = pieces[j];
        const gap = b.x0 - a.x1;
        if (gap > maxGap || b.x0 < a.x0 || b.x1 <= a.x1) continue; // b must continue a to the right
        const heightAtJoin = Math.abs(a.y1 - lineY(b, Math.max(b.x0, a.x1)));
        if (heightAtJoin > Math.max(a.thickness, b.thickness) + 2 * slack) continue;

        const la = a.x1 - a.x0;
        const lb = b.x1 - b.x0;
        pieces[i] = {
          x0: a.x0,
          y0: a.y0,
          x1: b.x1,
          y1: b.y1,
          thickness: (a.thickness * la + b.thickness * lb) / (la + lb),
          darkness: (a.darkness * la + b.darkness * lb) / (la + lb),
          evenness: Math.min(a.evenness, b.evenness),
        };
        pieces.splice(j, 1);
        joinedSomething = true;
        break outer;
      }
    }
  }
  return pieces.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** Height of a segment's line at horizontal position x. */
export function lineY(segment: StrokeSegment, x: number): number {
  if (segment.x1 === segment.x0) return segment.y0;
  return segment.y0 + ((x - segment.x0) / (segment.x1 - segment.x0)) * (segment.y1 - segment.y0);
}
