import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { blobToBase64, recordEnrollmentClip, SilentRoomRecorder } from './audio/silentRecorder'
import { describeSketchOverHttp, rasterizeSvgToPngBase64 } from './canvas/ink'
import { RoomCanvas, type CanvasToolMode } from './canvas/RoomCanvas'
import { GoogleBufferedDiarizer } from './diarization/googleDiarizer'
import { runParallelSpeakerFlowcharts } from './flowchart/parallelRunner'
import { GeminiLiveRoomClient } from './realtime/geminiLiveClient'
import { buildSessionMarkdownExport } from './store/exportSession'
import { LocalRoomStore } from './store/roomStore'
import {
  DEFAULT_SPEAKERS,
  type CanvasFlowPatch,
  type DiarizedTurn,
  type ListenMode,
  type SpeakerFlowchart,
  type SpeakerId,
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
    text: 'After the charts appear, let anyone drag boxes, sketch by hand, ask Lumen to revise a lane, and export the final board.',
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
  const [listenMode, setListenMode] = useState<ListenMode>('idle')
  const [micLevel, setMicLevel] = useState(0)
  const [enrollingSpeakerId, setEnrollingSpeakerId] = useState<SpeakerId | null>(null)
  const [liveStatus, setLiveStatus] = useState<'disconnected' | 'connecting' | 'connected'>(
    'disconnected',
  )
  const [statusMessage, setStatusMessage] = useState(
    'Ready. Click "Listen Silently" to record 3 speakers, "Pencil" to sketch, or "Demo" to preview parallel object building.',
  )

  const recorderRef = useRef<SilentRoomRecorder | null>(null)
  const diarizerRef = useRef(new GoogleBufferedDiarizer())
  const liveClientRef = useRef<GeminiLiveRoomClient | null>(null)

  const activeSpeaker = useMemo(
    () => speakers.find((s) => s.id === activeSpeakerId) ?? speakers[0],
    [activeSpeakerId, speakers],
  )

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

  const handleMovePatch = useCallback(
    (patchId: string, x: number, y: number) => {
      store.movePatch(patchId, x, y)
    },
    [store],
  )

  const handleRemovePatch = useCallback(
    (patchId: string) => {
      store.removePatch(patchId)
    },
    [store],
  )

  const handleSketchComplete = useCallback(
    (patch: CanvasFlowPatch) => {
      store.upsertPatch(patch)
      setStatusMessage('Sketch placed — recognizing drawing asynchronously...')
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
        } catch {
          store.updatePatchTags(patch.id, { 'ai.description': 'Hand-drawn sketch (offline)' })
          setStatusMessage('Sketch placed locally (add GEMINI_API_KEY for live vision recognition).')
        }
      })()
    },
    [store],
  )

  const runParallelRender = useCallback(
    async (
      inputTurns: DiarizedTurn[],
      liveApi: boolean,
      targetSpeakers?: SpeakerId[],
      instruction?: string,
    ) => {
      setListenMode('drawing')
      const speakersToRun = targetSpeakers
        ? speakers.filter((s) => targetSpeakers.includes(s.id))
        : speakers

      for (const sp of speakersToRun) {
        store.clearSpeakerGenerated(sp.id)
      }

      const sketches = store
        .getSnapshot()
        .patches.filter((p) => p.author === 'user' && p.kind === 'ink')
        .map((p) => ({
          id: p.id,
          speakerId: p.speakerId,
          description: p.tags['ai.description'] || p.label,
        }))

      setStatusMessage('Building independent speaker flowcharts in parallel...')

      await runParallelSpeakerFlowcharts(
        speakersToRun,
        inputTurns,
        async (speaker, speakerTurns) => {
          if (!liveApi) return buildDeterministicFlowchart(speaker, speakerTurns)
          const speakerSketches = sketches.filter((s) => s.speakerId === speaker.id)
          const res = await fetch('/api/flowchart/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              speaker,
              turns: speakerTurns,
              sketches: speakerSketches,
              instruction,
            }),
          })
          if (!res.ok) return buildDeterministicFlowchart(speaker, speakerTurns)
          return (await res.json()) as SpeakerFlowchart
        },
        {
          onLaneReady: (lane) => store.upsertLane(lane),
          onNodePlaced: (patch) => store.upsertPatch(patch),
          onEdgePlaced: (link) => store.upsertLink(link),
          onSpeakerError: (id, err) => setStatusMessage(`Error generating ${id}: ${err.message}`),
        },
        { staggerMs: 100, instruction },
      )

      setListenMode('idle')
      setStatusMessage(
        'Flowcharts placed. Drag any box (arrows follow), draw with Pencil, or Ctrl+Z to undo.',
      )
    },
    [speakers, store],
  )

  const handleToggleSilentListen = useCallback(async () => {
    if (listenMode === 'listening_silently') {
      const rec = recorderRef.current
      if (rec) {
        const audio = await rec.stop()
        setMicLevel(0)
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
      await rec.start((lvl) => setMicLevel(lvl))
      setListenMode('listening_silently')
      setStatusMessage('Listening silently (TTS muted). Tell Lumen to draw when ready.')
    } catch (err) {
      setStatusMessage(
        `Microphone unavailable: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }, [listenMode])

  const handleTriggerDrawFlowcharts = useCallback(
    async (instruction?: string, targetSpeakers?: SpeakerId[]) => {
      const rec = recorderRef.current
      if (rec?.isRecording()) {
        setListenMode('diarizing')
        setMicLevel(0)
        setStatusMessage('Diarizing buffered room audio into 3 speakers...')
        const audio = await rec.stop()
        if (audio) {
          try {
            const audioBase64 = await blobToBase64(audio.blob)
            const diarized = await diarizerRef.current.diarize({
              audioBase64,
              mimeType: audio.mimeType,
              speakers,
            })
            store.setTurns(diarized)
            await runParallelRender(diarized, true, targetSpeakers, instruction)
            return
          } catch (err) {
            setListenMode('idle')
            setStatusMessage(
              `Diarization error: ${err instanceof Error ? err.message : String(err)}`,
            )
            return
          }
        }
      }
      const existingTurns = store.getSnapshot().turns
      if (existingTurns.length > 0) {
        await runParallelRender(existingTurns, true, targetSpeakers, instruction)
      } else {
        setStatusMessage('No buffered speech yet — click "Listen Silently" or "Demo".')
      }
    },
    [runParallelRender, speakers, store],
  )

  const handleToggleLiveSession = useCallback(async () => {
    if (liveStatus === 'connected' || liveStatus === 'connecting') {
      liveClientRef.current?.disconnect()
      return
    }
    const client = new GeminiLiveRoomClient({
      onStatusChange: (s) => setLiveStatus(s),
      onAssistantText: (txt) => setStatusMessage(`Lumen: ${txt}`),
      onError: (msg) => setStatusMessage(`Gemini Live: ${msg}`),
      onToolCall: async (name, args) => {
        if (name === 'start_silent_listen') {
          await handleToggleSilentListen()
          return { result: { ok: true, mode: 'listening_silently' }, scheduling: 'SILENT' }
        }
        if (name === 'draw_speaker_flowcharts') {
          const instruction = typeof args.instruction === 'string' ? args.instruction : undefined
          const target = Array.isArray(args.speakers) ? (args.speakers as SpeakerId[]) : undefined
          await handleTriggerDrawFlowcharts(instruction, target)
          return { result: { ok: true, drawn: true }, scheduling: 'WHEN_IDLE' }
        }
        if (name === 'revise_speaker_flowchart') {
          const sid = args.speakerId as SpeakerId
          const instruction = typeof args.instruction === 'string' ? args.instruction : ''
          await handleTriggerDrawFlowcharts(instruction, [sid])
          return { result: { ok: true, revised: sid }, scheduling: 'WHEN_IDLE' }
        }
        return { result: { ok: false, error: `Unknown tool: ${name}` }, scheduling: 'WHEN_IDLE' }
      },
    })
    liveClientRef.current = client
    await client.connect()
  }, [handleToggleSilentListen, handleTriggerDrawFlowcharts, liveStatus])

  const handleEnrollSpeaker = useCallback(
    async (speakerId: SpeakerId) => {
      const sp = speakers.find((s) => s.id === speakerId)
      if (!sp) return
      setEnrollingSpeakerId(speakerId)
      setStatusMessage(`Recording 3s voice check-in for ${sp.displayName}... say "Hi, I'm ${sp.displayName}".`)
      try {
        const clip = await recordEnrollmentClip(3000)
        setSpeakers((prev) =>
          prev.map((s) =>
            s.id === speakerId ? { ...s, enrolledClipBase64: clip.audioBase64 } : s,
          ),
        )
        setStatusMessage(`Saved 3s voice reference for ${sp.displayName}.`)
      } catch (err) {
        setStatusMessage(
          `Voice check-in failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      } finally {
        setEnrollingSpeakerId(null)
      }
    },
    [speakers],
  )

  const handleRenameSpeaker = useCallback((id: SpeakerId, displayName: string) => {
    setSpeakers((prev) => prev.map((s) => (s.id === id ? { ...s, displayName } : s)))
  }, [])

  const handleRunOfflineDemo = useCallback(async () => {
    const namedTurns = SAMPLE_TURNS.map((t) => {
      const sp = speakers.find((s) => s.id === t.speakerId)
      return { ...t, speakerLabel: sp?.displayName || t.speakerLabel }
    })
    store.setTurns(namedTurns)
    await runParallelRender(namedTurns, false)
  }, [runParallelRender, speakers, store])

  const handleExportMarkdown = useCallback(() => {
    const md = buildSessionMarkdownExport(store.getSnapshot(), speakers)
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `lumen-light-room-${new Date().toISOString().slice(0, 10)}.md`
    a.click()
    URL.revokeObjectURL(url)
    setStatusMessage('Exported Markdown session summary with Mermaid flowcharts.')
  }, [speakers, store])

  const handleClearBoard = useCallback(() => {
    store.clear()
    setStatusMessage('Board cleared (press Ctrl+Z to undo).')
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
        onMovePatch={handleMovePatch}
        onRemovePatch={handleRemovePatch}
        onSketchComplete={handleSketchComplete}
      />
      <ControlDock
        listenMode={listenMode}
        audioMode="shared-mic"
        toolMode={toolMode}
        liveStatus={liveStatus}
        micLevel={micLevel}
        enrollingSpeakerId={enrollingSpeakerId}
        activeSpeakerId={activeSpeakerId}
        speakers={speakers}
        turns={snapshot.turns}
        canUndo={store.canUndo()}
        canRedo={store.canRedo()}
        statusMessage={statusMessage}
        onSelectActiveSpeaker={setActiveSpeakerId}
        onRenameSpeaker={handleRenameSpeaker}
        onEnrollSpeaker={(id) => void handleEnrollSpeaker(id)}
        onToggleToolMode={() => setToolMode((m) => (m === 'draw' ? 'select' : 'draw'))}
        onToggleSilentListen={() => void handleToggleSilentListen()}
        onTriggerDrawFlowcharts={() => void handleTriggerDrawFlowcharts()}
        onToggleLiveSession={() => void handleToggleLiveSession()}
        onRunOfflineDemo={() => void handleRunOfflineDemo()}
        onUndo={() => store.undo()}
        onRedo={() => store.redo()}
        onExportMarkdown={handleExportMarkdown}
        onClearBoard={handleClearBoard}
      />
    </div>
  )
}
