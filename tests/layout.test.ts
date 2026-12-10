import { describe, expect, it } from 'vitest'
import { layoutSpeakerFlowchart } from '../src/flowchart/layout'
import { DEFAULT_SPEAKERS, type Bounds, type SpeakerFlowchart } from '../src/types/room'

function overlaps(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

describe('layoutSpeakerFlowchart', () => {
  it('places three speakers in separate non-overlapping lanes and drops dangling edges', () => {
    const allPatches = DEFAULT_SPEAKERS.flatMap((speaker) => {
      const chart: SpeakerFlowchart = {
        speakerId: speaker.id,
        title: 'Plan',
        nodes: [
          { id: 's', kind: 'start', label: 'Start' },
          { id: 'd', kind: 'decision', label: 'Valid?' },
          { id: 'y', kind: 'process', label: 'Ship' },
          { id: 'n', kind: 'note', label: 'Rework' },
          { id: 'e', kind: 'end', label: 'Done' },
        ],
        edges: [
          { id: 'e1', from: 's', to: 'd' },
          { id: 'e2', from: 'd', to: 'y', label: 'Yes' },
          { id: 'e3', from: 'd', to: 'n', label: 'No' },
          { id: 'e4', from: 'y', to: 'e' },
          { id: 'bad', from: 'y', to: 'missing_node' },
        ],
      }
      const laid = layoutSpeakerFlowchart(chart, speaker)
      expect(laid.links.length).toBe(4)
      expect(laid.patches.every((p) => p.tags['source.speaker'] === speaker.id)).toBe(true)
      return laid.patches
    })

    for (let i = 0; i < allPatches.length; i++) {
      for (let j = i + 1; j < allPatches.length; j++) {
        expect(overlaps(allPatches[i].bounds, allPatches[j].bounds)).toBe(false)
      }
    }
  })
})
