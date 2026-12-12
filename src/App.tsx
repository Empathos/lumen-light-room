import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { describeSketchOverHttp, rasterizeSvgToPngBase64 } from './canvas/ink'
import { RoomCanvas, type CanvasToolMode } from './canvas/RoomCanvas'
import { layoutSpeakerFlowchart } from './flowchart/layout'
import { runParallelSpeakerFlowcharts } from './flowchart/parallelRunner'
import { GeminiLiveRoomClient, type LiveConnectionStatus } from './realtime/geminiLiveClient'
import { buildSessionMarkdownExport } from './store/exportSession'
import { LocalRoomStore } from './store/roomStore'
import {
  DEFAULT_SPEAKERS,
  type CanvasFlowPatch,
  type DiarizedTurn,
  type FlowEdge,
  type FlowNode,
  type FlowNodeKind,
  type SpeakerFlowchart,
  type SpeakerId,
  type SpeakerProfile,
} from './types/room'
import { ControlDock, type ChatLine } from './ui/ControlDock'

const SAMPLE_TURNS: DiarizedTurn[] = [
  {
    id: 't1',
    speakerId: 'speaker_1',
    speakerLabel: 'Speaker 1',
    text: 'Start with room capture, check if audio is clear, then separate into three transcripts.',
    startMs: 0,
    endMs: 4200,
  },
  {
    id: 't2',
    speakerId: 'speaker_2',
    speakerLabel: 'Speaker 2',
    text: 'Take each speaker transcript, extract flowchart nodes, auto-layout each lane, and stamp editable boxes.',
    startMs: 4500,
    endMs: 9100,
  },
  {
    id: 't3',
    speakerId: 'speaker_3',
    speakerLabel: 'Speaker 3',
    text: 'Let anyone drag boxes, sketch by hand, revise a lane, and export the final board.',
    startMs: 9400,
    endMs: 14000,
  },
]

const VALID_KINDS = new Set<FlowNodeKind>(['start', 'process', 'decision', 'note', 'end'])

function coerceFlowchart(raw: Record<string, unknown>, fallbackSpeaker: SpeakerId): SpeakerFlowchart {
  const speakerId: SpeakerId =
    raw.speakerId === 'speaker_1' || raw.speakerId === 'speaker_2' || raw.speakerId === 'speaker_3'
      ? raw.speakerId
      : fallbackSpeaker
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Flowchart'
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  const nodes: FlowNode[] = rawNodes
    .map((n, idx) => {
      if (!n || typeof n !== 'object') return null
      const r = n as Record<string, unknown>
      const label = typeof r.label === 'string' ? r.label.trim() : ''
      if (!label) return null
      const rawKind = typeof r.kind === 'string' ? r.kind.toLowerCase() : 'process'
      const kind: FlowNodeKind = VALID_KINDS.has(rawKind as FlowNodeKind)
        ? (rawKind as FlowNodeKind)
        : 'process'
      const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `n${idx + 1}`
      return { id, kind, label }
    })
    .filter((n): n is FlowNode => n !== null)

  const rawEdges = Array.isArray(raw.edges) ? raw.edges : []
  const edges: FlowEdge[] = rawEdges
    .map((e, idx): FlowEdge | null => {
      if (!e || typeof e !== 'object') return null
      const r = e as Record<string, unknown>
      const from = typeof r.from === 'string' ? r.from.trim() : ''
      const to = typeof r.to === 'string' ? r.to.trim() : ''
      if (!from || !to) return null
      const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `e${idx + 1}`
      const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim() : undefined
      return label ? { id, from, to, label } : { id, from, to }
    })
    .filter((e): e is FlowEdge => e !== null)

  return { speakerId, title, nodes, edges }
}

function buildDeterministicFlowchart(
  speaker: SpeakerProfile,
  turns: DiarizedTurn[],
): SpeakerFlowchart {
  const combined = turns.map((t) => t.text).join(' ')
  const clauses = combined
    .split(/->|→|,|then|and|\./i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
    .slice(0, 5)

  const nodes: FlowNode[] = [
    { id: 'n0', kind: 'start', label: speaker.displayName },
    ...clauses.map((c, idx) => ({
      id: `n${idx + 1}`,
      kind: (c.toLowerCase().startsWith('check') || c.toLowerCase().startsWith('if')
        ? 'decision'
        : 'process') as FlowNodeKind,
      label: c.length > 40 ? `${c.slice(0, 37)}...` : c,
    })),
    { id: 'n_end', kind: 'end', label: 'Done' },
  ]

  const edges: FlowEdge[] = nodes.slice(0, -1).map((node, idx) => ({
    id: `e${idx}`,
    from: node.id,
    to: nodes[idx + 1].id,
    label: node.kind === 'decision' ? 'Yes' : undefined,
  }))

  return { speakerId: speaker.id, title: 'Flow', nodes, edges }
}

export function App() {
  const store = useMemo(() => new LocalRoomStore('lumen-room-v1'), [])
  const snapshot = useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.getSnapshot(),
  )

  const [speakers, setSpeakers] = useState<SpeakerProfile[]>(() =>
    DEFAULT_SPEAKERS.map((s) => ({ ...s })),
  )
  const [activeSpeakerId, setActiveSpeakerId] = useState<SpeakerId>('speaker_1')
  const [toolMode, setToolMode] = useState<CanvasToolMode>('select')
  const [liveStatus, setLiveStatus] = useState<LiveConnectionStatus>('disconnected')
  const [micLevel, setMicLevel] = useState(0)
  const [chatLog, setChatLog] = useState<ChatLine[]>([])
  const [fitTrigger, setFitTrigger] = useState(0)
  const [statusMessage, setStatusMessage] = useState('')

  const liveClientRef = useRef<GeminiLiveRoomClient | null>(null)
  const speakersRef = useRef(speakers)
  speakersRef.current = speakers

  const activeSpeaker = useMemo(
    () => speakers.find((s) => s.id === activeSpeakerId) ?? speakers[0],
    [activeSpeakerId, speakers],
  )

  // Clean up voice call on unmount
  useEffect(() => {
    return () => liveClientRef.current?.disconnect()
  }, [])

  // Keyboard shortcuts for Undo / Redo (Ctrl+Z / Ctrl+Shift+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) store.redo()
        else store.undo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [store])

  const appendChat = useCallback((role: 'user' | 'assistant', text: string) => {
    setChatLog((prev) => [
      ...prev.slice(-39),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, text },
    ])
    const prefix = role === 'assistant' ? 'Lumen' : 'You'
    const short = text.length > 88 ? `${text.slice(0, 85)}...` : text
    setStatusMessage(`${prefix}: ${short}`)
  }, [])

  /** Stamps one or more structured flowcharts onto the canvas with subtle live animation. */
  const renderFlowchartsLive = useCallback(
    async (charts: Array<{ chart: SpeakerFlowchart; speakerName?: string }>) => {
      await Promise.all(
        charts.map(async ({ chart, speakerName }) => {
          const base =
            speakersRef.current.find((s) => s.id === chart.speakerId) ?? speakersRef.current[0]
          const speaker: SpeakerProfile = speakerName?.trim()
            ? { ...base, displayName: speakerName.trim() }
            : base

          if (speakerName?.trim() && speakerName.trim() !== base.displayName) {
            setSpeakers((prev) =>
              prev.map((s) => (s.id === speaker.id ? { ...s, displayName: speakerName.trim() } : s)),
            )
          }

          store.clearSpeakerGenerated(speaker.id)
          const laid = layoutSpeakerFlowchart(chart, speaker)
          store.upsertLane(laid.lane)

          for (const patch of laid.patches) {
            store.upsertPatch(patch)
            await new Promise((r) => setTimeout(r, 75))
          }
          for (const link of laid.links) {
            store.upsertLink(link)
            await new Promise((r) => setTimeout(r, 40))
          }
        }),
      )
      setFitTrigger((n) => n + 1)
    },
    [store],
  )

  const handleToggleVoiceCall = useCallback(async () => {
    if (liveStatus === 'connected' || liveStatus === 'connecting') {
      liveClientRef.current?.disconnect()
      liveClientRef.current = null
      setStatusMessage('Voice call ended.')
      return
    }

    const client = new GeminiLiveRoomClient({
      onStatusChange: (status, detail) => {
        setLiveStatus(status)
        if (status === 'connecting') setStatusMessage('Connecting to Lumen (Gemini Live)...')
        else if (status === 'connected')
          setStatusMessage('Connected — just talk with Lumen and ask her to diagram anytime.')
        else if (status === 'error') setStatusMessage(`Connection error: ${detail || 'check API key'}`)
      },
      onMicLevel: (lvl) => setMicLevel(lvl),
      onUserTranscript: (text) => appendChat('user', text),
      onAssistantTranscript: (text) => appendChat('assistant', text),
      onError: (msg) => setStatusMessage(msg),
      onToolCall: async (name, args) => {
        if (name === 'draw_flowchart') {
          const chart = coerceFlowchart(args, 'speaker_1')
          const speakerName = typeof args.speakerName === 'string' ? args.speakerName : undefined
          await renderFlowchartsLive([{ chart, speakerName }])
          return { ok: true, speakerId: chart.speakerId, nodesPlaced: chart.nodes.length }
        }
        if (name === 'draw_speaker_flowcharts') {
          const list = Array.isArray(args.flowcharts) ? args.flowcharts : []
          const parsed = list
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((item, idx) => ({
              chart: coerceFlowchart(
                item,
                idx === 0 ? 'speaker_1' : idx === 1 ? 'speaker_2' : 'speaker_3',
              ),
              speakerName: typeof item.speakerName === 'string' ? item.speakerName : undefined,
            }))
          await renderFlowchartsLive(parsed)
          return { ok: true, flowchartsDrawn: parsed.length }
        }
        if (name === 'clear_board') {
          store.clear()
          return { ok: true, cleared: true }
        }
        return { ok: false, error: `Unknown tool: ${name}` }
      },
    })

    liveClientRef.current = client
    await client.connect()
  }, [appendChat, liveStatus, renderFlowchartsLive, store])

  const handleSubmitText = useCallback(
    async (text: string) => {
      appendChat('user', text)
      // If a Gemini Live session is open, send the typed text right into the live conversation!
      if (liveClientRef.current?.sendText(text)) {
        return
      }
      // Otherwise diagram immediately via /api/flowchart/generate (with offline fallback)
      const sp = activeSpeaker
      const turn: DiarizedTurn = {
        id: `txt-${Date.now()}`,
        speakerId: sp.id,
        speakerLabel: sp.displayName,
        text,
        startMs: 0,
        endMs: 2000,
      }
      try {
        const res = await fetch('/api/flowchart/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ speaker: sp, turns: [turn] }),
        })
        if (res.ok) {
          const chart = (await res.json()) as SpeakerFlowchart
          await renderFlowchartsLive([{ chart }])
          return
        }
      } catch {
        /* fall back to deterministic parser */
      }
      await renderFlowchartsLive([{ chart: buildDeterministicFlowchart(sp, [turn]) }])
    },
    [activeSpeaker, appendChat, renderFlowchartsLive],
  )

  const handleMovePatch = useCallback(
    (patchId: string, x: number, y: number) => store.movePatch(patchId, x, y),
    [store],
  )

  const handleRemovePatch = useCallback((patchId: string) => store.removePatch(patchId), [store])

  const handleSketchComplete = useCallback(
    (patch: CanvasFlowPatch) => {
      store.upsertPatch(patch)
      void (async () => {
        try {
          const pngBase64 = await rasterizeSvgToPngBase64(
            patch.svg,
            patch.bounds.w,
            patch.bounds.h,
          )
          const desc = await describeSketchOverHttp(pngBase64, 'image/png')
          store.updatePatchTags(patch.id, { 'ai.description': desc })
          setStatusMessage(`Recognized sketch: "${desc}"`)
          // Inform the live voice session silently so the user can say "turn my sketch into a flowchart"
          liveClientRef.current?.injectSilentContext(
            `[BOARD NOTE] The user just drew a hand-drawn sketch on the whiteboard (${patch.speakerId}): "${desc}".`,
          )
        } catch {
          store.updatePatchTags(patch.id, { 'ai.description': 'Hand-drawn sketch' })
        }
      })()
    },
    [store],
  )

  const handleRenameSpeaker = useCallback((id: SpeakerId, displayName: string) => {
    setSpeakers((prev) => prev.map((s) => (s.id === id ? { ...s, displayName } : s)))
  }, [])

  const handleRunOfflineDemo = useCallback(async () => {
    const namedTurns = SAMPLE_TURNS.map((t) => {
      const sp = speakers.find((s) => s.id === t.speakerId)
      return { ...t, speakerLabel: sp?.displayName || t.speakerLabel }
    })
    for (const sp of speakers) store.clearSpeakerGenerated(sp.id)
    store.setTurns(namedTurns)
    await runParallelSpeakerFlowcharts(
      speakers,
      namedTurns,
      async (speaker, speakerTurns) => buildDeterministicFlowchart(speaker, speakerTurns),
      {
        onLaneReady: (lane) => store.upsertLane(lane),
        onNodePlaced: (patch) => store.upsertPatch(patch),
        onEdgePlaced: (link) => store.upsertLink(link),
      },
      { staggerMs: 85 },
    )
    setFitTrigger((n) => n + 1)
  }, [speakers, store])

  const handleExportMarkdown = useCallback(() => {
    const md = buildSessionMarkdownExport(store.getSnapshot(), speakers)
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `lumen-light-room-${new Date().toISOString().slice(0, 10)}.md`
    a.click()
    URL.revokeObjectURL(url)
  }, [speakers, store])

  const handleClearBoard = useCallback(() => {
    store.clear()
    setStatusMessage('')
  }, [store])

  return (
    <div className="app-shell">
      <RoomCanvas
        lanes={snapshot.lanes}
        patches={snapshot.patches}
        links={snapshot.links}
        cursors={snapshot.cursors}
        toolMode={toolMode}
        activeSpeaker={activeSpeaker}
        fitTrigger={fitTrigger}
        onMovePatch={handleMovePatch}
        onRemovePatch={handleRemovePatch}
        onSketchComplete={handleSketchComplete}
      />
      <ControlDock
        liveStatus={liveStatus}
        toolMode={toolMode}
        micLevel={micLevel}
        activeSpeakerId={activeSpeakerId}
        speakers={speakers}
        chatLog={chatLog}
        canUndo={store.canUndo()}
        canRedo={store.canRedo()}
        statusMessage={statusMessage}
        onSelectActiveSpeaker={setActiveSpeakerId}
        onRenameSpeaker={handleRenameSpeaker}
        onToggleToolMode={() => setToolMode((m) => (m === 'draw' ? 'select' : 'draw'))}
        onToggleVoiceCall={() => void handleToggleVoiceCall()}
        onSubmitText={(txt) => void handleSubmitText(txt)}
        onFitView={() => setFitTrigger((n) => n + 1)}
        onRunOfflineDemo={() => void handleRunOfflineDemo()}
        onUndo={() => store.undo()}
        onRedo={() => store.redo()}
        onExportMarkdown={handleExportMarkdown}
        onClearBoard={handleClearBoard}
      />
    </div>
  )
}
