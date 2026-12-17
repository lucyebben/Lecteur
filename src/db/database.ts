// The app's local database: IndexedDB, through Dexie.
//
// IndexedDB stores *objects* (including binary Blobs like photos) in named "tables" — Dexie calls
// them tables, IndexedDB calls them object stores. Everything lives only in this browser on this device.
import Dexie, { type EntityTable } from 'dexie';
import type { CachedTranslation, OcrResult, Page, PagePhoto, Phrase, UnderlineResult } from '../types/models';

export const db = new Dexie('lecteur') as Dexie & {
  pages: EntityTable<Page, 'id'>;
  ocrResults: EntityTable<OcrResult, 'pageId'>;
  phrases: EntityTable<Phrase, 'id'>;
  underlineResults: EntityTable<UnderlineResult, 'pageId'>;
  pagePhotos: EntityTable<PagePhoto, 'pageId'>;
  translations: EntityTable<CachedTranslation, 'key'>;
};

// The schema. Each string lists the table's key first, then the fields we want to *look things up by*
// (an "index"). Other fields — the photo, the translation, etc. — are still stored; they just can't
// be searched on directly. Indexes are like a book's index: fast lookup, but you only make them for
// the terms you'll actually look up.
//
// When the schema changes later, we add db.version(2).stores({...}) below this — never edit version 1.
// Dexie then upgrades existing data on your device instead of losing it.
db.version(1).stores({
  pages: 'id, createdAt', //                 list pages newest-first
  ocrResults: 'pageId', //                   one per page, looked up by page
  phrases: 'id, pageId, createdAt', //       all phrases for one page
});

// Version 2 (milestone 4): adds the pencil strokes found on each page. Only the *new* table is listed;
// Dexie keeps the existing ones and their data as they were.
db.version(2).stores({
  underlineResults: 'pageId', //             one per page, looked up by page
});

// Version 3: photos move out of the page records into their own table, where they're written once and never
// rewritten (see PagePhoto in models.ts for the Safari quirk this avoids). The upgrade function runs once on
// each device that still has version 2 data: it copies every page's photo across, then removes it from the page.
db.version(3)
  .stores({
    pagePhotos: 'pageId', //                 one per page, looked up by page
  })
  .upgrade(async (tx) => {
    const pages = await tx.table('pages').toArray();
    for (const page of pages) {
      if (page.image) {
        await tx.table('pagePhotos').put({ pageId: page.id, image: page.image, thumbnail: page.thumbnail });
      }
    }
    await tx
      .table('pages')
      .toCollection()
      .modify((page) => {
        delete page.image;
        delete page.thumbnail;
      });
  });

// Version 4 (milestone 6): translations already fetched, kept on the device.
db.version(4).stores({
  translations: 'key', //                    looked up by phrase + context
});
