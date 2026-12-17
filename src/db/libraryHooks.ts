// Everything that *reads* the library, as React hooks.
//
// useLiveQuery runs a database query and then watches it: whenever something changes the data that
// query read (an upload, a deleted phrase, a rename — even from another tab), the component re-renders
// with the fresh result. That's why no screen has to "refresh" anything after saving.
//
// While a query is still loading, these return `undefined`. Each screen shows a short "Loading…" then.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './database';

/** All pages, newest first. */
export function usePages() {
  return useLiveQuery(() => db.pages.orderBy('createdAt').reverse().toArray());
}

/** One page. `null` means "finished loading, but there's no page with that id". */
export function usePage(pageId: string) {
  return useLiveQuery(async () => (await db.pages.get(pageId)) ?? null, [pageId]);
}

/**
 * One page's photo and thumbnail (`null` = finished loading, but none found). This query only reads the
 * photos table, which is never rewritten, so the Blobs it returns stay valid while you're on the page.
 */
export function usePagePhoto(pageId: string) {
  return useLiveQuery(async () => (await db.pagePhotos.get(pageId)) ?? null, [pageId]);
}

/** OCR words for one page (an empty list if OCR hasn't run yet). */
export function useOcrWords(pageId: string) {
  return useLiveQuery(async () => (await db.ocrResults.get(pageId))?.words ?? [], [pageId]);
}

/** Pencil strokes found on one page (an empty list if detection hasn't run yet). */
export function useUnderlineStrokes(pageId: string) {
  return useLiveQuery(async () => (await db.underlineResults.get(pageId))?.segments ?? [], [pageId]);
}

/** Phrases on one page, in the order they were added. */
export function usePhrasesForPage(pageId: string) {
  return useLiveQuery(() => db.phrases.where('pageId').equals(pageId).sortBy('createdAt'), [pageId]);
}

/** Every phrase in the library. */
export function useAllPhrases() {
  return useLiveQuery(() => db.phrases.toArray());
}

/** How many phrases each page has, as a page id → count lookup (for the library grid). */
export function usePhraseCounts() {
  return useLiveQuery(async () => {
    const counts = new Map<string, number>();
    await db.phrases.each((phrase) => counts.set(phrase.pageId, (counts.get(phrase.pageId) ?? 0) + 1));
    return counts;
  });
}
