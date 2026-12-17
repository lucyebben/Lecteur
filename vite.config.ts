import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { handleTranslate } from './api/translate.ts'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), devApi(loadEnv(mode, process.cwd(), ''))],
}))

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
