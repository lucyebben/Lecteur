// The core data shapes of the app. Every view and (later) the database use these.
// They follow the data model in docs/PLAN.md, trimmed to what the UI skeleton needs.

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
  imageUrl: string; // milestone 2: the photo becomes a Blob in IndexedDB; this becomes a URL made from it
  width: number; // photo size in pixels — the overlay boxes are drawn in this coordinate system
  height: number;
  status: PageStatus;
}

/** One word found by OCR, with where it sits on the photo. */
export interface OcrWord {
  id: string;
  text: string;
  confidence: number; // 0–1, how sure the OCR engine is
  bbox: Box;
  lineIndex: number; // which printed line the word is on (0 = top line)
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
