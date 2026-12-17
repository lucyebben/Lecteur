import type { OcrWord, Phrase } from '../types/models';
import { mainTextWords, stripEdgePunctuation } from '../pipeline/match/findUnderlinedPhrases';
import { createId } from './createId';

export { stripEdgePunctuation };

/** How many words of surrounding text to keep on each side of a phrase. */
export const CONTEXT_WORD_COUNT = 6;

/**
 * Builds a Phrase from a set of OCR words: joins their text and grabs the surrounding context.
 * Used by the sample pages, and by the tap-to-select feature on the page view.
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
  const textOf = (words: OcrWord[]) => words.map((w) => w.text).join(' ');

  // Context comes from this page's own words only — not fragments of the facing page caught in the photo.
  const pageWords = mainTextWords(allWords);
  const context = pageWords.some((w) => w.id === allWords[indexes[0]].id) ? pageWords : allWords;
  const first = context.findIndex((w) => w.id === allWords[indexes[0]].id);
  const lastFound = context.findIndex((w) => w.id === allWords[indexes[indexes.length - 1]].id);
  const last = lastFound === -1 ? first : lastFound;

  return {
    id: createId(),
    pageId,
    text: stripEdgePunctuation(textOf(indexes.map((i) => allWords[i]))),
    wordIds: indexes.map((i) => allWords[i].id),
    contextBefore: textOf(context.slice(Math.max(0, first - CONTEXT_WORD_COUNT), first)),
    contextAfter: textOf(context.slice(last + 1, last + 1 + CONTEXT_WORD_COUNT)),
    translation: '',
    source,
    createdAt: Date.now(),
  };
}
