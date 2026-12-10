import type { FlowNodeKind } from '../types/room'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function wrapLines(text: string, maxChars = 22, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ['']
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (candidate.length <= maxChars) {
      current = candidate
    } else {
      if (current) lines.push(current)
      current = word
      if (lines.length === maxLines - 1) break
    }
  }
  if (current && lines.length < maxLines) lines.push(current)
  return lines
}

/**
 * Generates a crisp, self-contained SVG flowchart object stencil parameterized
 * by node kind, speaker accent color, and label. Mirrors Lumen Light Beyond's
 * Patch artifact model so every node is a discrete, directly manipulable object.
 */
export function renderFlowNodeSvg(
  kind: FlowNodeKind,
  label: string,
  color: string,
  w: number,
  h: number,
): string {
  const lines = wrapLines(label, kind === 'decision' ? 16 : 22, 3)
  const lineHeight = 16
  const startY = h / 2 - ((lines.length - 1) * lineHeight) / 2 + 5
  const textEls = lines
    .map(
      (line, idx) =>
        `<text x="${w / 2}" y="${startY + idx * lineHeight}" text-anchor="middle" fill="#eef2ff" font-family="Inter, system-ui, sans-serif" font-size="13" font-weight="600">${escapeXml(line)}</text>`,
    )
    .join('')

  const fill = 'rgba(15, 23, 42, 0.92)'
  let shape = ''

  switch (kind) {
    case 'start':
    case 'end': {
      const rx = Math.round(h / 2)
      shape = `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${rx}" ry="${rx}" fill="${fill}" stroke="${color}" stroke-width="2.5" />`
      break
    }
    case 'decision': {
      const mx = w / 2
      const my = h / 2
      shape = `<polygon points="${mx},3 ${w - 3},${my} ${mx},${h - 3} 3,${my}" fill="${fill}" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" />`
      break
    }
    case 'note': {
      shape = `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="8" fill="rgba(30, 41, 59, 0.85)" stroke="${color}" stroke-width="1.75" stroke-dasharray="6 4" />`
      break
    }
    case 'process':
    default: {
      shape = `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="12" fill="${fill}" stroke="${color}" stroke-width="2" />`
      break
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${shape}${textEls}</svg>`
}
