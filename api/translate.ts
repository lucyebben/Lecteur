// The one piece of Lecteur that runs on a server: it holds the DeepL key and forwards phrases to DeepL.
//
// Why a server at all: any key inside the app itself can be read by anyone who opens the browser's developer
// tools, and DeepL refuses calls made directly from web pages for exactly that reason. So the app sends phrases
// here, this function adds the key, and passes them on. Photos never come here — only the phrases and a few
// words of context around them.
//
// The same file runs in two places:
//   - on Vercel, as a serverless function at /api/translate (Vercel calls the GET/POST exports below);
//   - during `npm run dev`, through a small Vite plugin in vite.config.ts that calls handleTranslate().
//
// Settings (environment variables — never in the code):
//   DEEPL_API_KEY   your DeepL key. Locally, put it in .env.local; on Vercel, in the project's settings.
//   APP_PASSWORD    optional but strongly recommended once the app is online: requests must carry this password
//                   (the app sends what you typed in Reglos). Without it, anyone who finds the address could use
//                   up your DeepL allowance. Leave it unset for local development.
//   DEEPL_API_URL   optional, for testing against a fake DeepL. Normally chosen from the key: free-plan keys
//                   end in ":fx" and use api-free.deepl.com; paid keys use api.deepl.com.

import { createHash, timingSafeEqual } from 'node:crypto';
import type { TranslateRequest, TranslateResponse } from '../src/pipeline/translate/translateApi.ts';

// Limits, so a stranger who finds this address can't push large amounts of text through your DeepL quota.
const MAX_PHRASES = 50; //          DeepL's own limit per request
const MAX_PHRASE_LENGTH = 300; //   characters; an underlined phrase is a few words
const MAX_CONTEXT_LENGTH = 6000; // characters; context isn't charged by DeepL, but keep requests small

type Env = Record<string, string | undefined>;

/** A GET is a wake-up call: it starts the function (if it was asleep) so the real request is answered fast. */
export function GET(): Response {
  return new Response(null, { status: 204 });
}

export function POST(request: Request): Promise<Response> {
  return handleTranslate(request, process.env);
}

export async function handleTranslate(request: Request, env: Env): Promise<Response> {
  if (request.method === 'GET') return GET();
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  // Only answer the app itself. Browsers always say which site a request comes from, and other sites can't
  // fake that.
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== request.headers.get('host')) return json({ error: 'Not allowed.' }, 403);

  // And only someone who knows the password (if one is set). This is what stops a person calling the function
  // from outside a browser, where the check above doesn't apply.
  if (env.APP_PASSWORD && !sameText(request.headers.get('x-lecteur-password') ?? '', env.APP_PASSWORD)) {
    return json({ error: 'password' }, 401);
  }

  const key = env.DEEPL_API_KEY;
  if (!key) return json({ error: 'no-key' }, 503);

  let body: TranslateRequest;
  try {
    body = (await request.json()) as TranslateRequest;
  } catch {
    return json({ error: 'The request wasn’t valid JSON.' }, 400);
  }
  const { phrases, context } = body;
  if (
    !Array.isArray(phrases) ||
    phrases.length === 0 ||
    phrases.length > MAX_PHRASES ||
    phrases.some((p) => typeof p !== 'string' || p.length === 0 || p.length > MAX_PHRASE_LENGTH) ||
    (context !== undefined && (typeof context !== 'string' || context.length > MAX_CONTEXT_LENGTH))
  ) {
    return json({ error: 'Too many phrases, a phrase that’s empty or too long, or too much context.' }, 400);
  }

  const base = env.DEEPL_API_URL ?? (key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com');
  const started = Date.now();
  let deepl: Response;
  try {
    deepl = await fetch(`${base}/v2/translate`, {
      method: 'POST',
      headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: phrases, // all of a page's phrases in ONE request: one round trip instead of one per phrase
        source_lang: 'FR',
        target_lang: 'EN-US',
        context: context || undefined, // guides the translation; isn't itself translated or charged
      }),
    });
  } catch {
    return json({ error: 'Couldn’t reach DeepL.' }, 502);
  }
  const deeplMs = Date.now() - started;

  if (!deepl.ok) {
    // Pass on what kind of problem it was, without DeepL's raw reply (which might echo the key's details).
    const reason = deepl.status === 403 ? 'DeepL rejected the key.' : deepl.status === 456 ? 'DeepL quota used up.' : `DeepL error ${deepl.status}.`;
    return json({ error: reason }, 502);
  }
  const result = (await deepl.json()) as { translations?: { text: string }[] };
  const translations = (result.translations ?? []).map((t) => t.text);
  if (translations.length !== phrases.length) return json({ error: 'DeepL returned the wrong number of translations.' }, 502);

  return json({ translations, deeplMs } satisfies TranslateResponse, 200);
}

/**
 * Compares the password without leaking, through timing, how many characters were right. Both sides are hashed
 * first so they're the same length, which timingSafeEqual requires.
 */
function sameText(a: string, b: string): boolean {
  const hash = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(hash(a), hash(b));
}

function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
