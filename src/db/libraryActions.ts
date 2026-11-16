// Everything that *changes* the library: adding/deleting pages, saving/deleting phrases.
// Views call these instead of touching the database directly, so the rules (like "deleting a page
// also deletes its phrases") live in one place.
import type { Page, Phrase } from '../types/models';
import { preparePhoto } from '../pipeline/image/preparePhoto';
import { OCR_ENGINE, recognizeText, type OcrProgress } from '../pipeline/ocr/recognizeText';
import { createId } from '../utils/createId';
import { db } from './database';

/** Turns a photo file into a saved page. Returns the new page's id. */
export async function addPageFromPhoto(file: File): Promise<string> {
  const photo = await preparePhoto(file);
  const page: Page = {
    id: createId(),
    title: defaultTitle(),
    createdAt: Date.now(),
    image: photo.image,
    thumbnail: photo.thumbnail,
    width: photo.width,
    height: photo.height,
    status: 'new',
  };
  await db.pages.add(page);
  void requestPersistentStorage();
  return page.id;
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
  const words = await recognizeText(page.id, page.image, onProgress);
  console.info(`OCR: ${words.length} words in ${((performance.now() - startedAt) / 1000).toFixed(1)} s`);

  await db.transaction('rw', db.ocrResults, db.pages, async () => {
    // OCR takes a while; if the page was deleted in the meantime, don't save results for it.
    if (!(await db.pages.get(page.id))) return;
    await db.ocrResults.put({ pageId: page.id, engine: OCR_ENGINE, createdAt: Date.now(), words });
    await db.pages.update(page.id, { status: 'text-recognized' });
  });
  return words.length;
}

export async function renamePage(pageId: string, title: string): Promise<void> {
  await db.pages.update(pageId, { title });
}

/** Deletes a page *and* everything that belongs to it, all-or-nothing. */
export async function deletePage(pageId: string): Promise<void> {
  // A transaction means: if any of these three deletes fails, none of them happen.
  // Without it, a crash halfway through could leave orphaned phrases pointing at a page that's gone.
  await db.transaction('rw', db.pages, db.ocrResults, db.phrases, async () => {
    await db.phrases.where('pageId').equals(pageId).delete();
    await db.ocrResults.delete(pageId);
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
