import { describe, expect, it } from 'vitest'
import { runParallelSpeakerFlowcharts } from '../src/flowchart/parallelRunner'
import { DEFAULT_SPEAKERS, type DiarizedTurn, type SpeakerFlowchart } from '../src/types/room'

describe('runParallelSpeakerFlowcharts', () => {
  it('generates and emits 3 independent speaker flowcharts concurrently', async () => {
    const turns: DiarizedTurn[] = [
      { id: '1', speakerId: 'speaker_1', speakerLabel: 'Mitchell', text: 'Capture audio', startMs: 0, endMs: 1000 },
      { id: '2', speakerId: 'speaker_2', speakerLabel: 'Sarah', text: 'Draw boxes', startMs: 1100, endMs: 2000 },
      { id: '3', speakerId: 'speaker_3', speakerLabel: 'Alex', text: 'Review flow', startMs: 2100, endMs: 3000 },
    ]

    const placedNodes: string[] = []
    const placedEdges: string[] = []
    const readyLanes: string[] = []

    const result = await runParallelSpeakerFlowcharts(
      DEFAULT_SPEAKERS,
      turns,
      async (speaker): Promise<SpeakerFlowchart> => ({
        speakerId: speaker.id,
        title: `${speaker.displayName} Flow`,
        nodes: [
          { id: 'a', kind: 'start', label: 'Begin' },
          { id: 'b', kind: 'end', label: 'Finish' },
        ],
        edges: [{ id: 'ab', from: 'a', to: 'b' }],
      }),
      {
        onLaneReady: (lane) => readyLanes.push(lane.speakerId),
        onNodePlaced: (patch) => placedNodes.push(patch.id),
        onEdgePlaced: (link) => placedEdges.push(link.id),
      },
    )

    expect(readyLanes.sort()).toEqual(['speaker_1', 'speaker_2', 'speaker_3'])
    expect(placedNodes).toHaveLength(6)
    expect(placedEdges).toHaveLength(3)
    expect(result.patches).toHaveLength(6)
    expect(result.links).toHaveLength(3)
  })
})
