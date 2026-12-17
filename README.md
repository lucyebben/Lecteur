# Lecteur

A local-first web app for learning French vocabulary from physical books: photograph a page you've underlined,
and Lecteur finds the underlined words (OCR + computer vision, all in your browser), translates them, and saves
them to a personal library.

**Status:** milestone 6 of 8. Add photos of underlined pages, read their text with OCR, and find the underlined
phrases, all in your browser; the phrases are then translated into English in the background (needs a DeepL key,
see below). See [`docs/PLAN.md`](docs/PLAN.md) for the
architecture, decisions, and milestone plan.

## Running it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

(Run `npm install` again whenever a pull adds new packages. `npm run dev` also copies Tesseract's engine and
French language data into `public/tesseract/` each time it starts.)

```bash
npm run dev
```

Then open http://localhost:5173.

### Trying it on your phone

Your phone and computer must be on the same Wi-Fi network.

```bash
npm run dev:phone
```

Vite prints a "Network" address such as `http://192.168.1.20:5173`. Open that address on your phone.

### Setting up translation (DeepL)

Translation uses DeepL through a small server function (`api/translate.ts`), so your key never reaches the browser.

1. Get a free DeepL API key at https://www.deepl.com/pro-api (the free plan covers 500,000 characters a month;
   free keys end in `:fx`).
2. In the project folder, copy `.env.example` to a new file named `.env.local`, and put your key after
   `DEEPL_API_KEY=`. Git ignores `.env.local`, so the key is never committed.
3. Restart `npm run dev` (it reads `.env.local` when it starts).
4. Check it in the app: **Reglos → Test translation** shows a sample translation and how long it took.

Without a key everything else still works; phrases just stay "Not translated yet".
