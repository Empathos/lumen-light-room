import type { RoomSnapshot } from './roomStore'
import type { SpeakerProfile } from '../types/room'

function sanitizeMermaidId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, '_')
}

function escapeMermaidLabel(label: string): string {
  return label.replace(/"/g, "'")
}

/**
 * Exports the 3-speaker whiteboard session as a portable Markdown artifact
 * containing Mermaid flowcharts per speaker, recognized user sketches, and the
 * speaker-attributed transcript.
 */
export function buildSessionMarkdownExport(
  snapshot: RoomSnapshot,
  speakers: readonly SpeakerProfile[],
): string {
  const lines: string[] = [
    '# Lumen Light Room — Session Export',
    '',
    `Exported: ${new Date().toISOString()}`,
    '',
    '## Independent Speaker Flowcharts',
    '',
  ]

  for (const sp of speakers) {
    const lanePatches = snapshot.patches.filter(
      (p) => p.speakerId === sp.id && p.author === 'assistant',
    )
    const laneLinks = snapshot.links.filter((l) => l.speakerId === sp.id)
    if (lanePatches.length === 0) continue

    lines.push(`### ${sp.displayName}`)
    lines.push('')
    lines.push('```mermaid')
    lines.push('flowchart TD')
    for (const p of lanePatches) {
      const nid = sanitizeMermaidId(p.id)
      const lbl = escapeMermaidLabel(p.label)
      if (p.kind === 'decision') {
        lines.push(`    ${nid}{"${lbl}"}`)
      } else if (p.kind === 'start' || p.kind === 'end') {
        lines.push(`    ${nid}(["${lbl}"])`)
      } else {
        lines.push(`    ${nid}["${lbl}"]`)
      }
    }
    for (const l of laneLinks) {
      const from = sanitizeMermaidId(l.fromPatchId)
      const to = sanitizeMermaidId(l.toPatchId)
      if (l.label) {
        lines.push(`    ${from} -->|"${escapeMermaidLabel(l.label)}"| ${to}`)
      } else {
        lines.push(`    ${from} --> ${to}`)
      }
    }
    lines.push('```')
    lines.push('')
  }

  const sketches = snapshot.patches.filter((p) => p.author === 'user' && p.kind === 'ink')
  if (sketches.length > 0) {
    lines.push('## Hand-Drawn Sketches (Vision Recognized)')
    lines.push('')
    for (const sk of sketches) {
      const desc = sk.tags['ai.description'] || sk.label
      lines.push(`- **${sk.tags['source.speakerName'] || sk.speakerId}:** ${desc}`)
    }
    lines.push('')
  }

  if (snapshot.turns.length > 0) {
    lines.push('## Speaker-Attributed Transcript')
    lines.push('')
    for (const t of snapshot.turns) {
      lines.push(`- **${t.speakerLabel}:** ${t.text}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}
