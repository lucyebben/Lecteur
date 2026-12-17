// The core data shapes of the app. Every view and the database (src/db/database.ts) use these.
// They follow the data model in docs/PLAN.md.

/** A rectangle in image pixel coordinates (origin = top-left of the photo). */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How far a page has gotten through the processing pipeline. */
export type PageStatus = 'new' | 'text-recognized' | 'phrases-found' | 'translated';

/** One photographed book page. */
export interface Page {
  id: string;
  title: string;
  createdAt: number; // milliseconds since 1970 (what Date.now() returns)
  width: number; // size of the photo in pixels — OCR boxes and the overlay use this coordinate system
  height: number;
  status: PageStatus;
}

/**
 * A page's photo, stored separately from the Page record and never rewritten after it's saved.
 *
 * Why separate: Safari has a quirk where rewriting a database record that holds a Blob (a photo) makes every
 * copy of that Blob already in use go dead — a broken "?" image and failed processing until a page refresh.
 * A page's status and title change often; its photo never does. Keeping them apart means the photo record
 * is written exactly once.
 */
export interface PagePhoto {
  pageId: string;
  image: Blob; // the photo, already rotated upright and resized (see src/pipeline/image/preparePhoto.ts)
  thumbnail: Blob; // small version for the library grid
}

/** Everything OCR found on one page. Stored separately from the page so the list view stays fast. */
export interface OcrResult {
  pageId: string;
  engine: string; // which OCR engine + version produced this, so old results can be re-run later
  createdAt: number;
  words: OcrWord[];
}

/** A pencil stroke found by underline detection: a straight line from (x0, y0) to (x1, y1) in image pixels. */
export interface StrokeSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  thickness: number; // pixels
  darkness: number; // 0–1: how much darker than the paper, typically (median along its length)
  evenness: number; // 0–1: how steady that darkness is along the stroke (10th percentile ÷ median)
}

/** All pencil strokes found on one page (milestone 4). Which words they underline is worked out later. */
export interface UnderlineResult {
  pageId: string;
  algorithm: string; // which detector version produced this, so pages can be re-checked after improvements
  createdAt: number;
  textHeight: number; // the text size the detector measured, in pixels (useful for debugging)
  segments: StrokeSegment[];
}

/**
 * A translation kept on this device, so the same phrase in the same context is never sent to DeepL twice
 * (and stays readable offline). Keyed by the phrase together with its context, because the same words can
 * mean different things in different sentences.
 */
export interface CachedTranslation {
  key: string; // phrase + context, see translationKey() in src/db/translationActions.ts
  text: string;
  translation: string;
  provider: string; // e.g. "deepl"
  createdAt: number;
}

/** One word found by OCR, with where it sits on the photo. */
export interface OcrWord {
  id: string;
  text: string;
  confidence: number; // 0–1, how sure the OCR engine is
  bbox: Box;
  // The y-position (in image pixels) of the line the letters *sit on*, measured at the word's middle.
  // Unlike the bottom of bbox, it ignores the tails of g, p, q, y. Underline detection (milestone 4)
  // looks for pencil just below this line. Measured per word, so it follows a line that curves near the spine.
  baseline: number;
  lineIndex: number; // which printed line the word is on (0 = top line), counted down the whole page
}

/** An underlined (or manually selected) word or phrase. */
export interface Phrase {
  id: string;
  pageId: string;
  text: string; // the French, e.g. "serrant contre elle"
  wordIds: string[]; // which OcrWords make it up (empty for a phrase typed in by hand)
  contextBefore: string; // ~6 words before, for reading in context
  contextAfter: string; // ~6 words after
  translation: string; // English; empty string = not translated yet
  source: 'detected' | 'manual'; // found by underline detection, or added by you
  createdAt: number;
}
