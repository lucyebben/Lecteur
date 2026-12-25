// Export and import: the whole library as one backup file.
//
// Why: everything lives only in this browser on this device. A backup protects against losing it (clearing
// website data, a lost phone), and it's how a library moves to another device — or another address, since each
// web address has its own storage (a library at localhost isn't visible at the online address).
//
// The file is JSON: plain text, one file. Photos are stored inside it as text ("data URLs", base64), which makes
// them about a third bigger than the photos themselves, but keeps the backup a single file that needs no zip
// library to read or write.
import type { CachedTranslation, OcrResult, Page, Phrase, UnderlineResult } from '../types/models';
import { db } from './database';

const FORMAT = 'lecteur-backup';
const FORMAT_VERSION = 1;

interface PhotoAsText {
  pageId: string;
  image: string; // data URL
  thumbnail: string; // data URL
}

interface Backup {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  pages: Page[];
  photos: PhotoAsText[];
  ocrResults: OcrResult[];
  underlineResults: UnderlineResult[];
  phrases: Phrase[];
  translations: CachedTranslation[];
}

/** The whole library as a backup file. */
export async function exportLibrary(): Promise<File> {
  const [pages, photos, ocrResults, underlineResults, phrases, translations] = await Promise.all([
    db.pages.toArray(),
    db.pagePhotos.toArray(),
    db.ocrResults.toArray(),
    db.underlineResults.toArray(),
    db.phrases.toArray(),
    db.translations.toArray(),
  ]);
  const backup: Backup = {
    format: FORMAT,
    version: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    pages,
    photos: await Promise.all(
      photos.map(async (p) => ({ pageId: p.pageId, image: await toDataUrl(p.image), thumbnail: await toDataUrl(p.thumbnail) })),
    ),
    ocrResults,
    underlineResults,
    phrases,
    translations,
  };
  const date = new Date().toISOString().slice(0, 10);
  return new File([JSON.stringify(backup)], `lecteur-backup-${date}.json`, { type: 'application/json' });
}

export interface ImportOutcome {
  added: number; // pages added
  skipped: number; // pages already on this device, left as they are
}

/**
 * Adds the pages in a backup file to this device's library. Pages that are already here (same page) are left
 * untouched, so importing the same backup twice is harmless and never overwrites your edits.
 */
export async function importLibrary(file: File): Promise<ImportOutcome> {
  let backup: Backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    throw new Error('That file isn’t a Lecteur backup (it couldn’t be read).');
  }
  if (backup?.format !== FORMAT || !Array.isArray(backup.pages)) throw new Error('That file isn’t a Lecteur backup.');
  if (backup.version > FORMAT_VERSION) throw new Error('This backup was made by a newer version of Lecteur.');

  // Turn the photos back into binary first, outside the database transaction (it only allows database work).
  const photos = new Map<string, { image: Blob; thumbnail: Blob }>();
  for (const p of backup.photos ?? []) {
    photos.set(p.pageId, { image: await fromDataUrl(p.image), thumbnail: await fromDataUrl(p.thumbnail) });
  }

  let added = 0;
  let skipped = 0;
  const tables = [db.pages, db.pagePhotos, db.ocrResults, db.underlineResults, db.phrases, db.translations];
  await db.transaction('rw', tables, async () => {
    const existing = new Set(await db.pages.toCollection().primaryKeys());
    const newPageIds = new Set<string>();
    for (const page of backup.pages) {
      if (existing.has(page.id)) {
        skipped++;
        continue;
      }
      const photo = photos.get(page.id);
      if (!photo) continue; // a page without its photo is no use
      await db.pages.add(page);
      await db.pagePhotos.add({ pageId: page.id, ...photo });
      newPageIds.add(page.id);
      added++;
    }
    const forNewPages = <T extends { pageId: string }>(rows: T[] | undefined) =>
      (rows ?? []).filter((row) => newPageIds.has(row.pageId));
    await db.ocrResults.bulkPut(forNewPages(backup.ocrResults));
    await db.underlineResults.bulkPut(forNewPages(backup.underlineResults));
    await db.phrases.bulkPut(forNewPages(backup.phrases));
    // Cached translations aren't tied to a page; adding them all only saves future trips to DeepL.
    await db.translations.bulkPut(backup.translations ?? []);
  });
  return { added, skipped };
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function fromDataUrl(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob(); // the browser decodes data URLs itself
}
