import type { OcrWord, Phrase } from '../types/models';
import { createId } from './createId';

/** How many words of surrounding text to keep on each side of a phrase. */
export const CONTEXT_WORD_COUNT = 6;

/** Removes punctuation stuck to the start/end of a word: "embuée," → "embuée", «Bonjour → Bonjour */
export function stripEdgePunctuation(text: string): string {
  return text.replace(/^[«"“(\[]+/u, '').replace(/[.,;:!?»"”)\]…]+$/u, '');
}

/**
 * Builds a Phrase from a set of OCR words: joins their text and grabs the surrounding context.
 * Used by the mock data now, and by the tap-to-select feature on the page view.
 */
export function buildPhraseFromWords(
  pageId: string,
  allWords: OcrWord[],
  wordIds: string[],
  source: Phrase['source'],
): Phrase {
  // Put the chosen words in reading order, whatever order they were tapped in.
  const indexes = wordIds
    .map((id) => allWords.findIndex((w) => w.id === id))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b);

  const first = indexes[0];
  const last = indexes[indexes.length - 1];
  const textOf = (words: OcrWord[]) => words.map((w) => w.text).join(' ');

  return {
    id: createId(),
    pageId,
    text: stripEdgePunctuation(textOf(indexes.map((i) => allWords[i]))),
    wordIds: indexes.map((i) => allWords[i].id),
    contextBefore: textOf(allWords.slice(Math.max(0, first - CONTEXT_WORD_COUNT), first)),
    contextAfter: textOf(allWords.slice(last + 1, last + 1 + CONTEXT_WORD_COUNT)),
    translation: '',
    source,
    createdAt: Date.now(),
  };
}
