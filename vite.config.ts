import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { handleTranslate } from './api/translate.ts'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), devApi(loadEnv(mode, process.cwd(), '')), offlineSupport()],
}))

/**
 * Makes the app work offline, with a service worker: a small script the browser runs between the app and the
 * network, which keeps copies of the app's files on the device and serves them when there's no connection.
 * vite-plugin-pwa writes it for us at build time (`npm run build`); it's off during `npm run dev`.
 *
 *  - The app itself (HTML, scripts, styles, icons) is saved to the device as soon as the app is first opened,
 *    and refreshed automatically when a new version is deployed.
 *  - Tesseract's files (public/tesseract/) are saved the first time they're loaded ("cache first" from then on).
 *    There are three builds of the OCR engine and each device only ever uses one, so saving them on use costs
 *    ~4.6 MB instead of ~12 MB. The app loads the engine once in the background soon after opening (see
 *    prepareOcrForOffline), so OCR works offline even before you've first used it.
 *  - /api/translate always goes to the network: translations need DeepL, and are cached in the app's database.
 */
function offlineSupport() {
  return VitePWA({
    registerType: 'autoUpdate', // a new deploy replaces the old version by itself
    injectRegister: 'auto',
    manifest: false, // we ship our own: public/manifest.webmanifest
    workbox: {
      globPatterns: ['**/*.{js,css,html,png,webmanifest}'],
      globIgnores: ['tesseract/**'],
      navigateFallback: '/index.html', // app addresses like /pages/… open the app, offline too
      navigateFallbackDenylist: [/^\/api\//],
      runtimeCaching: [
        {
          urlPattern: ({ url }) => url.pathname.startsWith('/tesseract/'),
          handler: 'CacheFirst',
          options: { cacheName: 'lecteur-ocr-files' },
        },
      ],
    },
  })
}

/**
 * During `npm run dev` and `npm run preview`, answers /api/translate with the same code Vercel runs in production (api/translate.ts),
 * so there's one translation function, not two to keep in sync. `env` holds the settings from .env.local
 * (like DEEPL_API_KEY); they stay here on the dev server and are never sent to the browser.
 */
function devApi(env: Record<string, string>): Plugin {
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const response = await handleTranslate(await toRequest(req), env)
    res.statusCode = response.status
    response.headers.forEach((value, name) => res.setHeader(name, value))
    res.end(await response.text())
  }
  return {
    name: 'lecteur-dev-api',
    // `npm run dev`, and `npm run preview` (which serves the finished build, as Vercel will)
    configureServer(server) {
      server.middlewares.use('/api/translate', answer)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/translate', answer)
    },
  }
}

/** Turns Node's request object into a standard web Request, which is what api/translate.ts expects. */
async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(name, value)
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  return new Request(`http://${req.headers.host}/api/translate`, {
    method: req.method,
    headers,
    body: hasBody ? Buffer.concat(chunks) : undefined,
  })
}
