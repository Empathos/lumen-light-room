import {
  Behavior,
  FunctionResponseScheduling,
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
  type Session,
} from '@google/genai'
import type { SpeakerId } from '../types/room'

/**
 * Gemini Live API (BidiGenerateContent) tool declarations configured with
 * NON_BLOCKING execution + SILENT / WHEN_IDLE response scheduling (ADR-0003).
 */
export const GEMINI_LIVE_ROOM_TOOLS: FunctionDeclaration[] = [
  {
    name: 'start_silent_listen',
    description:
      'Enter silent-listen mode. Stay quiet while the three speakers talk and buffer room audio until told to draw.',
    behavior: Behavior.NON_BLOCKING,
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: 'draw_speaker_flowcharts',
    description:
      'Stop silent listening, separate the three speakers, and draw an independent editable flowchart for each speaker in parallel.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        instruction: {
          type: Type.STRING,
          description: 'Optional focus or style instruction from the room.',
        },
        speakers: {
          type: Type.ARRAY,
          items: { type: Type.STRING, enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        },
      },
    },
  },
  {
    name: 'revise_speaker_flowchart',
    description: 'Revise one specific speaker flowchart without disturbing the other lanes.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        speakerId: { type: Type.STRING, enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        instruction: { type: Type.STRING },
      },
      required: ['speakerId', 'instruction'],
    },
  },
  {
    name: 'connect_across_speakers',
    description:
      'Draw a dependency arrow connecting a node in one speaker lane to a node in another.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromSpeaker: { type: Type.STRING, enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        fromLabel: { type: Type.STRING },
        toSpeaker: { type: Type.STRING, enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
        toLabel: { type: Type.STRING },
        label: { type: Type.STRING },
      },
      required: ['fromSpeaker', 'fromLabel', 'toSpeaker', 'toLabel'],
    },
  },
]

const LIVE_ROOM_SYSTEM_INSTRUCTION = `You are Lumen, a calm multi-speaker whiteboard facilitator in Lumen Light Room.
Up to three speakers (speaker_1, speaker_2, speaker_3) share this canvas.
Rules:
- When asked to listen silently, call start_silent_listen and stay quiet until directly addressed.
- When told to whiteboard or flowchart what everyone said, call draw_speaker_flowcharts immediately.
- When asked to update one person's chart, call revise_speaker_flowchart for that speakerId only.
- Keep spoken confirmations under 12 words; the three parallel flowcharts on the board are the primary output.`

export type ToolScheduling = 'SILENT' | 'WHEN_IDLE' | 'INTERRUPT'

function toSdkScheduling(s: ToolScheduling): FunctionResponseScheduling {
  switch (s) {
    case 'SILENT':
      return FunctionResponseScheduling.SILENT
    case 'INTERRUPT':
      return FunctionResponseScheduling.INTERRUPT
    case 'WHEN_IDLE':
    default:
      return FunctionResponseScheduling.WHEN_IDLE
  }
}

export interface GeminiLiveSessionCallbacks {
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<{
    result: Record<string, unknown>
    scheduling: ToolScheduling
  }>
  onAssistantText?: (text: string) => void
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected') => void
  onError?: (message: string) => void
}

export class GeminiLiveRoomClient {
  private status: 'disconnected' | 'connecting' | 'connected' = 'disconnected'
  private session: Session | null = null

  constructor(private readonly callbacks: GeminiLiveSessionCallbacks) {}

  getStatus(): 'disconnected' | 'connecting' | 'connected' {
    return this.status
  }

  async connect(): Promise<void> {
    if (this.status === 'connected' || this.status === 'connecting') return
    this.status = 'connecting'
    this.callbacks.onStatusChange?.('connecting')

    try {
      const res = await fetch('/api/live-token', { method: 'POST' })
      if (!res.ok) {
        const msg = await res.text()
        throw new Error(msg || `Failed to mint Gemini Live token (${res.status})`)
      }
      const { token, model } = (await res.json()) as { token?: string; model?: string }
      if (!token) throw new Error('Server returned an empty ephemeral token.')

      const ai = new GoogleGenAI({
        apiKey: token,
        httpOptions: { apiVersion: 'v1alpha' },
      })

      this.session = await ai.live.connect({
        model: model || 'gemini-2.5-flash-native-audio-preview-09-2025',
        config: {
          responseModalities: [Modality.TEXT],
          systemInstruction: LIVE_ROOM_SYSTEM_INSTRUCTION,
          tools: [{ functionDeclarations: GEMINI_LIVE_ROOM_TOOLS }],
        },
        callbacks: {
          onopen: () => {
            this.status = 'connected'
            this.callbacks.onStatusChange?.('connected')
          },
          onmessage: (msg: LiveServerMessage) => {
            void this.handleServerMessage(msg)
          },
          onerror: (ev) => {
            this.callbacks.onError?.(ev.message || 'Gemini Live WebSocket error')
          },
          onclose: () => {
            this.session = null
            this.status = 'disconnected'
            this.callbacks.onStatusChange?.('disconnected')
          },
        },
      })
    } catch (err) {
      this.status = 'disconnected'
      this.callbacks.onStatusChange?.('disconnected')
      this.callbacks.onError?.(err instanceof Error ? err.message : String(err))
    }
  }

  sendTextCommand(text: string): void {
    const trimmed = text.trim()
    if (!trimmed || !this.session) return
    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: trimmed }] }],
      turnComplete: true,
    })
  }

  disconnect(): void {
    this.session?.close()
    this.session = null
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

  private async handleServerMessage(msg: LiveServerMessage): Promise<void> {
    const parts = msg.serverContent?.modelTurn?.parts
    if (parts) {
      const text = parts
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim()
      if (text) this.callbacks.onAssistantText?.(text)
    }

    const calls = msg.toolCall?.functionCalls
    if (!calls || calls.length === 0 || !this.session) return

    // Execute all parallel NON_BLOCKING tool calls concurrently and schedule responses cleanly
    const responses = await Promise.all(
      calls.map(async (fc) => {
        const name = fc.name || ''
        const args = (fc.args ?? {}) as Record<string, unknown>
        const { result, scheduling } = await this.callbacks.onToolCall(name, args)
        return {
          id: fc.id,
          name,
          response: result,
          scheduling: toSdkScheduling(scheduling),
        }
      }),
    )

    this.session.sendToolResponse({ functionResponses: responses })
  }
}
