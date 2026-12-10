import { describe, expect, it } from 'vitest'
import {
  handleDescribeImage,
  handleDiarize,
  handleGenerateFlowchart,
  handleHealth,
  handleLiveToken,
  normalizeDiarizedTurns,
  normalizeSpeakerFlowchart,
  normalizeSpeakerId,
} from '../server/backend'

describe('server/backend normalization and guards', () => {
  it('reports health flags accurately without exposing secrets', () => {
    const empty = handleHealth({})
    expect(empty.status).toBe(200)
    expect(empty.body.phase1Ready).toBe(false)
    expect(empty.body.phase2Ready).toBe(false)

    const ready = handleHealth({ GEMINI_API_KEY: 'test-key' })
    expect(ready.body.phase1Ready).toBe(true)
    expect(JSON.stringify(ready.body)).not.toContain('test-key')
  })

  it('returns 500 when GEMINI_API_KEY is missing and 400 on malformed payloads', async () => {
    expect((await handleLiveToken({})).status).toBe(500)
    expect((await handleDiarize({}, { audioBase64: 'abc' })).status).toBe(500)
    expect((await handleDiarize({ GEMINI_API_KEY: 'k' }, {})).status).toBe(400)
    expect((await handleGenerateFlowchart({ GEMINI_API_KEY: 'k' }, {})).status).toBe(400)
    expect((await handleDescribeImage({ GEMINI_API_KEY: 'k' }, {})).status).toBe(400)
  })

  it('normalizes enrolled speaker names and raw speaker labels into canonical SpeakerIds', () => {
    const enrolled = [
      { id: 'speaker_1' as const, displayName: 'Mitchell' },
      { id: 'speaker_2' as const, displayName: 'Sarah' },
      { id: 'speaker_3' as const, displayName: 'Alex' },
    ]
    expect(normalizeSpeakerId('unknown', 'Sarah', enrolled)).toBe('speaker_2')
    expect(normalizeSpeakerId('Speaker 3', '', enrolled)).toBe('speaker_3')

    const turns = normalizeDiarizedTurns(
      [
        { speakerId: 'speaker_1', speakerLabel: 'Mitchell', text: 'First idea' },
        { speakerId: 'bad', speakerLabel: 'Alex', text: 'Third speaker point' },
        { speakerId: 'speaker_2', speakerLabel: 'Sarah', text: '   ' },
      ],
      enrolled,
    )
    expect(turns).toHaveLength(2)
    expect(turns[0].speakerId).toBe('speaker_1')
    expect(turns[1].speakerId).toBe('speaker_3')
  })

  it('sanitizes LLM flowchart JSON and drops invalid/self-loop edges', () => {
    const chart = normalizeSpeakerFlowchart(
      {
        title: 'Launch Plan',
        nodes: [
          { id: 'a', kind: 'start', label: 'Start' },
          { id: 'b', kind: 'weird_kind', label: 'Build' },
          { id: 'c', kind: 'end', label: '' },
        ],
        edges: [
          { id: 'e1', from: 'a', to: 'b' },
          { id: 'e2', from: 'b', to: 'b' },
          { id: 'e3', from: 'b', to: 'missing' },
        ],
      },
      'speaker_2',
    )
    expect(chart.nodes).toHaveLength(2)
    expect(chart.nodes[1].kind).toBe('process')
    expect(chart.edges).toHaveLength(1)
    expect(chart.edges[0].from).toBe('a')
  })
})
