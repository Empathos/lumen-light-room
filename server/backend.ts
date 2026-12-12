import { GoogleGenAI, Type } from '@google/genai'
import type { DiarizedTurn, FlowNodeKind, SpeakerFlowchart, SpeakerId } from '../src/types/room'

/**
 * Framework-agnostic server handlers for Lumen Light Room (SPEC S3).
 * Wired locally by server/devPlugin.ts and portable to Netlify/Edge functions.
 * All provider keys live strictly server-side.
 */

export interface RoomServerEnv {
  GEMINI_API_KEY?: string
  GEMINI_LIVE_MODEL?: string
  GEMINI_DIARIZE_MODEL?: string
  GEMINI_FLOWCHART_MODEL?: string
  LIVEKIT_URL?: string
  LIVEKIT_API_KEY?: string
  LIVEKIT_API_SECRET?: string
  SPEECHMATICS_API_KEY?: string
}

export interface ApiResponse {
  status: number
  body: Record<string, unknown>
}

interface EnrolledSpeakerInput {
  id: SpeakerId
  displayName: string
  enrolledClipBase64?: string
  enrolledMimeType?: string
}

const VALID_SPEAKER_IDS = new Set<SpeakerId>(['speaker_1', 'speaker_2', 'speaker_3'])
const VALID_FLOW_KINDS = new Set<FlowNodeKind>(['start', 'process', 'decision', 'note', 'end'])

/** Normalizes arbitrary speaker tags ("Speaker 1", "speaker_2", display names) into canonical SpeakerId. */
export function normalizeSpeakerId(
  rawId: unknown,
  rawLabel: unknown,
  enrolled: readonly EnrolledSpeakerInput[] = [],
): SpeakerId {
  if (typeof rawId === 'string' && VALID_SPEAKER_IDS.has(rawId as SpeakerId)) {
    return rawId as SpeakerId
  }
  const probe = `${String(rawId ?? '')} ${String(rawLabel ?? '')}`.toLowerCase()
  for (const sp of enrolled) {
    if (sp.displayName && probe.includes(sp.displayName.toLowerCase())) {
      return sp.id
    }
  }
  if (/\b(2|two|b)\b/.test(probe)) return 'speaker_2'
  if (/\b(3|three|c)\b/.test(probe)) return 'speaker_3'
  return 'speaker_1'
}

/** Validates and cleans raw diarized turns from Gemini JSON output. */
export function normalizeDiarizedTurns(
  rawTurns: unknown,
  enrolled: readonly EnrolledSpeakerInput[] = [],
): DiarizedTurn[] {
  if (!Array.isArray(rawTurns)) return []
  const labelMap = new Map<SpeakerId, string>(
    enrolled.map((s) => [s.id, s.displayName || s.id]),
  )
  const out: DiarizedTurn[] = []
  rawTurns.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return
    const rec = item as Record<string, unknown>
    const text = typeof rec.text === 'string' ? rec.text.trim() : ''
    if (!text) return
    const speakerId = normalizeSpeakerId(rec.speakerId, rec.speakerLabel, enrolled)
    const fallbackName =
      labelMap.get(speakerId) ??
      (speakerId === 'speaker_1'
        ? 'Speaker 1'
        : speakerId === 'speaker_2'
          ? 'Speaker 2'
          : 'Speaker 3')
    const speakerLabel =
      typeof rec.speakerLabel === 'string' && rec.speakerLabel.trim()
        ? rec.speakerLabel.trim()
        : fallbackName
    const startMs = typeof rec.startMs === 'number' && Number.isFinite(rec.startMs) ? rec.startMs : idx * 3000
    const endMs =
      typeof rec.endMs === 'number' && Number.isFinite(rec.endMs) ? Math.max(startMs, rec.endMs) : startMs + 2500
    out.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `turn-${idx + 1}`,
      speakerId,
      speakerLabel,
      text,
      startMs,
      endMs,
    })
  })
  return out
}

/** Defensively normalizes LLM-generated flowchart JSON into a valid SpeakerFlowchart. */
export function normalizeSpeakerFlowchart(
  raw: unknown,
  speakerId: SpeakerId,
  fallbackTitle = 'Speaker Flow',
): SpeakerFlowchart {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const title =
    typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim().slice(0, 60) : fallbackTitle

  const rawNodes = Array.isArray(rec.nodes) ? rec.nodes : []
  const nodes = rawNodes
    .map((n, idx) => {
      if (!n || typeof n !== 'object') return null
      const nr = n as Record<string, unknown>
      const label = typeof nr.label === 'string' ? nr.label.trim() : ''
      if (!label) return null
      const id = typeof nr.id === 'string' && nr.id.trim() ? nr.id.trim() : `n${idx + 1}`
      const rawKind = typeof nr.kind === 'string' ? nr.kind.toLowerCase() : 'process'
      const kind: FlowNodeKind = VALID_FLOW_KINDS.has(rawKind as FlowNodeKind)
        ? (rawKind as FlowNodeKind)
        : 'process'
      const detail = typeof nr.detail === 'string' && nr.detail.trim() ? nr.detail.trim() : undefined
      return { id, kind, label: label.slice(0, 80), detail }
    })
    .filter((n): n is NonNullable<typeof n> => n !== null)

  const nodeIds = new Set(nodes.map((n) => n.id))
  const rawEdges = Array.isArray(rec.edges) ? rec.edges : []
  const edges = rawEdges
    .map((e, idx) => {
      if (!e || typeof e !== 'object') return null
      const er = e as Record<string, unknown>
      const from = typeof er.from === 'string' ? er.from.trim() : ''
      const to = typeof er.to === 'string' ? er.to.trim() : ''
      if (!nodeIds.has(from) || !nodeIds.has(to) || from === to) return null
      const id = typeof er.id === 'string' && er.id.trim() ? er.id.trim() : `e${idx + 1}`
      const label = typeof er.label === 'string' && er.label.trim() ? er.label.trim().slice(0, 24) : undefined
      return { id, from, to, label }
    })
    .filter((e): e is NonNullable<typeof e> => e !== null)

  return { speakerId, title, nodes, edges }
}

export function handleHealth(env: RoomServerEnv): ApiResponse {
  return {
    status: 200,
    body: {
      ok: true,
      service: 'lumen-light-room',
      phase1Ready: Boolean(env.GEMINI_API_KEY),
      phase2Ready: Boolean(
        env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && env.SPEECHMATICS_API_KEY,
      ),
      models: {
        live: env.GEMINI_LIVE_MODEL || 'models/gemini-3.1-flash-live-preview',
        diarize: env.GEMINI_DIARIZE_MODEL || 'gemini-3.5-flash-lite',
        flowchart: env.GEMINI_FLOWCHART_MODEL || 'gemini-3.5-flash-lite',
      },
    },
  }
}

/**
 * Phase 1 Slice 1.4 (LR-010): Mints a short-lived ephemeral token + ready-to-send
 * BidiGenerateContent setup payload so the browser can open a two-way Gemini Live
 * audio conversation without GEMINI_API_KEY ever leaving the server.
 */
export async function handleLiveToken(env: RoomServerEnv): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }
  try {
    const ai = new GoogleGenAI({
      apiKey: env.GEMINI_API_KEY,
      httpOptions: { apiVersion: 'v1alpha' },
    })
    const rawModel = env.GEMINI_LIVE_MODEL || 'models/gemini-3.1-flash-live-preview'
    const model = rawModel.startsWith('models/') ? rawModel : `models/${rawModel}`
    const expireTime = new Date(Date.now() + 30 * 60 * 1000).toISOString()
    const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString()
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
      },
    })

    const systemInstruction = `You are Lumen, a warm, concise voice collaborator sharing an interactive flowchart whiteboard with the user (or up to three speakers in a room).
Have a natural, helpful spoken conversation. Keep replies brief and conversational (1 to 2 sentences by default).
Whenever the user asks you to diagram, map out, whiteboard, or visualize what you have been discussing:
- For a single flowchart or 1-on-1 conversation, immediately call draw_flowchart with clean nodes (4 to 8 concise nodes using kinds: start, process, decision, note, end) and valid edges.
- If multiple speakers (2 or 3 people) are being discussed or the user asks for separate flowcharts per speaker, immediately call draw_speaker_flowcharts with one independent flowchart per speaker (speaker_1, speaker_2, speaker_3).
- If the user asks to clear the board, call clear_board.
- If a system note tells you the user drew a sketch on the board, you can reference it naturally and turn it into a flowchart when asked.
Never claim you drew something unless you actually called a draw tool and it returned ok.`

    const flowchartNodeSchema = {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING' },
        kind: { type: 'STRING', enum: ['start', 'process', 'decision', 'note', 'end'] },
        label: { type: 'STRING' },
      },
      required: ['id', 'kind', 'label'],
    }
    const flowchartEdgeSchema = {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING' },
        from: { type: 'STRING' },
        to: { type: 'STRING' },
        label: { type: 'STRING' },
      },
      required: ['id', 'from', 'to'],
    }

    const setup = {
      model,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: { parts: [{ text: systemInstruction }] },
      tools: [
        {
          functionDeclarations: [
            {
              name: 'draw_flowchart',
              description:
                'Draw or update a structured, editable flowchart on the whiteboard based on the conversation.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  speakerId: {
                    type: 'STRING',
                    enum: ['speaker_1', 'speaker_2', 'speaker_3'],
                    description: 'Which lane to draw into (default speaker_1).',
                  },
                  speakerName: {
                    type: 'STRING',
                    description: 'Optional display name for the lane header.',
                  },
                  title: { type: 'STRING', description: 'Short flowchart title.' },
                  nodes: { type: 'ARRAY', items: flowchartNodeSchema },
                  edges: { type: 'ARRAY', items: flowchartEdgeSchema },
                },
                required: ['title', 'nodes', 'edges'],
              },
            },
            {
              name: 'draw_speaker_flowcharts',
              description:
                'Draw up to three independent, side-by-side speaker flowcharts in parallel when multiple speakers are being diagrammed.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  flowcharts: {
                    type: 'ARRAY',
                    items: {
                      type: 'OBJECT',
                      properties: {
                        speakerId: {
                          type: 'STRING',
                          enum: ['speaker_1', 'speaker_2', 'speaker_3'],
                        },
                        speakerName: { type: 'STRING' },
                        title: { type: 'STRING' },
                        nodes: { type: 'ARRAY', items: flowchartNodeSchema },
                        edges: { type: 'ARRAY', items: flowchartEdgeSchema },
                      },
                      required: ['speakerId', 'title', 'nodes', 'edges'],
                    },
                  },
                },
                required: ['flowcharts'],
              },
            },
            {
              name: 'clear_board',
              description: 'Clear all flowcharts and drawings from the whiteboard.',
              parameters: { type: 'OBJECT', properties: {} },
            },
          ],
        },
      ],
    }

    return {
      status: 200,
      body: {
        accessToken: token.name,
        token: token.name,
        model,
        expireTime,
        setup,
      },
    }
  } catch (err) {
    return {
      status: 502,
      body: {
        error: `Failed to mint Gemini Live ephemeral token: ${err instanceof Error ? err.message : String(err)}`,
      },
    }
  }
}

/**
 * Phase 1 Slice 1.2 (LR-008): Diarizes silently buffered room audio into up to
 * three distinct speaker streams (speaker_1, speaker_2, speaker_3). Supports
 * optional 3-second enrolled voice check-in clips for real-name attribution.
 */
export async function handleDiarize(
  env: RoomServerEnv,
  payload: Record<string, unknown>,
): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }
  const audioBase64 = typeof payload.audioBase64 === 'string' ? payload.audioBase64.trim() : ''
  const mimeType =
    typeof payload.mimeType === 'string' && payload.mimeType.trim()
      ? payload.mimeType.trim()
      : 'audio/webm'
  if (!audioBase64) {
    return { status: 400, body: { error: 'audioBase64 is required.' } }
  }

  const enrolled = Array.isArray(payload.speakers)
    ? (payload.speakers as EnrolledSpeakerInput[])
    : []

  try {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })
    const model = env.GEMINI_DIARIZE_MODEL || 'gemini-3.5-flash-lite'

    const parts: Array<Record<string, unknown>> = []
    const enrolledWithAudio = enrolled.filter((s) => Boolean(s.enrolledClipBase64))
    for (const sp of enrolledWithAudio) {
      parts.push({
        text: `Voice reference sample for ${sp.id} (${sp.displayName}):`,
      })
      parts.push({
        inlineData: {
          mimeType: sp.enrolledMimeType || 'audio/webm',
          data: sp.enrolledClipBase64!,
        },
      })
    }

    const speakerListText =
      enrolled.length > 0
        ? enrolled.map((s) => `- ${s.id}: ${s.displayName}`).join('\n')
        : '- speaker_1: Speaker 1\n- speaker_2: Speaker 2\n- speaker_3: Speaker 3'

    parts.push({
      text: `Transcribe and diarize the main room audio recording below into chronological turns.
Distinguish up to three distinct speakers and assign each turn one of these IDs:
${speakerListText}

Rules:
- Keep speaker attribution consistent across the entire recording (match voice timbre against reference clips if provided).
- Omit pure silence or non-speech noise.
- Return JSON strictly matching the schema.`,
    })
    parts.push({
      inlineData: {
        mimeType,
        data: audioBase64,
      },
    })

    const response = await ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            turns: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speakerId: { type: Type.STRING, enum: ['speaker_1', 'speaker_2', 'speaker_3'] },
                  speakerLabel: { type: Type.STRING },
                  text: { type: Type.STRING },
                  startMs: { type: Type.NUMBER },
                  endMs: { type: Type.NUMBER },
                },
                required: ['speakerId', 'speakerLabel', 'text'],
              },
            },
          },
          required: ['turns'],
        },
      },
    })

    const parsed = JSON.parse(response.text || '{}') as { turns?: unknown }
    const turns = normalizeDiarizedTurns(parsed.turns, enrolled)
    return { status: 200, body: { turns } }
  } catch (err) {
    return {
      status: 502,
      body: {
        error: `Diarization failed: ${err instanceof Error ? err.message : String(err)}`,
      },
    }
  }
}

/**
 * Phase 1 Slice 1.3 (LR-009): Generates one speaker's independent structured
 * flowchart ({ title, nodes, edges }) from their attributed turns plus any
 * recognized hand-drawn sketches on the board.
 */
export async function handleGenerateFlowchart(
  env: RoomServerEnv,
  payload: Record<string, unknown>,
): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }

  const speaker = payload.speaker as { id?: SpeakerId; displayName?: string } | undefined
  const speakerId: SpeakerId =
    speaker?.id && VALID_SPEAKER_IDS.has(speaker.id) ? speaker.id : 'speaker_1'
  const displayName = speaker?.displayName?.trim() || speakerId

  const turns = Array.isArray(payload.turns) ? (payload.turns as DiarizedTurn[]) : []
  const sketches = Array.isArray(payload.sketches)
    ? (payload.sketches as Array<{ id: string; description: string; speakerId?: string }>)
    : []
  const instruction = typeof payload.instruction === 'string' ? payload.instruction.trim() : ''

  if (turns.length === 0 && sketches.length === 0) {
    return { status: 400, body: { error: 'At least one speaker turn or sketch is required.' } }
  }

  try {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })
    const model = env.GEMINI_FLOWCHART_MODEL || 'gemini-3.5-flash-lite'

    const transcriptBlock = turns.map((t) => `- ${t.text}`).join('\n')
    const sketchBlock =
      sketches.length > 0
        ? `\nRecognized hand-drawn sketches on the board:\n${sketches.map((s) => `- [${s.id}] ${s.description}`).join('\n')}`
        : ''
    const extraRule = instruction ? `\nAdditional room instruction: ${instruction}` : ''

    const prompt = `Convert ${displayName}'s spoken ideas into a crisp, self-contained flowchart.

${displayName} said:
${transcriptBlock || '(No spoken turns — derive from their recognized sketches below)'}
${sketchBlock}${extraRule}

Rules:
- Produce 4 to 8 concise nodes using kinds: start, process, decision, note, end.
- Keep node labels short and punchy (2 to 6 words).
- Include decision branches ("Yes" / "No" edge labels) whenever the speaker described conditions or tradeoffs.
- Every edge must reference valid node IDs from your nodes array (no dangling IDs).`

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            nodes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  kind: { type: Type.STRING, enum: ['start', 'process', 'decision', 'note', 'end'] },
                  label: { type: Type.STRING },
                  detail: { type: Type.STRING },
                },
                required: ['id', 'kind', 'label'],
              },
            },
            edges: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  from: { type: Type.STRING },
                  to: { type: Type.STRING },
                  label: { type: Type.STRING },
                },
                required: ['id', 'from', 'to'],
              },
            },
          },
          required: ['title', 'nodes', 'edges'],
        },
      },
    })

    const parsed = JSON.parse(response.text || '{}') as unknown
    const chart = normalizeSpeakerFlowchart(parsed, speakerId, `${displayName} Flow`)
    return { status: 200, body: chart as unknown as Record<string, unknown> }
  } catch (err) {
    return {
      status: 502,
      body: {
        error: `Flowchart generation failed: ${err instanceof Error ? err.message : String(err)}`,
      },
    }
  }
}

/**
 * Phase 1 Slice 1.5 (LR-016 / ADR-0005): Delegated async vision pre-read for
 * user hand-drawn sketches so heavy image bytes never cross the live voice loop.
 */
export async function handleDescribeImage(
  env: RoomServerEnv,
  payload: Record<string, unknown>,
): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }
  const imageBase64 = typeof payload.imageBase64 === 'string' ? payload.imageBase64.trim() : ''
  const mimeType =
    typeof payload.mimeType === 'string' && payload.mimeType.trim()
      ? payload.mimeType.trim()
      : 'image/png'
  if (!imageBase64) {
    return { status: 400, body: { error: 'imageBase64 is required.' } }
  }

  try {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })
    const model = env.GEMINI_FLOWCHART_MODEL || 'gemini-3.5-flash-lite'
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: 'Describe this hand-drawn whiteboard sketch in one concise sentence (under 20 words) so an AI facilitator can reference or turn it into a flowchart.',
            },
            { inlineData: { mimeType, data: imageBase64 } },
          ],
        },
      ],
      config: { temperature: 0.1 },
    })
    const description = (response.text || 'Hand-drawn sketch').trim().replace(/\s+/g, ' ')
    return { status: 200, body: { description } }
  } catch (err) {
    return {
      status: 502,
      body: {
        error: `Sketch recognition failed: ${err instanceof Error ? err.message : String(err)}`,
      },
    }
  }
}
