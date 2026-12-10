import type { CanvasFlowPatch, SpeakerId } from '../types/room'

export interface InkPoint {
  x: number
  y: number
}

export type InkStroke = InkPoint[]

/**
 * Converts one or more freehand pointer strokes into a smoothed SVG
 * CanvasFlowPatch (ADR-0005 / LU-019 pattern). The resulting patch is a
 * first-class movable, selectable, connectable canvas object.
 */
export function strokesToInkPatch(
  strokes: readonly InkStroke[],
  options: {
    id: string
    speakerId: SpeakerId
    color: string
    strokeWidth?: number
  },
): CanvasFlowPatch | null {
  const nonEmpty = strokes.filter((s) => s.length > 0)
  if (nonEmpty.length === 0) return null

  const pad = 12
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const stroke of nonEmpty) {
    for (const pt of stroke) {
      if (pt.x < minX) minX = pt.x
      if (pt.y < minY) minY = pt.y
      if (pt.x > maxX) maxX = pt.x
      if (pt.y > maxY) maxY = pt.y
    }
  }

  const originX = Math.floor(minX - pad)
  const originY = Math.floor(minY - pad)
  const w = Math.max(32, Math.ceil(maxX - minX + pad * 2))
  const h = Math.max(32, Math.ceil(maxY - minY + pad * 2))
  const strokeWidth = options.strokeWidth ?? 3

  const pathEls = nonEmpty
    .map((stroke) => {
      if (stroke.length === 1) {
        const cx = (stroke[0].x - originX).toFixed(1)
        const cy = (stroke[0].y - originY).toFixed(1)
        return `<circle cx="${cx}" cy="${cy}" r="${strokeWidth / 2}" fill="${options.color}" />`
      }
      let d = `M ${(stroke[0].x - originX).toFixed(1)} ${(stroke[0].y - originY).toFixed(1)}`
      for (let i = 1; i < stroke.length - 1; i++) {
        const mx = ((stroke[i].x + stroke[i + 1].x) / 2 - originX).toFixed(1)
        const my = ((stroke[i].y + stroke[i + 1].y) / 2 - originY).toFixed(1)
        d += ` Q ${(stroke[i].x - originX).toFixed(1)} ${(stroke[i].y - originY).toFixed(1)} ${mx} ${my}`
      }
      const last = stroke[stroke.length - 1]
      d += ` L ${(last.x - originX).toFixed(1)} ${(last.y - originY).toFixed(1)}`
      return `<path d="${d}" fill="none" stroke="${options.color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`
    })
    .join('')

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${pathEls}</svg>`

  return {
    id: options.id,
    speakerId: options.speakerId,
    author: 'user',
    kind: 'ink',
    label: 'Hand-drawn sketch',
    bounds: { x: originX, y: originY, w, h },
    svg,
    color: options.color,
    tags: {
      'source.speaker': options.speakerId,
      'source.author': 'user',
      'source.flowKind': 'ink',
    },
  }
}

/**
 * Delegated async vision pre-read client (ADR-0005). Keeps image bytes off the
 * live Gemini Live voice channel by sending rasterized sketches over HTTP.
 */
export async function describeSketchOverHttp(
  imageBase64: string,
  mimeType = 'image/png',
  endpoint = '/api/image/describe',
): Promise<string> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, mimeType }),
  })
  if (!res.ok) {
    throw new Error(`Sketch recognition failed (${res.status})`)
  }
  const data = (await res.json()) as { description?: string }
  return data.description?.trim() || 'Hand-drawn sketch'
}
