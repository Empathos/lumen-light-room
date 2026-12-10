import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { blobToBase64, recordEnrollmentClip, SilentRoomRecorder } from './audio/silentRecorder'
import { describeSketchOverHttp, rasterizeSvgToPngBase64 } from './canvas/ink'
import { RoomCanvas, type CanvasToolMode } from './canvas/RoomCanvas'
import { GoogleBufferedDiarizer } from './diarization/googleDiarizer'
import { runParallelSpeakerFlowcharts } from './flowchart/parallelRunner'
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

interface BrowserSpeechRecognition {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

const SAMPLE_TURNS: DiarizedTurn[] = [
  {
    id: 't1',
    speakerId: 'speaker_1',
    speakerLabel: 'Speaker 1',
    text: 'Start with silent room capture, check if audio is clear, then separate into three transcripts.',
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

  const nodes = [
    { id: 'n0', kind: 'start' as const, label: `${speaker.displayName}` },
    ...clauses.map((c, idx) => ({
      id: `n${idx + 1}`,
      kind: (c.toLowerCase().startsWith('check') || c.toLowerCase().startsWith('if')
        ? 'decision'
        : 'process') as 'decision' | 'process',
      label: c.length > 40 ? `${c.slice(0, 37)}...` : c,
    })),
    { id: 'n_end', kind: 'end' as const, label: 'Done' },
  ]

  const edges = nodes.slice(0, -1).map((node, idx) => ({
    id: `e${idx}`,
    from: node.id,
    to: nodes[idx + 1].id,
    label: node.kind === 'decision' ? 'Yes' : undefined,
  }))

  return {
    speakerId: speaker.id,
    title: 'Flow',
    nodes,
    edges,
  }
}

function parseTextIntoTurns(
  raw: string,
  speakers: readonly SpeakerProfile[],
  fallbackSpeaker: SpeakerProfile,
): DiarizedTurn[] {
  // Supports multi-speaker input like "Speaker 1: ...; Speaker 2: ..." or "Mitchell: ..."
  const segments = raw
    .split(/\n|;/)
    .map((s) => s.trim())
    .filter(Boolean)

  const turns: DiarizedTurn[] = []
  segments.forEach((seg, idx) => {
    const match = seg.match(/^([^:]{1,24}):\s*(.+)$/)
    if (match) {
      const prefix = match[1].trim().toLowerCase()
      const text = match[2].trim()
      const found =
        speakers.find(
          (s) =>
            s.displayName.toLowerCase() === prefix ||
            s.id.toLowerCase() === prefix ||
            prefix.includes(String(s.laneIndex + 1)),
        ) ?? fallbackSpeaker
      turns.push({
        id: `txt-${Date.now()}-${idx}`,
        speakerId: found.id,
        speakerLabel: found.displayName,
        text,
        startMs: idx * 2000,
        endMs: idx * 2000 + 1800,
      })
    } else {
      turns.push({
        id: `txt-${Date.now()}-${idx}`,
        speakerId: fallbackSpeaker.id,
        speakerLabel: fallbackSpeaker.displayName,
        text: seg,
        startMs: idx * 2000,
        endMs: idx * 2000 + 1800,
      })
    }
  })
  return turns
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
  const [fitTrigger, setFitTrigger] = useState(0)
  const [statusMessage, setStatusMessage] = useState('')

  const recorderRef = useRef<SilentRoomRecorder | null>(null)
  const diarizerRef = useRef(new GoogleBufferedDiarizer())
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null)
  const browserTranscriptRef = useRef<string>('')
  const speechErrorRef = useRef<string | null>(null)

  const activeSpeaker = useMemo(
    () => speakers.find((s) => s.id === activeSpeakerId) ?? speakers[0],
    [activeSpeakerId, speakers],
  )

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
        } catch {
          store.updatePatchTags(patch.id, { 'ai.description': 'Hand-drawn sketch' })
        }
      })()
    },
    [store],
  )

  const runParallelRender = useCallback(
    async (inputTurns: DiarizedTurn[], tryLiveApi: boolean) => {
      setListenMode('drawing')
      const affectedIds = [...new Set(inputTurns.map((t) => t.speakerId))]
      const speakersToRun = speakers.filter((s) => affectedIds.includes(s.id))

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

      await runParallelSpeakerFlowcharts(
        speakersToRun,
        inputTurns,
        async (speaker, speakerTurns) => {
          if (!tryLiveApi) return buildDeterministicFlowchart(speaker, speakerTurns)
          try {
            const res = await fetch('/api/flowchart/generate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                speaker,
                turns: speakerTurns,
                sketches: sketches.filter((s) => s.speakerId === speaker.id),
              }),
            })
            if (!res.ok) return buildDeterministicFlowchart(speaker, speakerTurns)
            return (await res.json()) as SpeakerFlowchart
          } catch {
            return buildDeterministicFlowchart(speaker, speakerTurns)
          }
        },
        {
          onLaneReady: (lane) => store.upsertLane(lane),
          onNodePlaced: (patch) => store.upsertPatch(patch),
          onEdgePlaced: (link) => store.upsertLink(link),
        },
        { staggerMs: 85 },
      )

      setListenMode('idle')
      setFitTrigger((n) => n + 1)
      setStatusMessage('')
    },
    [speakers, store],
  )

  // One-button Listen -> Draw flow (uses Gemini diarization when configured, falls back smoothly to Web Speech API)
  const handlePrimaryMicAction = useCallback(async () => {
    if (listenMode === 'listening_silently') {
      setListenMode('diarizing')
      setMicLevel(0)

      // Stop SpeechRecognition and wait briefly for Chrome to flush the final phrase
      const activeSr = speechRecRef.current
      speechRecRef.current = null
      if (activeSr) {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 400)
          activeSr.onend = () => {
            window.clearTimeout(timer)
            resolve()
          }
          try {
            activeSr.stop()
          } catch {
            window.clearTimeout(timer)
            resolve()
          }
        })
      }

      const audio = await recorderRef.current?.stop()
      const fallbackSpoken = browserTranscriptRef.current.trim()
      browserTranscriptRef.current = ''

      let diarizeError: string | null = null
      if (audio && audio.blob.size > 0) {
        try {
          const audioBase64 = await blobToBase64(audio.blob)
          const diarized = await diarizerRef.current.diarize({
            audioBase64,
            mimeType: audio.mimeType,
            speakers,
          })
          if (diarized.length > 0) {
            store.setTurns(diarized)
            await runParallelRender(diarized, true)
            return
          }
        } catch (err) {
          diarizeError = err instanceof Error ? err.message : String(err)
        }
      }

      if (fallbackSpoken) {
        const localTurns = parseTextIntoTurns(fallbackSpoken, speakers, activeSpeaker)
        store.setTurns(localTurns)
        await runParallelRender(localTurns, false)
        if (diarizeError) {
          setStatusMessage('Diagrammed from browser mic (add GEMINI_API_KEY in .env.local for 3-speaker AI diarization).')
        }
        return
      }

      setListenMode('idle')
      const srErr = speechErrorRef.current
      if (diarizeError?.includes('GEMINI_API_KEY')) {
        setStatusMessage(
          srErr
            ? `Browser speech error (${srErr}) & GEMINI_API_KEY not set in .env.local — add GEMINI_API_KEY or type below.`
            : 'Audio recorded, but GEMINI_API_KEY is not set in .env.local and browser SpeechRecognition returned no text.',
        )
      } else {
        setStatusMessage(
          `No speech detected (${srErr || diarizeError || 'check mic input in Chrome'}).`,
        )
      }
      return
    }

    // Start listening immediately
    try {
      browserTranscriptRef.current = ''
      speechErrorRef.current = null
      const rec = recorderRef.current ?? new SilentRoomRecorder()
      recorderRef.current = rec
      await rec.start((lvl) => setMicLevel(lvl))

      // Start parallel browser SpeechRecognition with interimResults=true for instant zero-key capture
      const SR =
        (window as unknown as { SpeechRecognition?: new () => BrowserSpeechRecognition })
          .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => BrowserSpeechRecognition })
          .webkitSpeechRecognition
      if (SR) {
        try {
          const sr = new SR()
          sr.continuous = true
          sr.interimResults = true
          sr.lang = 'en-US'
          sr.onresult = (ev) => {
            const parts: string[] = []
            for (let i = 0; i < ev.results.length; i++) {
              const t = ev.results[i][0]?.transcript?.trim()
              if (t) parts.push(t)
            }
            const joined = parts.join(' ').trim()
            browserTranscriptRef.current = joined
            if (joined) {
              const preview = joined.length > 72 ? `...${joined.slice(-72)}` : joined
              setStatusMessage(`Hearing: "${preview}"`)
            }
          }
          sr.onerror = (ev) => {
            speechErrorRef.current = ev.error || 'speech-error'
          }
          sr.start()
          speechRecRef.current = sr
        } catch {
          /* optional fallback */
        }
      }

      setListenMode('listening_silently')
      setStatusMessage('Listening — speak naturally, then click "Draw Now".')
    } catch (err) {
      setStatusMessage(
        `Microphone unavailable: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }, [activeSpeaker, listenMode, runParallelRender, speakers, store])

  const handleSubmitText = useCallback(
    async (text: string) => {
      const parsed = parseTextIntoTurns(text, speakers, activeSpeaker)
      const merged = [...store.getSnapshot().turns, ...parsed]
      store.setTurns(merged)
      await runParallelRender(parsed, true)
    },
    [activeSpeaker, runParallelRender, speakers, store],
  )

  const handleEnrollSpeaker = useCallback(
    async (speakerId: SpeakerId) => {
      const sp = speakers.find((s) => s.id === speakerId)
      if (!sp) return
      setEnrollingSpeakerId(speakerId)
      setStatusMessage(`Say "Hi, I'm ${sp.displayName}" (3s)...`)
      try {
        const clip = await recordEnrollmentClip(3000)
        setSpeakers((prev) =>
          prev.map((s) =>
            s.id === speakerId ? { ...s, enrolledClipBase64: clip.audioBase64 } : s,
          ),
        )
        setStatusMessage(`Saved voice check-in for ${sp.displayName}.`)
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
        listenMode={listenMode}
        toolMode={toolMode}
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
        onPrimaryMicAction={() => void handlePrimaryMicAction()}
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
