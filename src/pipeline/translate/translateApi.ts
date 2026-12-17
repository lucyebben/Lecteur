// The shape of the conversation between the app and the translation function (api/translate.ts).
// Types only, so both sides — the browser app and the server function — can share this one definition.

/** What the app sends: the phrases to translate, and text around them that helps DeepL pick the right sense. */
export interface TranslateRequest {
  phrases: string[];
  context: string;
}

/** What comes back: one translation per phrase, in the same order, and how long DeepL itself took. */
export interface TranslateResponse {
  translations: string[];
  deeplMs: number;
}
