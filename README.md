# Lecteur

Visit: https://lectrice.vercel.app

Meaning "reader" in English, _Lecteur_ is a new tool for learning French vocabulary from physical books. Reading a
book in a foreign language is among the best ways to develop the rich vocabulary of a native speaker, but manually
translating every unknown word and phrase can be tedious, distracting, and discouraging. Instead of looking up each of
your annotations by hand (or using Google Lens, which spoils the entire page), stay immersed in your reading with
Lecteur. Underline unknown words in pencil as you read, and upload a photo of the whole page when you're done.
Lecteur then compiles a list of in-context translations for every annotation and saves them to a personal library,
for your study.

Reading the page and finding your underlines happen entirely in your browser; your photos never leave your device.
Only the underlined phrases, with a few words of surrounding context, are sent out to be translated (by DeepL). Your
library is stored only on your device, in your browser's built-in database (IndexedDB), and the app keeps working
offline, apart from translation, which catches up when you're back online.

See [`docs/PLAN.md`](docs/PLAN.md) for the architecture, decisions, and how it was built.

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

## Putting it online (Vercel)

Vercel builds and hosts the app straight from GitHub, and redeploys automatically every time `main` changes.

1. Go to https://vercel.com and sign up with your GitHub account.
2. **Add New… → Project**, and import the `Lecteur` repository. Vercel recognises it as a Vite app; leave the
   build settings as they are.
3. Before deploying, open **Environment Variables** and add two:
   - `DEEPL_API_KEY`: your DeepL key (the same one as in `.env.local`).
   - `APP_PASSWORD`: a password you make up. It stops strangers who find the address from using up your DeepL
     allowance.
4. Click **Deploy**. After a minute you get an address like `https://lecteur-xyz.vercel.app`.
5. Open that address on your phone, then **Reglos → Translation password**: type the password from step 3 and Save
   (once per device). **Test translation** should now work.
6. On iPhone: in Safari, **Share → Add to Home Screen**. Lecteur then opens full-screen like an app, and Safari won't
   clear its data after a week of not using it.

Your library lives in each browser's own storage, separately for each address: pages you added at
`localhost:5173` won't appear on the Vercel address. To move them: **Reglos → Export library** on one, then
**Reglos → Import library** on the other.

To test the finished build on your computer exactly as Vercel will serve it:

```bash
npm run build
```

```bash
npm run preview
```

## Offline and backups

- **Offline:** after the online app has been opened once (and stayed open for a few seconds), it works without a
  connection: opening, adding pages, reading text, finding underlines. Reglos → Offline shows whether this device is
  ready. Phrases found offline are translated automatically when the device is back online. (Offline support exists
  only in the built app — online, or `npm run preview` — not in `npm run dev`.)
- **Backups:** Reglos → Export library saves everything (photos, text, phrases, translations) as one file; on an
  iPhone it opens the share sheet, so choose "Save to Files". Import library adds the pages from a backup; pages
  already on the device are left as they are.
