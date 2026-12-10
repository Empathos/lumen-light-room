import type { AudioSourceMode, DiarizedTurn, ListenMode, SpeakerProfile } from '../types/room'

interface ControlDockProps {
  listenMode: ListenMode
  audioMode: AudioSourceMode
  speakers: readonly SpeakerProfile[]
  turns: readonly DiarizedTurn[]
  statusMessage: string
  onToggleSilentListen: () => void
  onTriggerDrawFlowcharts: () => void
  onRunOfflineDemo: () => void
  onClearBoard: () => void
}

export function ControlDock({
  listenMode,
  audioMode,
  speakers,
  turns,
  statusMessage,
  onToggleSilentListen,
  onTriggerDrawFlowcharts,
  onRunOfflineDemo,
  onClearBoard,
}: ControlDockProps) {
  const isListening = listenMode === 'listening_silently'
  const isBusy = listenMode === 'diarizing' || listenMode === 'drawing'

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
        {speakers.map((s) => (
          <div key={s.id} className="speaker-chip" style={{ borderColor: s.color }}>
            <span className="dot" style={{ backgroundColor: s.color }} />
            <span>{s.displayName}</span>
          </div>
        ))}
      </div>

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
        <button type="button" className="btn-ghost" disabled={isBusy} onClick={onRunOfflineDemo}>
          Demo 3-Speaker Flow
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
