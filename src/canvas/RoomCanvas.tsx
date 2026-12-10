import React, { useEffect, useMemo, useRef, useState } from 'react'
import type {
  CanvasFlowLink,
  CanvasFlowPatch,
  SpeakerCursor,
  SpeakerLaneBounds,
  SpeakerProfile,
} from '../types/room'
import { strokesToInkPatch, type InkStroke } from './ink'

export type CanvasToolMode = 'select' | 'draw'

interface RoomCanvasProps {
  lanes: readonly SpeakerLaneBounds[]
  patches: readonly CanvasFlowPatch[]
  links: readonly CanvasFlowLink[]
  cursors?: readonly SpeakerCursor[]
  toolMode: CanvasToolMode
  activeSpeaker: SpeakerProfile
  fitTrigger: number
  onMovePatch: (patchId: string, x: number, y: number) => void
  onRemovePatch: (patchId: string) => void
  onSketchComplete: (patch: CanvasFlowPatch) => void
}

/**
 * Infinite pan/zoom spatial canvas modeled on Lumen Light Beyond's DOM
 * compositor: auto-fits all active speaker lanes into view, supports draggable
 * SVG flowchart objects, freehand user sketching, and live re-anchoring arrows.
 */
export function RoomCanvas({
  lanes,
  patches,
  links,
  cursors = [],
  toolMode,
  activeSpeaker,
  fitTrigger,
  onMovePatch,
  onRemovePatch,
  onSketchComplete,
}: RoomCanvasProps) {
  const [camera, setCamera] = useState({ x: 32, y: 20, zoom: 0.72 })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [liveStroke, setLiveStroke] = useState<InkStroke | null>(null)

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  )
  const dragRef = useRef<{
    patchId: string
    startX: number
    startY: number
    origX: number
    origY: number
  } | null>(null)
  const drawingRef = useRef<InkStroke | null>(null)

  const patchById = useMemo(() => {
    const map = new Map<string, CanvasFlowPatch>()
    for (const p of patches) map.set(p.id, p)
    return map
  }, [patches])

  // Auto-fit camera whenever lanes appear or fitTrigger increments so all 3 lanes stay visible
  useEffect(() => {
    const el = viewportRef.current
    if (!el || lanes.length === 0) return
    const vw = el.clientWidth
    const vh = el.clientHeight - 88 // leave breathing room for the slim bottom pill
    if (vw <= 0 || vh <= 0) return

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const l of lanes) {
      minX = Math.min(minX, l.bounds.x)
      minY = Math.min(minY, l.bounds.y)
      maxX = Math.max(maxX, l.bounds.x + l.bounds.w)
      maxY = Math.max(maxY, l.bounds.y + l.bounds.h)
    }
    const contentW = Math.max(1, maxX - minX)
    const contentH = Math.max(1, maxY - minY)
    const pad = 40
    const zoom = Math.min(1.05, Math.max(0.35, Math.min((vw - pad * 2) / contentW, (vh - pad * 2) / contentH)))
    const x = Math.round((vw - contentW * zoom) / 2 - minX * zoom)
    const y = Math.round(Math.max(20, (vh - contentH * zoom) / 2 - minY * zoom))
    setCamera({ x, y, zoom: Number(zoom.toFixed(3)) })
  }, [lanes, fitTrigger])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedId) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        onRemovePatch(selectedId)
        setSelectedId(null)
      } else if (e.key === 'Escape') {
        setSelectedId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onRemovePatch, selectedId])

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect()
    const sx = clientX - (rect?.left ?? 0)
    const sy = clientY - (rect?.top ?? 0)
    return {
      x: (sx - camera.x) / camera.zoom,
      y: (sy - camera.y) / camera.zoom,
    }
  }

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.08 : 0.92
    setCamera((c) => ({
      ...c,
      zoom: Math.min(2.2, Math.max(0.3, Number((c.zoom * factor).toFixed(3)))),
    }))
  }

  const handleBackgroundPointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (toolMode === 'draw') {
      setSelectedId(null)
      const pt = screenToWorld(e.clientX, e.clientY)
      drawingRef.current = [pt]
      setLiveStroke([pt])
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if ((e.target as HTMLElement).closest('[data-patch-id]')) return
    setSelectedId(null)
    panRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: camera.x,
      origY: camera.y,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (drawingRef.current) {
      const pt = screenToWorld(e.clientX, e.clientY)
      drawingRef.current = [...drawingRef.current, pt]
      setLiveStroke(drawingRef.current)
      return
    }
    if (dragRef.current) {
      const dx = (e.clientX - dragRef.current.startX) / camera.zoom
      const dy = (e.clientY - dragRef.current.startY) / camera.zoom
      onMovePatch(
        dragRef.current.patchId,
        Math.round(dragRef.current.origX + dx),
        Math.round(dragRef.current.origY + dy),
      )
      return
    }
    if (panRef.current) {
      const dx = e.clientX - panRef.current.startX
      const dy = e.clientY - panRef.current.startY
      setCamera((c) => ({ ...c, x: panRef.current!.origX + dx, y: panRef.current!.origY + dy }))
    }
  }

  const handlePointerUp: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (drawingRef.current) {
      const finished = drawingRef.current
      drawingRef.current = null
      setLiveStroke(null)

      const mid = finished[Math.floor(finished.length / 2)]
      const hitLane = lanes.find(
        (l) =>
          mid &&
          mid.x >= l.bounds.x &&
          mid.x <= l.bounds.x + l.bounds.w &&
          mid.y >= l.bounds.y &&
          mid.y <= l.bounds.y + l.bounds.h,
      )
      const speakerId = hitLane?.speakerId ?? activeSpeaker.id
      const color = hitLane?.color ?? activeSpeaker.color
      const patch = strokesToInkPatch([finished], {
        id: `ink-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        speakerId,
        color,
      })
      if (patch) {
        patch.tags['source.speakerName'] = activeSpeaker.displayName
        onSketchComplete(patch)
      }
    }

    panRef.current = null
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  return (
    <div
      ref={viewportRef}
      className={`room-canvas-viewport ${toolMode === 'draw' ? 'tool-draw' : ''}`}
      onWheel={handleWheel}
      onPointerDown={handleBackgroundPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {patches.length === 0 && lanes.length === 0 && (
        <div className="empty-stage-hint">
          <h2>Lumen Light Room</h2>
          <p>Click <strong>Listen</strong> and talk, or type below — I'll separate speakers and diagram your ideas as flowcharts.</p>
        </div>
      )}

      <div
        className="room-canvas-world"
        style={{
          transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
        }}
      >
        {lanes.map((lane) => (
          <div
            key={lane.speakerId}
            className="speaker-lane"
            style={{
              left: lane.bounds.x,
              top: lane.bounds.y,
              width: lane.bounds.w,
              height: lane.bounds.h,
              borderColor: lane.color,
            }}
          >
            <div className="speaker-lane-header" style={{ color: lane.color }}>
              {lane.title}
            </div>
          </div>
        ))}

        <svg className="room-links-layer" width="2" height="2">
          <defs>
            {['#60a5fa', '#34d399', '#fbbf24', '#c084fc'].map((color) => (
              <marker
                key={color}
                id={`arrow-${color.replace('#', '')}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={color} />
              </marker>
            ))}
          </defs>
          {links.map((link) => {
            const from = patchById.get(link.fromPatchId)
            const to = patchById.get(link.toPatchId)
            if (!from || !to) return null
            const x1 = from.bounds.x + from.bounds.w / 2
            const y1 = from.bounds.y + from.bounds.h
            const x2 = to.bounds.x + to.bounds.w / 2
            const y2 = to.bounds.y
            const midY = (y1 + y2) / 2
            const pathD = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`
            const markerId = `url(#arrow-${link.color.replace('#', '')})`
            return (
              <g key={link.id}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={link.color}
                  strokeWidth="2.2"
                  markerEnd={markerId}
                />
                {link.label && (
                  <text
                    x={(x1 + x2) / 2 + 8}
                    y={midY - 4}
                    fill="#cbd5e1"
                    fontSize="11"
                    fontFamily="Inter, system-ui, sans-serif"
                  >
                    {link.label}
                  </text>
                )}
              </g>
            )
          })}
          {liveStroke && liveStroke.length > 1 && (
            <polyline
              points={liveStroke.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              fill="none"
              stroke={activeSpeaker.color}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>

        {patches.map((patch) => {
          const aiDesc = patch.tags['ai.description']
          return (
            <div
              key={patch.id}
              data-patch-id={patch.id}
              className={`flow-patch ${patch.kind === 'ink' ? 'ink-patch' : ''} ${
                selectedId === patch.id ? 'selected' : ''
              }`}
              style={{
                left: patch.bounds.x,
                top: patch.bounds.y,
                width: patch.bounds.w,
                height: patch.bounds.h,
              }}
              onPointerDown={(e) => {
                if (toolMode === 'draw') return
                e.stopPropagation()
                setSelectedId(patch.id)
                dragRef.current = {
                  patchId: patch.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: patch.bounds.x,
                  origY: patch.bounds.y,
                }
              }}
            >
              <div dangerouslySetInnerHTML={{ __html: patch.svg }} />
              {patch.kind === 'ink' && aiDesc && (
                <div className="ink-caption" style={{ borderColor: patch.color }}>
                  {aiDesc}
                </div>
              )}
            </div>
          )
        })}

        {cursors.map((c) => (
          <div
            key={c.speakerId}
            className="remote-cursor"
            style={{ left: c.x, top: c.y, backgroundColor: c.color }}
          >
            {c.displayName}
          </div>
        ))}
      </div>
    </div>
  )
}
