// Everything that *changes* the library: adding/deleting pages, saving/deleting phrases.
// Views call these instead of touching the database directly, so the rules (like "deleting a page
// also deletes its phrases") live in one place.
import type { Page, Phrase } from '../types/models';
import { preparePhoto } from '../pipeline/image/preparePhoto';
import { OCR_ENGINE, recognizeText, type OcrProgress } from '../pipeline/ocr/recognizeText';
import { findUnderlineStrokes, UNDERLINE_ALGORITHM } from '../pipeline/underline/findUnderlineStrokes';
import { findUnderlinedPhrases } from '../pipeline/match/findUnderlinedPhrases';
import { warmUpTranslation } from '../pipeline/translate/requestTranslations';
import { buildPhraseFromWords } from '../utils/phraseHelpers';
import { translatePhrases } from './translationActions';
import { createId } from '../utils/createId';
import { db } from './database';

/** Turns a photo file into a saved page. Returns the new page's id. */
export async function addPageFromPhoto(file: File): Promise<string> {
  const photo = await preparePhoto(file);
  const page: Page = {
    id: createId(),
    title: defaultTitle(),
    createdAt: Date.now(),
    width: photo.width,
    height: photo.height,
    status: 'new',
  };
  await db.transaction('rw', db.pages, db.pagePhotos, async () => {
    await db.pages.add(page);
    await db.pagePhotos.add({ pageId: page.id, image: photo.image, thumbnail: photo.thumbnail });
  });
  void requestPersistentStorage();
  return page.id;
}

/**
 * A page's photo, read fresh from the database. Processing steps use this rather than a copy held by the
 * screen, so they always get a live one.
 */
async function readPhoto(pageId: string): Promise<Blob> {
  const photo = await db.pagePhotos.get(pageId);
  if (!photo) throw new Error('This page’s photo is missing.');
  return photo.image;
}

/** e.g. "Page du 16 nov., 14:32" — rename it to something like "Le port, p. 12" afterwards. */
function defaultTitle(): string {
  const when = new Date().toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Page du ${when}`;
}

/**
 * Runs OCR on a page and saves the words it finds. Returns how many words were found.
 * The page moves from 'new' to 'text-recognized'.
 */
export async function readPageText(page: Page, onProgress?: (progress: OcrProgress) => void): Promise<number> {
  const startedAt = performance.now();
  warmUpTranslation(); // wake the translation function now, so it's ready by the time phrases are found
  const words = await recognizeText(page.id, await readPhoto(page.id), onProgress);
  console.info(`OCR: ${words.length} words in ${((performance.now() - startedAt) / 1000).toFixed(1)} s`);

  await db.transaction('rw', [db.ocrResults, db.underlineResults, db.pages], async () => {
    // OCR takes a while; if the page was deleted in the meantime, don't save results for it.
    if (!(await db.pages.get(page.id))) return;
    await db.ocrResults.put({ pageId: page.id, engine: OCR_ENGINE, createdAt: Date.now(), words });
    // Strokes found earlier were measured against the old words' positions; they need finding again.
    await db.underlineResults.delete(page.id);
    await db.pages.update(page.id, { status: 'text-recognized' });
  });
  return words.length;
}

/**
 * Finds the underlined phrases on a page whose text has been read:
 *   1. look for pencil strokes in the photo (background worker)
 *   2. work out which words they underline, and group those into phrases
 *   3. save the strokes, and replace the page's automatically found phrases with the new ones
 *   4. start translating them in the background (see translatePhrases)
 * Phrases you added by hand are kept. The page moves on to 'phrases-found'. Returns how many phrases were found.
 */
export async function findPageUnderlines(page: Page): Promise<number> {
  const ocr = await db.ocrResults.get(page.id);
  if (!ocr) throw new Error('Read the page’s text first.');

  const startedAt = performance.now();
  const { segments, textHeight } = await findUnderlineStrokes(await readPhoto(page.id), ocr.words);
  const found = findUnderlinedPhrases(ocr.words, segments, textHeight);
  console.info(
    `Underlines: ${segments.length} strokes, ${found.length} phrases in ${((performance.now() - startedAt) / 1000).toFixed(1)} s`,
  );

  const now = Date.now();
  const phrases: Phrase[] = found.map((f, i) => ({
    ...buildPhraseFromWords(page.id, ocr.words, f.wordIds, 'detected'),
    text: f.text, // includes repairs like a hyphenated word rejoined
    createdAt: now + i, // keeps phrases in reading order
  }));

  const saved = db.transaction('rw', [db.underlineResults, db.pages, db.phrases], async () => {
    if (!(await db.pages.get(page.id))) return; // deleted while we were working
    await db.underlineResults.put({
      pageId: page.id,
      algorithm: UNDERLINE_ALGORITHM,
      createdAt: now,
      textHeight,
      segments,
    });
    await db.phrases.where('pageId').equals(page.id).filter((p) => p.source === 'detected').delete();
    await db.phrases.bulkAdd(phrases);
    await db.pages.update(page.id, { status: 'phrases-found' });
  });

  // Translate in the background, starting right now — in parallel with saving, not after it. Nobody waits for
  // this: each translation simply appears in its phrase card when it arrives. If it fails (offline, no key yet),
  // the phrases stay untranslated and the "Translate phrases" button can try again later.
  translatePhrases(phrases, saved).catch((error) => console.warn('Background translation:', error.message));

  await saved;
  return phrases.length;
}

export async function renamePage(pageId: string, title: string): Promise<void> {
  await db.pages.update(pageId, { title });
}

/** Deletes a page *and* everything that belongs to it, all-or-nothing. */
export async function deletePage(pageId: string): Promise<void> {
  // A transaction means: if any of these deletes fails, none of them happen.
  // Without it, a crash halfway through could leave orphaned phrases pointing at a page that's gone.
  await db.transaction('rw', [db.pages, db.pagePhotos, db.ocrResults, db.underlineResults, db.phrases], async () => {
    await db.phrases.where('pageId').equals(pageId).delete();
    await db.pagePhotos.delete(pageId);
    await db.ocrResults.delete(pageId);
    await db.underlineResults.delete(pageId);
    await db.pages.delete(pageId);
  });
}

/** Adds a new phrase, or replaces an existing one with the same id. */
export async function savePhrase(phrase: Phrase): Promise<void> {
  await db.phrases.put(phrase);
}

export async function updatePhrase(phraseId: string, changes: Partial<Phrase>): Promise<void> {
  await db.phrases.update(phraseId, changes);
}

export async function deletePhrase(phraseId: string): Promise<void> {
  await db.phrases.delete(phraseId);
}

/**
 * Asks the browser to never auto-delete our data when the device runs low on space.
 * Browsers decide for themselves whether to say yes (an installed home-screen app usually gets it).
 * Asking again once it's granted does nothing, so it's safe to call after every upload.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
