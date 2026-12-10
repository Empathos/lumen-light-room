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
 * - Phase 1: LocalRoomStore (in-memory + localStorage persistence + undo/redo)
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
  clearSpeakerGenerated(speakerId: SpeakerId): void
  setTurns(turns: DiarizedTurn[]): void
  setCursor(cursor: SpeakerCursor): void
  removeCursor(speakerId: SpeakerId): void
  undo(): boolean
  redo(): boolean
  canUndo(): boolean
  canRedo(): boolean
  clear(): void
}

interface PersistedState {
  version: 1
  lanes: SpeakerLaneBounds[]
  patches: CanvasFlowPatch[]
  links: CanvasFlowLink[]
  turns: DiarizedTurn[]
}

const MAX_HISTORY = 40
const MOVE_COALESCE_MS = 800

function cloneState(s: PersistedState): PersistedState {
  return JSON.parse(JSON.stringify(s)) as PersistedState
}

export class LocalRoomStore implements RoomStore {
  private lanes = new Map<SpeakerId, SpeakerLaneBounds>()
  private patches = new Map<string, CanvasFlowPatch>()
  private links = new Map<string, CanvasFlowLink>()
  private turns: DiarizedTurn[] = []
  private cursors = new Map<SpeakerId, SpeakerCursor>()
  private listeners = new Set<() => void>()
  private cachedSnapshot: RoomSnapshot | null = null

  private undoStack: PersistedState[] = []
  private redoStack: PersistedState[] = []
  private lastMoveKey: string | null = null
  private lastMoveAt = 0

  constructor(private readonly storageKey?: string) {
    if (storageKey) {
      this.hydrateFromStorage(storageKey)
    }
  }

  getSnapshot(): RoomSnapshot {
    if (!this.cachedSnapshot) {
      this.cachedSnapshot = {
        lanes: [...this.lanes.values()],
        patches: [...this.patches.values()],
        links: [...this.links.values()],
        turns: [...this.turns],
        cursors: [...this.cursors.values()],
      }
    }
    return this.cachedSnapshot
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  upsertLane(lane: SpeakerLaneBounds): void {
    this.pushHistory()
    this.lanes.set(lane.speakerId, lane)
    this.commit()
  }

  upsertPatch(patch: CanvasFlowPatch): void {
    this.pushHistory()
    this.patches.set(patch.id, patch)
    this.commit()
  }

  movePatch(patchId: string, x: number, y: number): void {
    const existing = this.patches.get(patchId)
    if (!existing) return
    const now = Date.now()
    const isSameCoalescedDrag =
      this.lastMoveKey === patchId && now - this.lastMoveAt < MOVE_COALESCE_MS
    if (!isSameCoalescedDrag) {
      this.pushHistory()
    }
    this.lastMoveKey = patchId
    this.lastMoveAt = now
    this.patches.set(patchId, {
      ...existing,
      bounds: { ...existing.bounds, x, y },
    })
    this.commit()
  }

  updatePatchTags(patchId: string, tags: Record<string, string>): void {
    const existing = this.patches.get(patchId)
    if (!existing) return
    this.patches.set(patchId, {
      ...existing,
      tags: { ...existing.tags, ...tags },
    })
    this.commit()
  }

  removePatch(patchId: string): void {
    if (!this.patches.has(patchId)) return
    this.pushHistory()
    this.patches.delete(patchId)
    for (const [id, link] of this.links.entries()) {
      if (link.fromPatchId === patchId || link.toPatchId === patchId) {
        this.links.delete(id)
      }
    }
    this.commit()
  }

  upsertLink(link: CanvasFlowLink): void {
    this.links.set(link.id, link)
    this.commit()
  }

  /** Clears only assistant-generated flowchart objects for one speaker lane, preserving user ink sketches. */
  clearSpeakerGenerated(speakerId: SpeakerId): void {
    this.pushHistory()
    for (const [id, patch] of this.patches.entries()) {
      if (patch.speakerId === speakerId && patch.author === 'assistant') {
        this.patches.delete(id)
      }
    }
    for (const [id, link] of this.links.entries()) {
      if (link.speakerId === speakerId) {
        this.links.delete(id)
      }
    }
    this.commit()
  }

  setTurns(turns: DiarizedTurn[]): void {
    this.turns = [...turns]
    this.commit()
  }

  setCursor(cursor: SpeakerCursor): void {
    this.cursors.set(cursor.speakerId, cursor)
    this.cachedSnapshot = null
    for (const fn of this.listeners) fn()
  }

  removeCursor(speakerId: SpeakerId): void {
    if (this.cursors.delete(speakerId)) {
      this.cachedSnapshot = null
      for (const fn of this.listeners) fn()
    }
  }

  canUndo(): boolean {
    return this.undoStack.length > 0
  }

  canRedo(): boolean {
    return this.redoStack.length > 0
  }

  undo(): boolean {
    const prev = this.undoStack.pop()
    if (!prev) return false
    this.redoStack.push(this.exportPersistedState())
    this.applyPersistedState(prev)
    this.lastMoveKey = null
    this.commit()
    return true
  }

  redo(): boolean {
    const next = this.redoStack.pop()
    if (!next) return false
    this.undoStack.push(this.exportPersistedState())
    this.applyPersistedState(next)
    this.lastMoveKey = null
    this.commit()
    return true
  }

  clear(): void {
    this.pushHistory()
    this.lanes.clear()
    this.patches.clear()
    this.links.clear()
    this.turns = []
    this.lastMoveKey = null
    this.commit()
  }

  private pushHistory(): void {
    this.undoStack.push(this.exportPersistedState())
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift()
    }
    this.redoStack = []
    this.lastMoveKey = null
  }

  private exportPersistedState(): PersistedState {
    return cloneState({
      version: 1,
      lanes: [...this.lanes.values()],
      patches: [...this.patches.values()],
      links: [...this.links.values()],
      turns: [...this.turns],
    })
  }

  private applyPersistedState(state: PersistedState): void {
    this.lanes = new Map(state.lanes.map((l) => [l.speakerId, l]))
    this.patches = new Map(state.patches.map((p) => [p.id, p]))
    this.links = new Map(state.links.map((l) => [l.id, l]))
    this.turns = [...state.turns]
  }

  private hydrateFromStorage(key: string): void {
    if (typeof localStorage === 'undefined') return
    try {
      const raw = localStorage.getItem(key)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<PersistedState>
      if (parsed.version !== 1 || !Array.isArray(parsed.patches)) return
      this.applyPersistedState({
        version: 1,
        lanes: Array.isArray(parsed.lanes) ? parsed.lanes : [],
        patches: parsed.patches,
        links: Array.isArray(parsed.links) ? parsed.links : [],
        turns: Array.isArray(parsed.turns) ? parsed.turns : [],
      })
    } catch {
      /* ignore corrupt storage */
    }
  }

  private persist(): void {
    if (!this.storageKey || typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.exportPersistedState()))
    } catch {
      /* quota exceeded — non-fatal */
    }
  }

  private commit(): void {
    this.cachedSnapshot = null
    this.persist()
    for (const fn of this.listeners) fn()
  }
}
