// Turns pencil strokes + OCR words into underlined phrases. Pure functions: data in, data out.
//
//   1. findUnderlinedWords   a word is underlined if strokes lie under at least half of its width
//   2. groupIntoPhrases      neighbouring underlined words join into one phrase when the pencil continues
//                            across the space between them; a phrase can continue onto the next line
//   3. phraseText            the words' text, with words split across lines by a hyphen put back together
// (Only type imports here, so the lab tools can run this file directly in Node.)
import type { OcrWord, StrokeSegment } from '../../types/models';

/** Tuning knobs, relative to the text height (the typical word-box height on the page). */
export const MATCH_SETTINGS = {
  minCoverage: 0.5, //   fraction of a word's width that must have pencil under it
  bandAbove: 0.15, //    × text height: how far ABOVE a word's baseline a stroke may sit (baselines are estimates;
  //                     more lets strokes through the bottoms of letters count, e.g. a stray mark through "Les")
  bandBelow: 0.9, //     × text height: how far below the baseline a stroke may sit and still belong to this word
  //                     (the next line's letters start about 1.4 × text height below, so there's no overlap)
};

export interface FoundPhrase {
  wordIds: string[]; // the underlined words, in reading order
  text: string; // what to translate, e.g. "saignaient" for an underlined "gnaient," after "sai-"
}

export function findUnderlinedPhrases(
  words: OcrWord[],
  strokes: StrokeSegment[],
  textHeight: number,
  settings = MATCH_SETTINGS,
): FoundPhrase[] {
  if (!textHeight || strokes.length === 0) return [];
  const underlined = findUnderlinedWords(words, strokes, textHeight, settings);
  return groupIntoPhrases(words, underlined, strokes, textHeight, settings).map((indexes) => ({
    wordIds: indexes.map((i) => words[i].id),
    text: phraseText(words, indexes, textHeight),
  }));
}

// ---------------------------------------------------------------------------------------------------------
// 1. Which words are underlined

/** Indexes (into `words`) of the underlined words. */
export function findUnderlinedWords(
  words: OcrWord[],
  strokes: StrokeSegment[],
  textHeight: number,
  settings = MATCH_SETTINGS,
): Set<number> {
  const underlined = new Set<number>();
  words.forEach((word, i) => {
    if (!looksLikeText(word)) return;
    const coverage = coveredFraction(strokes, word.bbox.x0, word.bbox.x1, word.baseline, textHeight, settings);
    if (coverage >= settings.minCoverage) underlined.add(i);
  });
  return underlined;
}

/**
 * OCR sometimes reads a pencil line itself as a "word" (e.g. "08", 22% confident). It sits right on the
 * underline, so without this check it would be "underlined" too.
 */
function looksLikeText(word: OcrWord): boolean {
  const letters = (word.text.match(/\p{L}/gu) ?? []).length;
  return letters >= 1 && (word.confidence >= 0.5 || letters >= 3);
}

/**
 * Fraction of the columns x0..x1 that have a stroke passing through the band under a baseline:
 * from `bandAbove` above it to `bandBelow` below it.
 */
function coveredFraction(
  strokes: StrokeSegment[],
  x0: number,
  x1: number,
  baseline: number,
  textHeight: number,
  settings: typeof MATCH_SETTINGS,
): number {
  const top = baseline - settings.bandAbove * textHeight;
  const bottom = baseline + settings.bandBelow * textHeight;
  const nearby = strokes.filter((s) => s.x1 >= x0 && s.x0 <= x1);
  if (x1 - x0 < 1 || nearby.length === 0) return 0;

  let covered = 0;
  let columns = 0;
  for (let x = Math.ceil(x0); x <= x1; x++) {
    columns++;
    if (nearby.some((s) => s.x0 <= x && x <= s.x1 && between(strokeY(s, x), top, bottom))) covered++;
  }
  return columns ? covered / columns : 0;
}

function between(y: number, top: number, bottom: number): boolean {
  return y >= top && y <= bottom;
}

/** Height of a stroke's line at horizontal position x. */
function strokeY(s: StrokeSegment, x: number): number {
  return s.x1 === s.x0 ? s.y0 : s.y0 + ((x - s.x0) / (s.x1 - s.x0)) * (s.y1 - s.y0);
}

// ---------------------------------------------------------------------------------------------------------
// 2. Grouping into phrases

/**
 * Groups underlined words (indexes into `words`, which is in reading order) into phrases.
 *
 *  - Same printed line, next to each other: one phrase if the pencil continues across the space between them
 *    (at least half the gap covered). Two separate pencil strokes make two phrases.
 *  - Across a line break: a phrase that reaches the last word of a line continues onto the next line if that
 *    line's first word is underlined too (e.g. "allées / fleuries").
 */
export function groupIntoPhrases(
  words: OcrWord[],
  underlined: Set<number>,
  strokes: StrokeSegment[],
  textHeight: number,
  settings = MATCH_SETTINGS,
): number[][] {
  const lines = new LineRuns(words, textHeight);
  const phrases: number[][] = [];
  let current: number[] = [];

  for (let i = 0; i < words.length; i++) {
    if (!lines.contains(i)) continue; // fragments of the facing page: neither part of a phrase nor a break in one
    if (!underlined.has(i)) {
      if (current.length) phrases.push(current);
      current = [];
      continue;
    }
    const previous = current[current.length - 1];
    if (previous === undefined || !continuesFrom(words, previous, i, strokes, textHeight, settings)) {
      if (current.length) phrases.push(current);
      current = [];
    }
    current.push(i);
  }
  if (current.length) phrases.push(current);
  return phrases;
}

/** Does the underline under word `a` carry on to the next word `b`? */
function continuesFrom(
  words: OcrWord[],
  a: number,
  b: number,
  strokes: StrokeSegment[],
  textHeight: number,
  settings: typeof MATCH_SETTINGS,
): boolean {
  const left = words[a];
  const right = words[b];

  if (left.lineIndex !== right.lineIndex) {
    // A line break: continue only from the last word of one line to the first word of the next.
    const lines = new LineRuns(words, textHeight);
    return right.lineIndex === left.lineIndex + 1 && lines.last(left.lineIndex) === a && lines.first(right.lineIndex) === b;
  }

  // Same line: is the space between them underlined too? (Tiny or overlapping gaps count as continuous.)
  const gapStart = left.bbox.x1;
  const gapEnd = right.bbox.x0;
  if (gapEnd - gapStart < 2) return true;
  const baseline = (left.baseline + right.baseline) / 2;
  return coveredFraction(strokes, gapStart, gapEnd, baseline, textHeight, settings) >= 0.5;
}

// ---------------------------------------------------------------------------------------------------------
// 3. Phrase text

/**
 * The text to show and translate: the words joined with spaces, punctuation trimmed from the ends.
 * A word broken across lines with a hyphen ("sai-" / "gnaient,") is put back together ("saignaient"), even
 * when only one half was underlined — the whole word is what you'd look up.
 */
export function phraseText(words: OcrWord[], indexes: number[], textHeight: number): string {
  const lines = new LineRuns(words, textHeight);
  const parts = indexes.map((i) => words[i].text);
  const first = indexes[0];
  const last = indexes[indexes.length - 1];

  // First word continues a word hyphenated at the end of the previous line.
  const lineStart = lines.first(words[first].lineIndex) === first;
  const before = lines.last(words[first].lineIndex - 1);
  if (lineStart && before !== undefined && continuesHyphenated(words[before].text, parts[0])) {
    parts[0] = withoutHyphen(words[before].text) + parts[0];
  }
  // Last word is hyphenated and continues at the start of the next line.
  const lineEnd = lines.last(words[last].lineIndex) === last;
  const after = lines.first(words[last].lineIndex + 1);
  if (lineEnd && after !== undefined && continuesHyphenated(parts[parts.length - 1], words[after].text)) {
    parts[parts.length - 1] = withoutHyphen(parts[parts.length - 1]) + words[after].text;
  }
  // Inside the phrase, words split across a line break are joined too.
  const joined: string[] = [];
  parts.forEach((part, k) => {
    const previous = joined[joined.length - 1];
    const lineBreak = k > 0 && words[indexes[k]].lineIndex !== words[indexes[k - 1]].lineIndex;
    if (lineBreak && previous !== undefined && continuesHyphenated(previous, part)) {
      joined[joined.length - 1] = withoutHyphen(previous) + part;
    } else {
      joined.push(part);
    }
  });
  return stripEdgePunctuation(joined.join(' '));
}

/**
 * Is `start` + `rest` one word hyphenated across a line break? "sai-" + "gnaient," yes. Not when the hyphen is
 * in the middle of a word ("peut-être"), not a dash ("—"), and not when the next line starts with a capital:
 * French continues a broken word in lowercase, so "estompées-" + "Oui" is OCR misreading a full stop.
 */
function continuesHyphenated(start: string, rest: string): boolean {
  return /\p{L}[-‐]$/u.test(start) && /^\p{Ll}/u.test(rest);
}

/** Removes punctuation stuck to the start/end of a word: "embuée," → "embuée", «Bonjour → Bonjour */
export function stripEdgePunctuation(text: string): string {
  return text.replace(/^[«"“(\[]+/u, '').replace(/[.,;:!?»"”)\]…\-‐]+$/u, '');
}

function withoutHyphen(text: string): string {
  return text.replace(/[-‐]$/u, '');
}

// ---------------------------------------------------------------------------------------------------------
// Lines

/**
 * This page's own words, in reading order: without fragments of the facing page that OCR slotted into the
 * same lines (see LineRuns). Used for a phrase's surrounding context, so it doesn't pick up "ft" or "5"
 * from the next page over.
 */
export function mainTextWords(words: OcrWord[]): OcrWord[] {
  const heights = words.filter((w) => w.text.length >= 3).map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  if (heights.length === 0) return words;
  const lines = new LineRuns(words, heights[Math.floor(heights.length / 2)]);
  return words.filter((_, i) => lines.contains(i));
}

/**
 * The main run of words on each printed line. A photo of an open book often catches fragments of the facing
 * page, and OCR may put them on the same "line" as this page's words, past the spine. So we split each line
 * wherever two neighbouring words are far apart, and keep the run with the most words. "The first / last word
 * of a line" then means the first / last word of that run.
 */
class LineRuns {
  private runs = new Map<number, number[]>(); // line index → word indexes of its main run, left to right

  constructor(words: OcrWord[], textHeight: number) {
    const byLine = new Map<number, number[]>();
    words.forEach((w, i) => byLine.set(w.lineIndex, [...(byLine.get(w.lineIndex) ?? []), i]));
    for (const [line, indexes] of byLine) {
      const sorted = [...indexes].sort((a, b) => words[a].bbox.x0 - words[b].bbox.x0);
      const pieces: number[][] = [[sorted[0]]];
      for (let k = 1; k < sorted.length; k++) {
        const gap = words[sorted[k]].bbox.x0 - words[sorted[k - 1]].bbox.x1;
        if (gap > textHeight * 4) pieces.push([]); // the spine gap; dropped quotes («) can leave 2× gaps
        pieces[pieces.length - 1].push(sorted[k]);
      }
      this.runs.set(line, pieces.reduce((best, p) => (p.length > best.length ? p : best)));
    }
  }

  first(line: number): number | undefined {
    return this.runs.get(line)?.[0];
  }

  last(line: number): number | undefined {
    const run = this.runs.get(line);
    return run?.[run.length - 1];
  }

  contains(index: number): boolean {
    for (const run of this.runs.values()) if (run.includes(index)) return true;
    return false;
  }
}
