import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { loadEnv } from 'vite'
import {
  handleDescribeImage,
  handleDiarize,
  handleGenerateFlowchart,
  handleHealth,
  handleLiveToken,
  type RoomServerEnv,
} from './backend'

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

export function roomDevPlugin(): Plugin {
  let env: RoomServerEnv = {}
  return {
    name: 'lumen-light-room-dev-api',
    configResolved(config) {
      const loaded = loadEnv(config.mode, config.root, '')
      env = {
        GEMINI_API_KEY: loaded.GEMINI_API_KEY || process.env.GEMINI_API_KEY,
        GEMINI_LIVE_MODEL: loaded.GEMINI_LIVE_MODEL || process.env.GEMINI_LIVE_MODEL,
        GEMINI_DIARIZE_MODEL: loaded.GEMINI_DIARIZE_MODEL || process.env.GEMINI_DIARIZE_MODEL,
        GEMINI_FLOWCHART_MODEL: loaded.GEMINI_FLOWCHART_MODEL || process.env.GEMINI_FLOWCHART_MODEL,
        LIVEKIT_URL: loaded.LIVEKIT_URL || process.env.LIVEKIT_URL,
        LIVEKIT_API_KEY: loaded.LIVEKIT_API_KEY || process.env.LIVEKIT_API_KEY,
        LIVEKIT_API_SECRET: loaded.LIVEKIT_API_SECRET || process.env.LIVEKIT_API_SECRET,
        SPEECHMATICS_API_KEY: loaded.SPEECHMATICS_API_KEY || process.env.SPEECHMATICS_API_KEY,
      }
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] ?? ''
        if (!url.startsWith('/api/')) return next()

        try {
          if (url === '/api/health' && req.method === 'GET') {
            const out = handleHealth(env)
            return sendJson(res, out.status, out.body)
          }
          if (url === '/api/live-token' && req.method === 'POST') {
            const out = await handleLiveToken(env)
            return sendJson(res, out.status, out.body)
          }
          if (url === '/api/diarize' && req.method === 'POST') {
            const body = await readJsonBody(req)
            const out = await handleDiarize(env, body)
            return sendJson(res, out.status, out.body)
          }
          if (url === '/api/flowchart/generate' && req.method === 'POST') {
            const body = await readJsonBody(req)
            const out = await handleGenerateFlowchart(env, body)
            return sendJson(res, out.status, out.body)
          }
          if (url === '/api/image/describe' && req.method === 'POST') {
            const body = await readJsonBody(req)
            const out = await handleDescribeImage(env, body)
            return sendJson(res, out.status, out.body)
          }
          return sendJson(res, 404, { error: `Unknown API route: ${url}` })
        } catch (err) {
          return sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Invalid request payload',
          })
        }
      })
    },
  }
}
