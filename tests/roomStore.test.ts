import { describe, expect, it } from 'vitest'
import { strokesToInkPatch } from '../src/canvas/ink'
import { LocalRoomStore } from '../src/store/roomStore'

describe('LocalRoomStore & freehand ink seam', () => {
  it('stores user ink sketches, attaches ai.description tags, and cascades link removal', () => {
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
    store.upsertLink({
      id: 'link-1',
      speakerId: 'speaker_2',
      fromPatchId: 'ink-1',
      toPatchId: 'node-2',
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

    const snap = store.getSnapshot()
    expect(snap.patches[0].tags['ai.description']).toBe('Hand-drawn funnel diagram')
    expect(snap.cursors).toHaveLength(1)
    expect(snap.links).toHaveLength(1)

    store.removePatch('ink-1')
    expect(store.getSnapshot().patches).toHaveLength(0)
    expect(store.getSnapshot().links).toHaveLength(0)
    expect(notifications).toBeGreaterThanOrEqual(5)
    unsub()
  })
})
