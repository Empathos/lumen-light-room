import React, { useMemo, useRef, useState } from 'react'
import type { CanvasFlowLink, CanvasFlowPatch, SpeakerLaneBounds } from '../types/room'

interface RoomCanvasProps {
  lanes: readonly SpeakerLaneBounds[]
  patches: readonly CanvasFlowPatch[]
  links: readonly CanvasFlowLink[]
  onMovePatch: (patchId: string, x: number, y: number) => void
}

/**
 * Infinite pan/zoom spatial canvas modeled on Lumen Light Beyond's DOM
 * compositor: renders 3 color-coded speaker lanes, individually draggable SVG
 * flowchart patches, and a live SVG connector layer that re-anchors arrows as
 * nodes move.
 */
export function RoomCanvas({ lanes, patches, links, onMovePatch }: RoomCanvasProps) {
  const [camera, setCamera] = useState({ x: 40, y: 24, zoom: 0.88 })
  const [selectedId, setSelectedId] = useState<string | null>(null)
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

  const patchById = useMemo(() => {
    const map = new Map<string, CanvasFlowPatch>()
    for (const p of patches) map.set(p.id, p)
    return map
  }, [patches])

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.08 : 0.92
    setCamera((c) => ({
      ...c,
      zoom: Math.min(2.2, Math.max(0.35, Number((c.zoom * factor).toFixed(3)))),
    }))
  }

  const handleBackgroundPointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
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
    panRef.current = null
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  return (
    <div
      className="room-canvas-viewport"
      onWheel={handleWheel}
      onPointerDown={handleBackgroundPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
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

        {/* Live re-anchoring SVG connector overlay */}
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
        </svg>

        {patches.map((patch) => (
          <div
            key={patch.id}
            data-patch-id={patch.id}
            className={`flow-patch ${selectedId === patch.id ? 'selected' : ''}`}
            style={{
              left: patch.bounds.x,
              top: patch.bounds.y,
              width: patch.bounds.w,
              height: patch.bounds.h,
            }}
            onPointerDown={(e) => {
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
            dangerouslySetInnerHTML={{ __html: patch.svg }}
          />
        ))}
      </div>
    </div>
  )
}
