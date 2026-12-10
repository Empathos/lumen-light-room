import type { SpeakerId } from '../types/room'

/**
 * Gemini Live API (BidiGenerateContent) tool declarations configured with
 * NON_BLOCKING execution + SILENT / WHEN_IDLE response scheduling (ADR-0003).
 *
 * Wired in Slice 1.4 via ephemeral tokens from POST /api/live-token.
 */
export const GEMINI_LIVE_ROOM_TOOLS = [
  {
    name: 'start_silent_listen',
    description:
      'Enter silent-listen mode. Mute spoken replies and buffer room audio until told to draw.',
    behavior: 'NON_BLOCKING' as const,
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'draw_speaker_flowcharts',
    description:
      'Stop silent listening, separate the three speakers, and draw an independent editable flowchart for each speaker in parallel.',
    behavior: 'NON_BLOCKING' as const,
    parameters: {
      type: 'OBJECT',
      properties: {
        instruction: {
          type: 'STRING',
          description: 'Optional focus or style instruction from the room.',
        },
        speakers: {
          type: 'ARRAY',
          items: { type: 'STRING', enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        },
      },
    },
  },
  {
    name: 'revise_speaker_flowchart',
    description: 'Revise one specific speaker flowchart without disturbing the other lanes.',
    behavior: 'NON_BLOCKING' as const,
    parameters: {
      type: 'OBJECT',
      properties: {
        speakerId: { type: 'STRING', enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        instruction: { type: 'STRING' },
      },
      required: ['speakerId', 'instruction'],
    },
  },
  {
    name: 'connect_across_speakers',
    description: 'Draw a dependency arrow connecting a node in one speaker lane to a node in another.',
    behavior: 'NON_BLOCKING' as const,
    parameters: {
      type: 'OBJECT',
      properties: {
        fromSpeaker: { type: 'STRING', enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        fromLabel: { type: 'STRING' },
        toSpeaker: { type: 'STRING', enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        toLabel: { type: 'STRING' },
        label: { type: 'STRING' },
      },
      required: ['fromSpeaker', 'fromLabel', 'toSpeaker', 'toLabel'],
    },
  },
] as const

export type ToolScheduling = 'SILENT' | 'WHEN_IDLE' | 'INTERRUPT'

export interface GeminiLiveSessionCallbacks {
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<{
    result: Record<string, unknown>
    scheduling: ToolScheduling
  }>
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected') => void
  onError?: (message: string) => void
}

export class GeminiLiveRoomClient {
  private status: 'disconnected' | 'connecting' | 'connected' = 'disconnected'

  constructor(private readonly callbacks: GeminiLiveSessionCallbacks) {}

  getStatus(): 'disconnected' | 'connecting' | 'connected' {
    return this.status
  }

  async connect(): Promise<void> {
    this.status = 'connecting'
    this.callbacks.onStatusChange?.('connecting')
    const res = await fetch('/api/live-token', { method: 'POST' })
    if (!res.ok) {
      this.status = 'disconnected'
      this.callbacks.onStatusChange?.('disconnected')
      const msg = await res.text()
      this.callbacks.onError?.(msg || `Failed to mint Gemini Live token (${res.status})`)
      return
    }
    // Slice 1.4 wires the live BidiGenerateContent WebSocket with NON_BLOCKING tool handling.
    this.status = 'connected'
    this.callbacks.onStatusChange?.('connected')
  }

  disconnect(): void {
    this.status = 'disconnected'
    this.callbacks.onStatusChange?.('disconnected')
  }

  /** Helper used by UI/tests to verify speaker tool dispatch without a live socket. */
  async simulateDrawCommand(instruction?: string, speakers?: SpeakerId[]): Promise<void> {
    await this.callbacks.onToolCall('draw_speaker_flowcharts', {
      instruction: instruction ?? '',
      speakers,
    })
  }
}
