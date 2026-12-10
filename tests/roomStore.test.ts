import { describe, expect, it } from 'vitest'
import { strokesToInkPatch } from '../src/canvas/ink'
import { buildSessionMarkdownExport } from '../src/store/exportSession'
import { LocalRoomStore } from '../src/store/roomStore'
import { DEFAULT_SPEAKERS } from '../src/types/room'

describe('LocalRoomStore, undo/redo, freehand ink, & export', () => {
  it('stores user ink sketches, supports undo/redo, preserves ink on lane clear, and exports Markdown', () => {
    const store = new LocalRoomStore()
    let notifications = 0
    const unsub = store.subscribe(() => {
      notifications++
    })

    const ink = strokesToInkPatch(
      [
        [
          { x: 100, y: 120 },
          { x: 140, y: 150 },
          { x: 180, y: 130 },
        ],
      ],
      { id: 'ink-1', speakerId: 'speaker_2', color: '#34d399' },
    )
    expect(ink).not.toBeNull()
    expect(ink!.author).toBe('user')
    expect(ink!.kind).toBe('ink')
    expect(ink!.svg).toContain('<path')

    store.upsertPatch(ink!)
    store.updatePatchTags('ink-1', { 'ai.description': 'Hand-drawn funnel diagram' })
    store.upsertPatch({
      id: 'speaker_2::n1',
      speakerId: 'speaker_2',
      author: 'assistant',
      kind: 'process',
      label: 'Review Sketch',
      bounds: { x: 660, y: 160, w: 210, h: 66 },
      svg: '<svg></svg>',
      color: '#34d399',
      tags: { 'source.speaker': 'speaker_2' },
    })
    store.upsertLink({
      id: 'link-1',
      speakerId: 'speaker_2',
      fromPatchId: 'ink-1',
      toPatchId: 'speaker_2::n1',
      color: '#34d399',
    })
    store.setCursor({
      speakerId: 'speaker_2',
      displayName: 'Sarah',
      color: '#34d399',
      x: 160,
      y: 140,
      updatedAt: 1234,
    })

    const md = buildSessionMarkdownExport(store.getSnapshot(), DEFAULT_SPEAKERS)
    expect(md).toContain('```mermaid')
    expect(md).toContain('Review Sketch')
    expect(md).toContain('Hand-drawn funnel diagram')

    // Clearing speaker's generated flowchart preserves user ink sketch
    store.clearSpeakerGenerated('speaker_2')
    expect(store.getSnapshot().patches.map((p) => p.id)).toEqual(['ink-1'])

    // Undo restores the cleared assistant node
    expect(store.canUndo()).toBe(true)
    expect(store.undo()).toBe(true)
    expect(store.getSnapshot().patches).toHaveLength(2)

    // Redo re-applies the clear
    expect(store.canRedo()).toBe(true)
    expect(store.redo()).toBe(true)
    expect(store.getSnapshot().patches).toHaveLength(1)

    expect(notifications).toBeGreaterThanOrEqual(6)
    unsub()
  })
})
