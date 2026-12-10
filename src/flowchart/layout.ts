import type {
  CanvasFlowLink,
  CanvasFlowPatch,
  FlowNodeKind,
  SpeakerFlowchart,
  SpeakerLaneBounds,
  SpeakerProfile,
} from '../types/room'
import { renderFlowNodeSvg } from './stencils'

export const LANE_WIDTH = 460
export const LANE_GAP_X = 140
export const LANE_ORIGIN_X = 60
export const LANE_ORIGIN_Y = 60
export const LANE_HEADER_H = 56
export const LAYER_GAP_Y = 64
export const SIBLING_GAP_X = 28

function nodeDimensions(kind: FlowNodeKind): { w: number; h: number } {
  switch (kind) {
    case 'start':
    case 'end':
      return { w: 190, h: 52 }
    case 'decision':
      return { w: 200, h: 96 }
    case 'note':
      return { w: 210, h: 68 }
    case 'process':
    default:
      return { w: 210, h: 66 }
  }
}

export interface LaidOutLane {
  lane: SpeakerLaneBounds
  patches: CanvasFlowPatch[]
  links: CanvasFlowLink[]
}

/**
 * Computes deterministic, collision-free coordinates for one speaker's flowchart
 * inside their assigned vertical lane. Defensively handles cycles and drops
 * dangling edges referencing unknown node IDs (RISK-004).
 */
export function layoutSpeakerFlowchart(
  chart: SpeakerFlowchart,
  speaker: SpeakerProfile,
): LaidOutLane {
  const laneX = LANE_ORIGIN_X + speaker.laneIndex * (LANE_WIDTH + LANE_GAP_X)
  const nodeIds = new Set(chart.nodes.map((n) => n.id))
  const validEdges = chart.edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to) && e.from !== e.to)

  // Longest-path topological layering (cycle-safe via visited guard)
  const incoming = new Map<string, string[]>()
  const outgoing = new Map<string, string[]>()
  for (const n of chart.nodes) {
    incoming.set(n.id, [])
    outgoing.set(n.id, [])
  }
  for (const e of validEdges) {
    incoming.get(e.to)!.push(e.from)
    outgoing.get(e.from)!.push(e.to)
  }

  const rank = new Map<string, number>()
  const queue: string[] = []
  for (const n of chart.nodes) {
    if ((incoming.get(n.id)?.length ?? 0) === 0) {
      rank.set(n.id, 0)
      queue.push(n.id)
    }
  }
  if (queue.length === 0 && chart.nodes.length > 0) {
    rank.set(chart.nodes[0].id, 0)
    queue.push(chart.nodes[0].id)
  }

  const maxDepth = Math.max(chart.nodes.length, 1)
  while (queue.length > 0) {
    const id = queue.shift()!
    const currentRank = rank.get(id) ?? 0
    for (const next of outgoing.get(id) ?? []) {
      const candidate = Math.min(currentRank + 1, maxDepth)
      if ((rank.get(next) ?? -1) < candidate) {
        rank.set(next, candidate)
        queue.push(next)
      }
    }
  }

  // Assign any disconnected/cyclic nodes sequentially
  let fallbackRank = 0
  for (const r of rank.values()) fallbackRank = Math.max(fallbackRank, r)
  for (const n of chart.nodes) {
    if (!rank.has(n.id)) {
      rank.set(n.id, fallbackRank)
    }
  }

  // Group nodes by layer
  const layers = new Map<number, typeof chart.nodes>()
  for (const n of chart.nodes) {
    const r = rank.get(n.id) ?? 0
    const bucket = layers.get(r) ?? []
    bucket.push(n)
    layers.set(r, bucket)
  }

  const sortedLayerKeys = [...layers.keys()].sort((a, b) => a - b)
  const patches: CanvasFlowPatch[] = []
  const patchIdMap = new Map<string, string>()

  let cursorY = LANE_ORIGIN_Y + LANE_HEADER_H + 32
  let maxLaneWidth = LANE_WIDTH

  for (const key of sortedLayerKeys) {
    const row = layers.get(key) ?? []
    const dims = row.map((n) => nodeDimensions(n.kind))
    const rowWidth =
      dims.reduce((sum, d) => sum + d.w, 0) + Math.max(0, row.length - 1) * SIBLING_GAP_X
    const rowHeight = dims.reduce((max, d) => Math.max(max, d.h), 0)

    if (rowWidth + 48 > maxLaneWidth) {
      maxLaneWidth = rowWidth + 48
    }

    let cursorX = laneX + Math.max(24, (LANE_WIDTH - rowWidth) / 2)
    row.forEach((node, idx) => {
      const { w, h } = dims[idx]
      const patchId = `${speaker.id}::${node.id}`
      patchIdMap.set(node.id, patchId)
      const y = cursorY + (rowHeight - h) / 2
      patches.push({
        id: patchId,
        speakerId: speaker.id,
        author: 'assistant',
        kind: node.kind,
        label: node.label,
        detail: node.detail,
        bounds: { x: Math.round(cursorX), y: Math.round(y), w, h },
        svg: renderFlowNodeSvg(node.kind, node.label, speaker.color, w, h),
        color: speaker.color,
        tags: {
          'source.speaker': speaker.id,
          'source.speakerName': speaker.displayName,
          'source.flowKind': node.kind,
        },
      })
      cursorX += w + SIBLING_GAP_X
    })

    cursorY += rowHeight + LAYER_GAP_Y
  }

  const links: CanvasFlowLink[] = validEdges.map((edge) => ({
    id: `${speaker.id}::edge::${edge.id}`,
    speakerId: speaker.id,
    fromPatchId: patchIdMap.get(edge.from)!,
    toPatchId: patchIdMap.get(edge.to)!,
    label: edge.label,
    color: speaker.color,
  }))

  return {
    lane: {
      speakerId: speaker.id,
      title: `${speaker.displayName} — ${chart.title}`,
      color: speaker.color,
      bounds: {
        x: laneX,
        y: LANE_ORIGIN_Y,
        w: maxLaneWidth,
        h: Math.max(320, cursorY - LANE_ORIGIN_Y + 24),
      },
    },
    patches,
    links,
  }
}
