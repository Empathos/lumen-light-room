import { useState } from 'react'
import type { CanvasToolMode } from '../canvas/RoomCanvas'
import type { LiveConnectionStatus } from '../realtime/geminiLiveClient'
import type { SpeakerId, SpeakerProfile } from '../types/room'

export interface ChatLine {
  id: string
  role: 'user' | 'assistant'
  text: string
}

interface ControlDockProps {
  liveStatus: LiveConnectionStatus
  toolMode: CanvasToolMode
  micLevel: number
  activeSpeakerId: SpeakerId
  speakers: readonly SpeakerProfile[]
  chatLog: readonly ChatLine[]
  canUndo: boolean
  canRedo: boolean
  statusMessage: string
  onSelectActiveSpeaker: (id: SpeakerId) => void
  onRenameSpeaker: (id: SpeakerId, name: string) => void
  onToggleToolMode: () => void
  onToggleVoiceCall: () => void
  onSubmitText: (text: string) => void
  onFitView: () => void
  onRunOfflineDemo: () => void
  onUndo: () => void
  onRedo: () => void
  onExportMarkdown: () => void
  onClearBoard: () => void
}

/**
 * Minimal, Lumen-Light-style single-row floating pill at the bottom center:
 * click "Talk to Lumen" and have a real spoken conversation, then ask her to
 * diagram anytime.
 */
export function ControlDock({
  liveStatus,
  toolMode,
  micLevel,
  activeSpeakerId,
  speakers,
  chatLog,
  canUndo,
  canRedo,
  statusMessage,
  onSelectActiveSpeaker,
  onRenameSpeaker,
  onToggleToolMode,
  onToggleVoiceCall,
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

  const isLive = liveStatus === 'connected'
  const isConnecting = liveStatus === 'connecting'

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = inputText.trim()
    if (!trimmed) return
    onSubmitText(trimmed)
    setInputText('')
  }

  return (
    <div className="floating-bar-wrap">
      {drawerOpen && (
        <div className="more-popover">
          <div className="popover-section">
            <div className="popover-label">Speaker Lanes (click to pick pencil color)</div>
            <div className="speaker-chips">
              {speakers.map((s) => (
                <div
                  key={s.id}
                  className={`speaker-chip ${s.id === activeSpeakerId ? 'active' : ''}`}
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
                </div>
              ))}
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
            <button type="button" className="btn-ghost" onClick={onRunOfflineDemo}>
              3-Speaker Demo
            </button>
            <button type="button" className="btn-ghost" onClick={onClearBoard}>
              Clear
            </button>
          </div>

          {chatLog.length > 0 && (
            <div className="transcript-preview">
              {chatLog.slice(-12).map((line) => (
                <div key={line.id} className="transcript-row">
                  <strong style={{ color: line.role === 'assistant' ? '#34d399' : '#60a5fa' }}>
                    {line.role === 'assistant' ? 'Lumen' : 'You'}:
                  </strong>{' '}
                  <span>{line.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {statusMessage && <div className="floating-toast">{statusMessage}</div>}

      <div className="command-pill">
        <button
          type="button"
          className={`pill-mic-btn ${isLive ? 'listening' : ''}`}
          disabled={isConnecting}
          onClick={onToggleVoiceCall}
        >
          <span
            className="mic-dot"
            style={isLive ? { transform: `scale(${1 + micLevel * 0.85})` } : undefined}
          />
          {isConnecting ? 'Connecting...' : isLive ? 'End Call' : 'Talk to Lumen'}
        </button>

        <form className="pill-form" onSubmit={handleSubmit}>
          <input
            type="text"
            className="pill-input"
            placeholder={
              isLive
                ? 'Or type to Lumen while talking...'
                : 'Click "Talk to Lumen" to speak, or type here and press Enter'
            }
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
          />
        </form>

        <button
          type="button"
          className={`pill-icon-btn ${toolMode === 'draw' ? 'active' : ''}`}
          title="Freehand Pencil (Lumen sees what you draw)"
          onClick={onToggleToolMode}
        >
          ✎
        </button>

        <button
          type="button"
          className={`pill-icon-btn ${drawerOpen ? 'active' : ''}`}
          title="Transcript, Speakers, Undo & Export"
          onClick={() => setDrawerOpen((o) => !o)}
        >
          ⋯
        </button>
      </div>
    </div>
  )
}
