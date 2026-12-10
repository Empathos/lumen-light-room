import type {
  CanvasFlowLink,
  CanvasFlowPatch,
  DiarizedTurn,
  SpeakerCursor,
  SpeakerId,
  SpeakerLaneBounds,
} from '../types/room'

export interface RoomSnapshot {
  lanes: SpeakerLaneBounds[]
  patches: CanvasFlowPatch[]
  links: CanvasFlowLink[]
  turns: DiarizedTurn[]
  cursors: SpeakerCursor[]
}

/**
 * Unified collaborative board state contract (ADR-0006 / LR-017).
 * - Phase 1: LocalRoomStore (in-memory + localStorage persistence)
 * - Phase 2: YjsRoomStore (Yjs CRDT synced over LiveKit Data Channels / WebSocket)
 */
export interface RoomStore {
  getSnapshot(): RoomSnapshot
  subscribe(listener: () => void): () => void
  upsertLane(lane: SpeakerLaneBounds): void
  upsertPatch(patch: CanvasFlowPatch): void
  movePatch(patchId: string, x: number, y: number): void
  updatePatchTags(patchId: string, tags: Record<string, string>): void
  removePatch(patchId: string): void
  upsertLink(link: CanvasFlowLink): void
  setTurns(turns: DiarizedTurn[]): void
  setCursor(cursor: SpeakerCursor): void
  removeCursor(speakerId: SpeakerId): void
  clear(): void
}

export class LocalRoomStore implements RoomStore {
  private lanes = new Map<SpeakerId, SpeakerLaneBounds>()
  private patches = new Map<string, CanvasFlowPatch>()
  private links = new Map<string, CanvasFlowLink>()
  private turns: DiarizedTurn[] = []
  private cursors = new Map<SpeakerId, SpeakerCursor>()
  private listeners = new Set<() => void>()

  getSnapshot(): RoomSnapshot {
    return {
      lanes: [...this.lanes.values()],
      patches: [...this.patches.values()],
      links: [...this.links.values()],
      turns: [...this.turns],
      cursors: [...this.cursors.values()],
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  upsertLane(lane: SpeakerLaneBounds): void {
    this.lanes.set(lane.speakerId, lane)
    this.emit()
  }

  upsertPatch(patch: CanvasFlowPatch): void {
    this.patches.set(patch.id, patch)
    this.emit()
  }

  movePatch(patchId: string, x: number, y: number): void {
    const existing = this.patches.get(patchId)
    if (!existing) return
    this.patches.set(patchId, {
      ...existing,
      bounds: { ...existing.bounds, x, y },
    })
    this.emit()
  }

  updatePatchTags(patchId: string, tags: Record<string, string>): void {
    const existing = this.patches.get(patchId)
    if (!existing) return
    this.patches.set(patchId, {
      ...existing,
      tags: { ...existing.tags, ...tags },
    })
    this.emit()
  }

  removePatch(patchId: string): void {
    if (!this.patches.delete(patchId)) return
    for (const [id, link] of this.links.entries()) {
      if (link.fromPatchId === patchId || link.toPatchId === patchId) {
        this.links.delete(id)
      }
    }
    this.emit()
  }

  upsertLink(link: CanvasFlowLink): void {
    this.links.set(link.id, link)
    this.emit()
  }

  setTurns(turns: DiarizedTurn[]): void {
    this.turns = [...turns]
    this.emit()
  }

  setCursor(cursor: SpeakerCursor): void {
    this.cursors.set(cursor.speakerId, cursor)
    this.emit()
  }

  removeCursor(speakerId: SpeakerId): void {
    if (this.cursors.delete(speakerId)) this.emit()
  }

  clear(): void {
    this.lanes.clear()
    this.patches.clear()
    this.links.clear()
    this.turns = []
    this.emit()
  }

  private emit(): void {
    for (const fn of this.listeners) fn()
  }
}
