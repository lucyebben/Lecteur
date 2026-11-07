# Lecteur

A local-first web app for learning French vocabulary from physical books: photograph a page you've underlined,
and Lecteur finds the underlined words (OCR + computer vision, all in your browser), translates them, and saves
them to a personal library.

**Status:** milestone 1 of 8 — the UI skeleton, running on mock data. See [`docs/PLAN.md`](docs/PLAN.md) for the
architecture, decisions, and milestone plan.

## Running it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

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
