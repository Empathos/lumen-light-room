import type { CanvasToolMode } from '../canvas/RoomCanvas'
import type {
  AudioSourceMode,
  DiarizedTurn,
  ListenMode,
  SpeakerId,
  SpeakerProfile,
} from '../types/room'

interface ControlDockProps {
  listenMode: ListenMode
  audioMode: AudioSourceMode
  toolMode: CanvasToolMode
  liveStatus: 'disconnected' | 'connecting' | 'connected'
  micLevel: number
  enrollingSpeakerId: SpeakerId | null
  activeSpeakerId: SpeakerId
  speakers: readonly SpeakerProfile[]
  turns: readonly DiarizedTurn[]
  canUndo: boolean
  canRedo: boolean
  statusMessage: string
  onSelectActiveSpeaker: (id: SpeakerId) => void
  onRenameSpeaker: (id: SpeakerId, name: string) => void
  onEnrollSpeaker: (id: SpeakerId) => void
  onToggleToolMode: () => void
  onToggleSilentListen: () => void
  onTriggerDrawFlowcharts: () => void
  onToggleLiveSession: () => void
  onRunOfflineDemo: () => void
  onUndo: () => void
  onRedo: () => void
  onExportMarkdown: () => void
  onClearBoard: () => void
}

export function ControlDock({
  listenMode,
  audioMode,
  toolMode,
  liveStatus,
  micLevel,
  enrollingSpeakerId,
  activeSpeakerId,
  speakers,
  turns,
  canUndo,
  canRedo,
  statusMessage,
  onSelectActiveSpeaker,
  onRenameSpeaker,
  onEnrollSpeaker,
  onToggleToolMode,
  onToggleSilentListen,
  onTriggerDrawFlowcharts,
  onToggleLiveSession,
  onRunOfflineDemo,
  onUndo,
  onRedo,
  onExportMarkdown,
  onClearBoard,
}: ControlDockProps) {
  const isListening = listenMode === 'listening_silently'
  const isBusy = listenMode === 'diarizing' || listenMode === 'drawing' || enrollingSpeakerId !== null

  return (
    <aside className="control-dock">
      <div className="dock-header">
        <div>
          <h1>Lumen Light Room</h1>
          <span className="dock-subtitle">
            3-Speaker Silent-Listen Flowchart Canvas · Mode: {audioMode}
          </span>
        </div>
        <span className={`status-pill status-${listenMode}`}>{listenMode.replace('_', ' ')}</span>
      </div>

      <div className="speaker-chips">
        {speakers.map((s) => {
          const isActive = s.id === activeSpeakerId
          const isEnrolling = enrollingSpeakerId === s.id
          return (
            <div
              key={s.id}
              className={`speaker-chip ${isActive ? 'active' : ''}`}
              style={{ borderColor: s.color }}
              onClick={() => onSelectActiveSpeaker(s.id)}
            >
              <span className="dot" style={{ backgroundColor: s.color }} />
              <input
                aria-label={`Name for ${s.id}`}
                className="speaker-name-input"
                value={s.displayName}
                onChange={(e) => onRenameSpeaker(s.id, e.target.value)}
                onClick={(e) => e.stopPropagation()}
              />
              <button
                type="button"
                className="btn-tiny"
                title="Record 3-second voice check-in for named speaker recognition"
                disabled={isBusy}
                onClick={(e) => {
                  e.stopPropagation()
                  onEnrollSpeaker(s.id)
                }}
              >
                {isEnrolling ? '3s...' : s.enrolledClipBase64 ? '✓ Voice' : 'Check-in'}
              </button>
            </div>
          )
        })}
      </div>

      {isListening && (
        <div className="mic-meter" aria-label="Silent microphone level">
          <div className="mic-meter-fill" style={{ width: `${Math.max(4, Math.round(micLevel * 100))}%` }} />
        </div>
      )}

      <div className="dock-actions">
        <button
          type="button"
          className={isListening ? 'btn-active' : 'btn-primary'}
          disabled={isBusy}
          onClick={onToggleSilentListen}
        >
          {isListening ? 'Stop Silent Listen' : 'Listen Silently'}
        </button>
        <button
          type="button"
          className="btn-accent"
          disabled={isBusy}
          onClick={onTriggerDrawFlowcharts}
        >
          Draw 3 Flowcharts
        </button>
        <button
          type="button"
          className={toolMode === 'draw' ? 'btn-active' : 'btn-ghost'}
          onClick={onToggleToolMode}
          title="Toggle freehand sketching with automatic vision recognition"
        >
          {toolMode === 'draw' ? 'Pencil: ON' : 'Pencil'}
        </button>
        <button
          type="button"
          className={liveStatus === 'connected' ? 'btn-accent' : 'btn-ghost'}
          onClick={onToggleLiveSession}
          title="Connect Gemini Live NON_BLOCKING command session"
        >
          {liveStatus === 'connected'
            ? 'Live: ON'
            : liveStatus === 'connecting'
              ? 'Live...'
              : 'Gemini Live'}
        </button>
        <button type="button" className="btn-ghost" disabled={isBusy} onClick={onRunOfflineDemo}>
          Demo
        </button>
        <button type="button" className="btn-ghost" disabled={!canUndo} onClick={onUndo} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button type="button" className="btn-ghost" disabled={!canRedo} onClick={onRedo} title="Redo (Ctrl+Shift+Z)">
          Redo
        </button>
        <button type="button" className="btn-ghost" onClick={onExportMarkdown}>
          Export .md
        </button>
        <button type="button" className="btn-ghost" disabled={isBusy} onClick={onClearBoard}>
          Clear
        </button>
      </div>

      <p className="dock-status-line">{statusMessage}</p>

      {turns.length > 0 && (
        <div className="transcript-preview">
          {turns.map((t) => {
            const speaker = speakers.find((s) => s.id === t.speakerId)
            return (
              <div key={t.id} className="transcript-row">
                <strong style={{ color: speaker?.color ?? '#e2e8f0' }}>{t.speakerLabel}:</strong>{' '}
                <span>{t.text}</span>
              </div>
            )
          })}
        </div>
      )}
    </aside>
  )
}
