export type SpeakerId = 'speaker_1' | 'speaker_2' | 'speaker_3'

export type AudioSourceMode = 'shared-mic' | 'multi-device' | 'hybrid'

export type ListenMode = 'idle' | 'listening_silently' | 'diarizing' | 'drawing'

export type FlowNodeKind = 'start' | 'process' | 'decision' | 'note' | 'end'

export interface Bounds {
  x: number
  y: number
  w: number
  h: number
}

export interface SpeakerProfile {
  id: SpeakerId
  displayName: string
  color: string
  softFill: string
  laneIndex: 0 | 1 | 2
  enrolledClipBase64?: string
}

export const DEFAULT_SPEAKERS: readonly SpeakerProfile[] = [
  {
    id: 'speaker_1',
    displayName: 'Speaker 1',
    color: '#60a5fa',
    softFill: 'rgba(96, 165, 250, 0.14)',
    laneIndex: 0,
  },
  {
    id: 'speaker_2',
    displayName: 'Speaker 2',
    color: '#34d399',
    softFill: 'rgba(52, 211, 153, 0.14)',
    laneIndex: 1,
  },
  {
    id: 'speaker_3',
    displayName: 'Speaker 3',
    color: '#fbbf24',
    softFill: 'rgba(251, 191, 36, 0.14)',
    laneIndex: 2,
  },
] as const

export interface DiarizedTurn {
  id: string
  speakerId: SpeakerId
  speakerLabel: string
  text: string
  startMs: number
  endMs: number
  confidence?: number
}

export interface FlowNode {
  id: string
  kind: FlowNodeKind
  label: string
  detail?: string
}

export interface FlowEdge {
  id: string
  from: string
  to: string
  label?: string
}

export interface SpeakerFlowchart {
  speakerId: SpeakerId
  title: string
  nodes: FlowNode[]
  edges: FlowEdge[]
}

export interface CanvasFlowPatch {
  id: string
  speakerId: SpeakerId
  author: 'assistant' | 'user'
  kind: FlowNodeKind | 'ink'
  label: string
  detail?: string
  bounds: Bounds
  svg: string
  color: string
  tags: Record<string, string>
}

export interface SpeakerCursor {
  speakerId: SpeakerId
  displayName: string
  color: string
  x: number
  y: number
  updatedAt: number
}

export interface CanvasFlowLink {
  id: string
  speakerId: SpeakerId
  fromPatchId: string
  toPatchId: string
  label?: string
  color: string
}

export interface SpeakerLaneBounds {
  speakerId: SpeakerId
  title: string
  color: string
  bounds: Bounds
}
