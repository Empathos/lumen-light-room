import { useState } from 'react'
import type { CanvasToolMode } from '../canvas/RoomCanvas'
import type { DiarizedTurn, ListenMode, SpeakerId, SpeakerProfile } from '../types/room'

interface ControlDockProps {
  listenMode: ListenMode
  toolMode: CanvasToolMode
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
  onPrimaryMicAction: () => void
  onSubmitText: (text: string) => void
  onFitView: () => void
  onRunOfflineDemo: () => void
  onUndo: () => void
  onRedo: () => void
  onExportMarkdown: () => void
  onClearBoard: () => void
}

/**
 * Minimal, Lumen-Light-style single-row floating pill at the bottom center.
 * Keeps 95% of the screen open for the 3-speaker canvas; secondary controls
 * (speaker check-ins, undo/redo, export, transcript) live cleanly in a compact
 * collapsible popover.
 */
export function ControlDock({
  listenMode,
  toolMode,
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
  onPrimaryMicAction,
  onSubmitText,
  onFitView,
  onRunOfflineDemo,
  onUndo,
  onRedo,
  onExportMarkdown,
  onClearBoard,
}: ControlDockProps) {
  const [inputText, setInputText] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)

  const isListening = listenMode === 'listening_silently'
  const isBusy = listenMode === 'diarizing' || listenMode === 'drawing' || enrollingSpeakerId !== null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = inputText.trim()
    if (!trimmed || isBusy) return
    onSubmitText(trimmed)
    setInputText('')
  }

  return (
    <div className="floating-bar-wrap">
      {drawerOpen && (
        <div className="more-popover">
          <div className="popover-section">
            <div className="popover-label">Speakers (click to draw in lane · optional 3s voice check-in)</div>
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
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation()
                        onEnrollSpeaker(s.id)
                      }}
                    >
                      {isEnrolling ? '3s...' : s.enrolledClipBase64 ? '✓' : 'Voice'}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="popover-actions">
            <button type="button" className="btn-ghost" onClick={onFitView}>
              Fit View
            </button>
            <button type="button" className="btn-ghost" disabled={!canUndo} onClick={onUndo}>
              Undo
            </button>
            <button type="button" className="btn-ghost" disabled={!canRedo} onClick={onRedo}>
              Redo
            </button>
            <button type="button" className="btn-ghost" onClick={onExportMarkdown}>
              Export .md
            </button>
            <button type="button" className="btn-ghost" disabled={isBusy} onClick={onRunOfflineDemo}>
              Demo
            </button>
            <button type="button" className="btn-ghost" disabled={isBusy} onClick={onClearBoard}>
              Clear
            </button>
          </div>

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
        </div>
      )}

      {statusMessage && <div className="floating-toast">{statusMessage}</div>}

      <div className="command-pill">
        <button
          type="button"
          className={`pill-mic-btn ${isListening ? 'listening' : ''}`}
          disabled={isBusy}
          onClick={onPrimaryMicAction}
        >
          <span
            className="mic-dot"
            style={isListening ? { transform: `scale(${1 + micLevel * 0.7})` } : undefined}
          />
          {listenMode === 'diarizing'
            ? 'Separating...'
            : listenMode === 'drawing'
              ? 'Drawing...'
              : isListening
                ? 'Draw Now'
                : 'Listen'}
        </button>

        <form className="pill-form" onSubmit={handleSubmit}>
          <input
            type="text"
            className="pill-input"
            placeholder="Talk, or type ideas (e.g. Speaker 1: ..., Speaker 2: ...) and press Enter"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isBusy}
          />
        </form>

        <button
          type="button"
          className={`pill-icon-btn ${toolMode === 'draw' ? 'active' : ''}`}
          title="Freehand Pencil"
          onClick={onToggleToolMode}
        >
          ✎
        </button>

        <button
          type="button"
          className={`pill-icon-btn ${drawerOpen ? 'active' : ''}`}
          title="Speakers, Undo, Export & Options"
          onClick={() => setDrawerOpen((o) => !o)}
        >
          ⋯
        </button>
      </div>
    </div>
  )
}
