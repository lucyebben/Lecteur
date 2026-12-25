// Translating phrases: check this device's cache first, send whatever's left to DeepL in one request, and write
// each translation into its phrase. Kept apart from libraryActions.ts because it's the one part that goes online.
import type { Phrase } from '../types/models';
import { requestTranslations } from '../pipeline/translate/requestTranslations';
import { db } from './database';

export interface TranslationOutcome {
  translated: number; // phrases that now have a translation
  fromCache: number; // of those, how many came from this device without going online
  ms: number; // total time taken
}

/** The cache key: the phrase plus its context, since the same words can mean different things in different sentences. */
function translationKey(phrase: Pick<Phrase, 'text' | 'contextBefore' | 'contextAfter'>): string {
  return [phrase.text, phrase.contextBefore, phrase.contextAfter].join('\n');
}

/**
 * Fills in missing translations for the given phrases. Phrases that already have one are skipped.
 *
 * `whenSaved` lets the caller start this BEFORE the phrases have finished saving: the request to DeepL goes out
 * straight away, and only the final write waits for the save. That overlap is a big part of why translations
 * appear almost as soon as the phrases do.
 *
 * A translation is only written if, by the time it arrives, the phrase still has the same text and still has no
 * translation — so it never overwrites an edit you made in the meantime.
 */
export async function translatePhrases(phrases: Phrase[], whenSaved?: Promise<unknown>): Promise<TranslationOutcome> {
  const started = performance.now();
  const todo = phrases.filter((p) => p.text.trim() && !p.translation);
  if (todo.length === 0) return { translated: 0, fromCache: 0, ms: 0 };

  // 1. This device's cache.
  const cached = await db.translations.bulkGet(todo.map(translationKey));
  const results = new Map<string, string>(); // phrase id → translation
  todo.forEach((p, i) => {
    const hit = cached[i];
    if (hit) results.set(p.id, hit.translation);
  });
  const fromCache = results.size;

  // 2. Everything else in a single request. The context sent along is each phrase's own sentence fragment.
  const missing = todo.filter((p) => !results.has(p.id));
  const fetched: Phrase[] = [];
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50); // DeepL takes at most 50 texts per request
    const context = batch.map((p) => `${p.contextBefore} ${p.text} ${p.contextAfter}`.trim()).join('\n').slice(0, 6000);
    const { translations, deeplMs } = await requestTranslations(batch.map((p) => p.text), context);
    console.info(`Translation: ${batch.length} phrases from DeepL in ${deeplMs} ms (DeepL's part)`);
    batch.forEach((p, k) => results.set(p.id, translations[k]));
    fetched.push(...batch);
  }

  // 3. Write them in — once the phrases are saved.
  await whenSaved;
  let translated = 0;
  await db.transaction('rw', [db.phrases, db.translations, db.pages], async () => {
    const pageIds = new Set<string>();
    for (const p of todo) {
      const current = await db.phrases.get(p.id);
      const translation = results.get(p.id);
      if (!current || !translation || current.text !== p.text || current.translation) continue;
      await db.phrases.update(p.id, { translation });
      pageIds.add(p.pageId);
      translated++;
    }
    await db.translations.bulkPut(
      fetched.map((p) => ({ key: translationKey(p), text: p.text, translation: results.get(p.id)!, provider: 'deepl', createdAt: Date.now() })),
    );
    // A page whose phrases are all translated has finished the last processing step.
    for (const pageId of pageIds) {
      const onPage = await db.phrases.where('pageId').equals(pageId).toArray();
      const page = await db.pages.get(pageId);
      if (page?.status === 'phrases-found' && onPage.every((p) => p.translation)) {
        await db.pages.update(pageId, { status: 'translated' });
      }
    }
  });

  const ms = Math.round(performance.now() - started);
  console.info(`Translation: ${translated} phrases written (${fromCache} from this device's cache) in ${ms} ms total`);
  return { translated, fromCache, ms };
}

/** Translates every phrase on a page that doesn't have a translation yet (the "Translate phrases" button). */
export async function translatePagePhrases(pageId: string): Promise<TranslationOutcome> {
  return translatePhrases(await db.phrases.where('pageId').equals(pageId).toArray());
}

/**
 * Translates every phrase in the library that doesn't have a translation yet — e.g. ones found while offline.
 * Called when the app opens and whenever the device comes back online. Does nothing (and no network request)
 * when everything is already translated.
 */
export async function translateAllPending(): Promise<TranslationOutcome> {
  if (!navigator.onLine) return { translated: 0, fromCache: 0, ms: 0 };
  const pending = await db.phrases.filter((p) => !p.translation && p.text.trim() !== '').toArray();
  return translatePhrases(pending);
}
