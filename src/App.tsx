import { useCallback, useRef, useState } from 'react'
import { blobToBase64, SilentRoomRecorder } from './audio/silentRecorder'
import { RoomCanvas } from './canvas/RoomCanvas'
import { GoogleBufferedDiarizer } from './diarization/googleDiarizer'
import { runParallelSpeakerFlowcharts } from './flowchart/parallelRunner'
import {
  DEFAULT_SPEAKERS,
  type CanvasFlowLink,
  type CanvasFlowPatch,
  type DiarizedTurn,
  type ListenMode,
  type SpeakerFlowchart,
  type SpeakerLaneBounds,
  type SpeakerProfile,
} from './types/room'
import { ControlDock } from './ui/ControlDock'

const SAMPLE_TURNS: DiarizedTurn[] = [
  {
    id: 't1',
    speakerId: 'speaker_1',
    speakerLabel: 'Speaker 1',
    text: 'We should start with silent room capture, check if audio is clear, then run diarization and split into three transcripts.',
    startMs: 0,
    endMs: 4200,
  },
  {
    id: 't2',
    speakerId: 'speaker_2',
    speakerLabel: 'Speaker 2',
    text: 'For the whiteboard side, take each speaker transcript, extract flowchart nodes and edges, auto-layout the lane, and stamp editable boxes.',
    startMs: 4500,
    endMs: 9100,
  },
  {
    id: 't3',
    speakerId: 'speaker_3',
    speakerLabel: 'Speaker 3',
    text: 'After the charts appear, let anyone drag boxes, ask Lumen to revise a lane, and export the final board for the team.',
    startMs: 9400,
    endMs: 14000,
  },
]

function buildDeterministicFlowchart(
  speaker: SpeakerProfile,
  turns: DiarizedTurn[],
): SpeakerFlowchart {
  const combined = turns.map((t) => t.text).join(' ')
  const clauses = combined
    .split(/,|then|and|\./i)
    .map((s) => s.trim())
    .filter((s) => s.length > 4)
    .slice(0, 4)

  const nodes = [
    { id: 'n0', kind: 'start' as const, label: `${speaker.displayName} Start` },
    ...clauses.map((c, idx) => ({
      id: `n${idx + 1}`,
      kind: (c.toLowerCase().startsWith('check') || c.toLowerCase().startsWith('if')
        ? 'decision'
        : 'process') as 'decision' | 'process',
      label: c.length > 44 ? `${c.slice(0, 41)}...` : c,
    })),
    { id: 'n_end', kind: 'end' as const, label: 'Ready for Review' },
  ]

  const edges = nodes.slice(0, -1).map((node, idx) => ({
    id: `e${idx}`,
    from: node.id,
    to: nodes[idx + 1].id,
    label: node.kind === 'decision' ? 'Yes' : undefined,
  }))

  return {
    speakerId: speaker.id,
    title: 'Independent Flow',
    nodes,
    edges,
  }
}

export function App() {
  const [listenMode, setListenMode] = useState<ListenMode>('idle')
  const [turns, setTurns] = useState<DiarizedTurn[]>([])
  const [lanes, setLanes] = useState<SpeakerLaneBounds[]>([])
  const [patches, setPatches] = useState<CanvasFlowPatch[]>([])
  const [links, setLinks] = useState<CanvasFlowLink[]>([])
  const [statusMessage, setStatusMessage] = useState(
    'Ready. Click "Listen Silently" to record 3 speakers, or "Demo 3-Speaker Flow" to preview parallel object building.',
  )

  const recorderRef = useRef<SilentRoomRecorder | null>(null)
  const diarizerRef = useRef(new GoogleBufferedDiarizer())

  const handleMovePatch = useCallback((patchId: string, x: number, y: number) => {
    setPatches((prev) =>
      prev.map((p) => (p.id === patchId ? { ...p, bounds: { ...p.bounds, x, y } } : p)),
    )
  }, [])

  const runParallelRender = useCallback(async (inputTurns: DiarizedTurn[], liveApi: boolean) => {
    setListenMode('drawing')
    setLanes([])
    setPatches([])
    setLinks([])
    setStatusMessage('Building 3 independent speaker flowcharts in parallel...')

    await runParallelSpeakerFlowcharts(
      DEFAULT_SPEAKERS,
      inputTurns,
      async (speaker, speakerTurns) => {
        if (!liveApi) return buildDeterministicFlowchart(speaker, speakerTurns)
        const res = await fetch('/api/flowchart/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ speaker, turns: speakerTurns }),
        })
        if (!res.ok) return buildDeterministicFlowchart(speaker, speakerTurns)
        return (await res.json()) as SpeakerFlowchart
      },
      {
        onLaneReady: (lane) => setLanes((prev) => [...prev, lane]),
        onNodePlaced: (patch) => setPatches((prev) => [...prev, patch]),
        onEdgePlaced: (link) => setLinks((prev) => [...prev, link]),
        onSpeakerError: (id, err) => setStatusMessage(`Error generating ${id}: ${err.message}`),
      },
      { staggerMs: 110 },
    )

    setListenMode('idle')
    setStatusMessage('All 3 speaker flowcharts placed. Drag any box — connectors follow automatically.')
  }, [])

  const handleToggleSilentListen = useCallback(async () => {
    if (listenMode === 'listening_silently') {
      const rec = recorderRef.current
      if (rec) {
        const audio = await rec.stop()
        setListenMode('idle')
        if (audio) {
          setStatusMessage(
            `Buffered ${(audio.durationMs / 1000).toFixed(1)}s silently. Click "Draw 3 Flowcharts" when ready.`,
          )
        }
      }
      return
    }
    try {
      const rec = recorderRef.current ?? new SilentRoomRecorder()
      recorderRef.current = rec
      await rec.start()
      setListenMode('listening_silently')
      setStatusMessage('Listening silently (TTS muted). Tell Lumen to draw when ready.')
    } catch (err) {
      setStatusMessage(
        `Microphone unavailable: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }, [listenMode])

  const handleTriggerDrawFlowcharts = useCallback(async () => {
    const rec = recorderRef.current
    if (rec?.isRecording()) {
      setListenMode('diarizing')
      setStatusMessage('Diarizing buffered room audio into 3 speakers...')
      const audio = await rec.stop()
      if (audio) {
        try {
          const audioBase64 = await blobToBase64(audio.blob)
          const diarized = await diarizerRef.current.diarize({
            audioBase64,
            mimeType: audio.mimeType,
            speakers: DEFAULT_SPEAKERS,
          })
          setTurns(diarized)
          await runParallelRender(diarized, true)
          return
        } catch (err) {
          setListenMode('idle')
          setStatusMessage(
            `Diarize endpoint not live yet (Phase 1 Slice 1.2): ${err instanceof Error ? err.message : String(err)}`,
          )
          return
        }
      }
    }
    if (turns.length > 0) {
      await runParallelRender(turns, false)
    } else {
      setStatusMessage('No buffered speech yet — click "Listen Silently" or "Demo 3-Speaker Flow".')
    }
  }, [runParallelRender, turns])

  const handleRunOfflineDemo = useCallback(async () => {
    setTurns(SAMPLE_TURNS)
    await runParallelRender(SAMPLE_TURNS, false)
  }, [runParallelRender])

  const handleClearBoard = useCallback(() => {
    setLanes([])
    setPatches([])
    setLinks([])
    setTurns([])
    setStatusMessage('Board cleared.')
  }, [])

  return (
    <div className="app-shell">
      <RoomCanvas lanes={lanes} patches={patches} links={links} onMovePatch={handleMovePatch} />
      <ControlDock
        listenMode={listenMode}
        audioMode="shared-mic"
        speakers={DEFAULT_SPEAKERS}
        turns={turns}
        statusMessage={statusMessage}
        onToggleSilentListen={() => void handleToggleSilentListen()}
        onTriggerDrawFlowcharts={() => void handleTriggerDrawFlowcharts()}
        onRunOfflineDemo={() => void handleRunOfflineDemo()}
        onClearBoard={handleClearBoard}
      />
    </div>
  )
}
