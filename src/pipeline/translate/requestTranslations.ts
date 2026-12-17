// The app's side of translation: talks to our server function (api/translate.ts), which holds the DeepL key.
import type { TranslateResponse } from './translateApi';

export type TranslationProblem = 'no-key' | 'offline' | 'failed';

export class TranslationError extends Error {
  readonly problem: TranslationProblem;
  constructor(problem: TranslationProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

const ENDPOINT = '/api/translate';
const TIMEOUT_MS = 15_000;
let lastWarmUp = 0;

/**
 * Wakes the server function up ahead of time. Serverless functions that haven't been used for a while take a
 * moment to start ("cold start"); calling this when OCR begins means the function is already running by the
 * time phrases are ready, a few seconds later. Costs one tiny request; repeated calls within a minute are skipped.
 */
export function warmUpTranslation(): void {
  if (!navigator.onLine || Date.now() - lastWarmUp < 60_000) return;
  lastWarmUp = Date.now();
  fetch(ENDPOINT, { method: 'GET' }).catch(() => {}); // fire and forget: failures here don't matter
}

/**
 * Translates French phrases into English in ONE request. `context` is the text around the phrases, which helps
 * DeepL choose the right meaning ("bâtie en escargot" about a town, not a snail); it isn't translated itself.
 */
export async function requestTranslations(phrases: string[], context: string): Promise<TranslateResponse> {
  if (!navigator.onLine) throw new TranslationError('offline', 'You’re offline. Phrases will translate when you’re back online.');

  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phrases, context }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new TranslationError('offline', 'Couldn’t reach the translation service. Are you online?');
  }

  const data = (await response.json().catch(() => ({}))) as Partial<TranslateResponse> & { error?: string };
  if (response.ok && data.translations) return data as TranslateResponse;
  if (data.error === 'no-key') {
    throw new TranslationError('no-key', 'Translation isn’t set up yet: add your DeepL key to .env.local (see README).');
  }
  throw new TranslationError('failed', data.error ?? `Translation failed (error ${response.status}).`);
}
