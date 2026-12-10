import type { AudioSourceMode, DiarizedTurn, SpeakerId } from '../types/room'

/**
 * Phase 2 hybrid room transport contract (ADR-0004).
 * Supports both 1 shared room microphone (routed through Speechmatics Realtime)
 * and 3 separate participant WebRTC tracks (100% exact per-track speaker IDs).
 */
export interface HybridRoomTransport {
  readonly mode: AudioSourceMode
  connect(roomUrl: string, token: string): Promise<void>
  disconnect(): Promise<void>
  onAttributedTurn(cb: (turn: DiarizedTurn) => void): () => void
  onParticipantJoined(cb: (speakerId: SpeakerId, displayName: string) => void): () => void
}

export class LiveKitRoomAdapterStub implements HybridRoomTransport {
  readonly mode: AudioSourceMode = 'hybrid'

  async connect(_roomUrl: string, _token: string): Promise<void> {
    throw new Error('Phase 2 (LR-013): LiveKit hybrid room transport not wired yet.')
  }

  async disconnect(): Promise<void> {
    /* no-op stub */
  }

  onAttributedTurn(_cb: (turn: DiarizedTurn) => void): () => void {
    return () => {}
  }

  onParticipantJoined(_cb: (speakerId: SpeakerId, displayName: string) => void): () => void {
    return () => {}
  }
}
