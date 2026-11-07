// Mock data for the UI skeleton: three pages in different stages of processing.
//
// Every view gets its data through the small functions at the bottom of this file. In milestone 2
// those get replaced by real IndexedDB (Dexie) queries, and the views barely need to change.

import type { OcrWord, Page, Phrase } from '../types/models';
import { buildPhraseFromWords } from '../utils/phraseHelpers';
import { drawMockPage, type MockPageSpec } from './drawMockPage';

interface MockEntry {
  page: Omit<Page, 'imageUrl' | 'width' | 'height'>;
  spec: MockPageSpec;
  translations: string[]; // one per underlined phrase; '' = not translated yet
}

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

const entries: MockEntry[] = [
  {
    page: { id: 'page-1', title: 'Le port, p. 12', createdAt: now - 3 * DAY, status: 'translated' },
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
    page: { id: 'page-2', title: "L'étranger du café, p. 31", createdAt: now - 1 * DAY, status: 'phrases-found' },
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
    page: { id: 'page-3', title: 'La pluie, p. 58', createdAt: now - 2 * 60 * 60 * 1000, status: 'new' },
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

// Build everything once, when the app starts.
const pages: Page[] = [];
const wordsByPage = new Map<string, OcrWord[]>();
const phrasesByPage = new Map<string, Phrase[]>();

for (const entry of entries) {
  const drawing = drawMockPage(entry.page.id, entry.spec);
  pages.push({ ...entry.page, imageUrl: drawing.imageUrl, width: drawing.width, height: drawing.height });

  // A 'new' page hasn't been through OCR yet, so it has no words or phrases.
  if (entry.page.status === 'new') continue;

  wordsByPage.set(entry.page.id, drawing.words);
  phrasesByPage.set(
    entry.page.id,
    drawing.underlinedWordIds.map((ids, i) => ({
      ...buildPhraseFromWords(entry.page.id, drawing.words, ids, 'detected'),
      translation: entry.translations[i],
    })),
  );
}

// ---- The data-access functions the views use ----

/** All pages, newest first. */
export function getAllPages(): Page[] {
  return [...pages].sort((a, b) => b.createdAt - a.createdAt);
}

export function getPage(pageId: string): Page | undefined {
  return pages.find((p) => p.id === pageId);
}

export function getWordsForPage(pageId: string): OcrWord[] {
  return wordsByPage.get(pageId) ?? [];
}

export function getPhrasesForPage(pageId: string): Phrase[] {
  return phrasesByPage.get(pageId) ?? [];
}

export function getAllPhrases(): Phrase[] {
  return [...phrasesByPage.values()].flat();
}
