// Three sample pages in different stages of processing, for trying the app before real OCR exists.
//
// Nothing loads them automatically: your library starts empty, and the "Load sample pages" button in
// Reglages calls addSamplePages() below. They're saved to the database exactly like real pages
// (the drawn image even goes through the same photo preparation as an upload), so the rest of the
// app can't tell them apart.

import type { Page } from '../types/models';
import { db } from '../db/database';
import { deletePage } from '../db/libraryActions';
import { preparePhoto } from '../pipeline/image/preparePhoto';
import { buildPhraseFromWords } from '../utils/phraseHelpers';
import { drawSamplePage, type SamplePageSpec } from './drawSamplePage';

interface SampleEntry {
  page: Pick<Page, 'id' | 'title' | 'status'> & { ageInMs: number };
  spec: SamplePageSpec;
  translations: string[]; // one per underlined phrase; '' = not translated yet
}

const DAY = 24 * 60 * 60 * 1000;
const entries: SampleEntry[] = [
  {
    page: { id: 'sample-1', title: 'Le port, p. 12', ageInMs: 3 * DAY, status: 'translated' },
    spec: {
      pageNumber: 12,
      text:
        "Le matin où tout commença, la brume recouvrait encore le port. Margot descendit l'escalier en silence, " +
        "serrant contre elle une lettre qu'elle n'avait pas osé ouvrir. Sur le quai, les pêcheurs démêlaient " +
        'leurs filets sans lever les yeux. Elle s’arrêta devant la vieille boulangerie, dont la vitrine était ' +
        'embuée, et hésita un long moment avant d’entrer. L’odeur du pain chaud lui rappela soudain son enfance, ' +
        'les dimanches chez sa grand-mère, et ce chagrin sourd qu’elle croyait avoir oublié.',
      underlined: ['brume', 'serrant contre elle', 'démêlaient leurs filets', 'embuée', 'chagrin sourd'],
    },
    translations: ['mist', 'holding tight against her', 'were untangling their nets', 'fogged up', 'dull sorrow'],
  },
  {
    page: { id: 'sample-2', title: "L'étranger du café, p. 31", ageInMs: 1 * DAY, status: 'phrases-found' },
    spec: {
      pageNumber: 31,
      text:
        "Personne ne savait exactement d'où venait l'inconnu. Il avait loué la chambre au-dessus du café et payait " +
        'toujours d’avance, en pièces soigneusement empilées. Les habitués le dévisageaient à la dérobée, mais il ' +
        'ne semblait pas s’en apercevoir. Chaque soir, il s’asseyait près de la fenêtre et griffonnait dans un ' +
        'carnet usé jusqu’à la corde. Un jour, le patron lui demanda ce qu’il écrivait. L’homme sourit, referma ' +
        'le carnet et répondit qu’il tenait le compte de ses regrets.',
      underlined: ['à la dérobée', 'griffonnait', 'usé jusqu’à la corde', 'le compte de ses regrets'],
    },
    translations: ['', '', '', ''],
  },
  {
    page: { id: 'sample-3', title: 'La pluie, p. 58', ageInMs: 2 * 60 * 60 * 1000, status: 'new' },
    spec: {
      pageNumber: 58,
      text:
        'La pluie tombait depuis trois jours sans interruption. Dans la maison, les volets claquaient au moindre ' +
        'coup de vent, et le vieux chien refusait de quitter sa place près du poêle. Margot relisait la lettre ' +
        'pour la dixième fois, cherchant entre les lignes un sens qui lui échappait encore.',
      underlined: ['volets claquaient', 'poêle', 'lui échappait'],
    },
    translations: ['', '', ''],
  },
];

/**
 * Saves the sample pages (with their OCR words and phrases) into the database.
 * Safe to run more than once: it first removes any earlier copy, so you get a clean reset.
 */
export async function addSamplePages(): Promise<void> {
  const now = Date.now();

  for (const entry of entries) {
    const drawing = drawSamplePage(entry.page.id, entry.spec);
    const photo = await preparePhoto(drawing.svg);
    const { ageInMs, ...pageFields } = entry.page;

    await deletePage(entry.page.id);
    await db.pages.add({ ...pageFields, createdAt: now - ageInMs, width: photo.width, height: photo.height });
    await db.pagePhotos.add({ pageId: entry.page.id, image: photo.image, thumbnail: photo.thumbnail });

    // A 'new' page hasn't been through OCR yet, so it has no words or phrases.
    if (entry.page.status === 'new') continue;

    await db.ocrResults.put({ pageId: entry.page.id, engine: 'sample', createdAt: now, words: drawing.words });
    await db.phrases.bulkAdd(
      drawing.underlinedWordIds.map((ids, i) => ({
        ...buildPhraseFromWords(entry.page.id, drawing.words, ids, 'detected'),
        translation: entry.translations[i],
        createdAt: now + i, // keeps phrases in reading order
      })),
    );
  }
}
