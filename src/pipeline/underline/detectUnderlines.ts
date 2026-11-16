// Finds pencil underline strokes in a page photo. Pure functions: pixels in, line segments out.
//
// The big idea: letters are built from *short* pieces of ink (stems, bowls, crossbars), while an underline is
// one *long, flat* stroke. So we keep only ink that runs horizontally for longer than a letter could, and
// throw the rest away. Darkness only matters for telling ink from paper — not for telling pencil from print.
//
// Pipeline (each step is a function below):
//   1. measureTextSize     how big the text is in this photo, from the OCR word boxes (sets every other size)
//   2. findInk             which pixels are noticeably darker than the paper *around them*
//      ignoreLetters       blank out each OCR word's letters: everything above its baseline, plus any letter
//                          pieces that poke below it (serif feet, tails of g/p/q, commas)
//   3. findLongStrokes     keep only ink that runs horizontally for longer than a letter
//   4. groupStrokes        join touching stroke pixels into separate strokes; fit a straight line to each
//   5. joinBrokenStrokes   reconnect a stroke that the pencil skipped across or that crossed a gap
//
// This file only finds *lines*. Deciding which words a line underlines happens in milestone 5.
import type { OcrWord, StrokeSegment } from '../../types/models';

export type { StrokeSegment };

export const UNDERLINE_ALGORITHM = 'long-strokes v1';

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
  maxSlope: 0.12, //           steepest a stroke may be (0.12 ≈ 7°): pages tilt a little in photos, never a lot
  maxJoinGap: 0.7, //          × text height: largest gap bridged when reconnecting a broken stroke
  bodyMargin: 0, //            × text height: letter bodies are blanked down to this far above the baseline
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

  const area = textArea(words, textHeight, image);
  const darkness = measureDarkness(image, area, textHeight);
  const ink = findInk(darkness, settings.inkDarkness);
  const minLength = Math.round(textHeight * settings.minStrokeLength);
  ignoreLetters(ink, area, words, textHeight * settings.bodyMargin, minLength);
  watch?.('darkness', darkness, area);
  watch?.('ink', ink, area);
  const slack = Math.max(1, Math.round(textHeight * settings.verticalSlack));
  const strokes = findLongStrokes(ink, area, slack, minLength);
  watch?.('strokes', strokes, area);
  const segments = groupStrokes(strokes, area, slack, darkness, textHeight * settings.maxThickness, settings.maxSlope);
  return {
    segments: joinBrokenStrokes(segments, textHeight * settings.maxJoinGap, slack),
    textHeight,
  };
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

/** A rectangle of the image, plus its width/height for indexing arrays that cover only that rectangle. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Only search where the text is (plus a margin), so the table, page edges and shadows are ignored. */
function textArea(words: OcrWord[], textHeight: number, image: GrayImage): Area {
  const x0 = Math.max(0, Math.floor(Math.min(...words.map((w) => w.bbox.x0)) - textHeight));
  const y0 = Math.max(0, Math.floor(Math.min(...words.map((w) => w.bbox.y0)) - textHeight * 0.5));
  const x1 = Math.min(image.width, Math.ceil(Math.max(...words.map((w) => w.bbox.x1)) + textHeight));
  const y1 = Math.min(image.height, Math.ceil(Math.max(...words.map((w) => w.bbox.y1)) + textHeight));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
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

/**
 * Blanks out the letters themselves, using the word boxes from OCR, so only marks *under* the text remain.
 *
 * Why: inside a word, the photo's slight blur fills the tiny gaps between neighbouring letters, so a row of
 * pixels through a word can look like one long horizontal stroke. On test pages, most false alarms sat
 * inside the letters, while real underlines sit at or below the baseline. Two steps:
 *
 *  1. Letter pieces that poke below the baseline — serif feet, the tails of g/p/q, commas — are ink blobs
 *     that touch a letter body but are narrower than any underline. Remove those blobs entirely.
 *     (An underline drawn touching the letters joins them all into one *long* blob, so it survives.)
 *  2. Erase each word's body: from the top of its box down to `margin` above its baseline.
 */
function ignoreLetters(ink: Uint8Array, area: Area, words: OcrWord[], margin: number, minLength: number): void {
  const { width } = area;
  const body = new Uint8Array(ink.length);
  for (const word of words) {
    const x0 = Math.max(0, Math.floor(word.bbox.x0) - area.x);
    const x1 = Math.min(width, Math.ceil(word.bbox.x1) - area.x);
    const y0 = Math.max(0, Math.floor(word.bbox.y0) - area.y);
    const y1 = Math.min(area.height, Math.round(word.baseline - margin) - area.y);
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
// 3. Long horizontal strokes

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
// 4. Separate strokes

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

// ---------------------------------------------------------------------------------------------------------
// 5. Broken strokes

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
