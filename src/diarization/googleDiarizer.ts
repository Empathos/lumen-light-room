import type { DiarizedTurn } from '../types/room'
import type { BufferedDiarizeRequest, BufferedDiarizer } from './types'

/**
 * Phase 1 client for /api/diarize (server-side gemini-3.5-transcribe or
 * voice-enrolled gemini-2.5-flash). Keeps GEMINI_API_KEY strictly on the server.
 */
export class GoogleBufferedDiarizer implements BufferedDiarizer {
  constructor(private readonly endpoint = '/api/diarize') {}

  async diarize(req: BufferedDiarizeRequest): Promise<DiarizedTurn[]> {
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64: req.audioBase64,
        mimeType: req.mimeType,
        speakers: req.speakers.map((s) => ({
          id: s.id,
          displayName: s.displayName,
          enrolledClipBase64: s.enrolledClipBase64,
        })),
      }),
    })
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`Diarization request failed (${res.status}): ${text}`)
    }
    const data = (await res.json()) as { turns?: DiarizedTurn[] }
    return data.turns ?? []
  }
}
