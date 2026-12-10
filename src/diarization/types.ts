import type { DiarizedTurn, SpeakerProfile } from '../types/room'

export interface BufferedDiarizeRequest {
  audioBase64: string
  mimeType: string
  speakers: readonly SpeakerProfile[]
}

/** Phase 1 contract: diarize a silently buffered room clip on command. */
export interface BufferedDiarizer {
  diarize(req: BufferedDiarizeRequest): Promise<DiarizedTurn[]>
}

/** Phase 2 contract: stream live speaker-attributed turns (e.g., Speechmatics). */
export interface StreamingDiarizer {
  start(onTurn: (turn: DiarizedTurn) => void): Promise<void>
  stop(): Promise<void>
}
