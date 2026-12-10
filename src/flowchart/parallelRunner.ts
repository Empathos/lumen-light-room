import type {
  CanvasFlowLink,
  CanvasFlowPatch,
  DiarizedTurn,
  SpeakerFlowchart,
  SpeakerId,
  SpeakerLaneBounds,
  SpeakerProfile,
} from '../types/room'
import { layoutSpeakerFlowchart } from './layout'

export type FlowchartGeneratorFn = (
  speaker: SpeakerProfile,
  turns: DiarizedTurn[],
  instruction?: string,
) => Promise<SpeakerFlowchart>

export interface ParallelRunnerCallbacks {
  onLaneReady?: (lane: SpeakerLaneBounds) => void
  onNodePlaced?: (patch: CanvasFlowPatch) => void
  onEdgePlaced?: (link: CanvasFlowLink) => void
  onSpeakerError?: (speakerId: SpeakerId, error: Error) => void
}

export interface ParallelRunnerOptions {
  staggerMs?: number
  instruction?: string
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}

/**
 * Fans out flowchart generation for all active speakers concurrently via
 * Promise.all, lays out each speaker into their dedicated lane, and emits
 * patches + links step-by-step so the user watches all three flowcharts build
 * side-by-side in real time.
 */
export async function runParallelSpeakerFlowcharts(
  speakers: readonly SpeakerProfile[],
  turns: readonly DiarizedTurn[],
  generator: FlowchartGeneratorFn,
  callbacks: ParallelRunnerCallbacks,
  options: ParallelRunnerOptions = {},
): Promise<{ patches: CanvasFlowPatch[]; links: CanvasFlowLink[]; lanes: SpeakerLaneBounds[] }> {
  const staggerMs = options.staggerMs ?? 0
  const allPatches: CanvasFlowPatch[] = []
  const allLinks: CanvasFlowLink[] = []
  const allLanes: SpeakerLaneBounds[] = []

  const activeSpeakers = speakers.filter((s) =>
    turns.some((t) => t.speakerId === s.id && t.text.trim().length > 0),
  )

  await Promise.all(
    activeSpeakers.map(async (speaker) => {
      try {
        const speakerTurns = turns.filter((t) => t.speakerId === speaker.id)
        const chart = await generator(speaker, speakerTurns, options.instruction)
        const laidOut = layoutSpeakerFlowchart(chart, speaker)

        allLanes.push(laidOut.lane)
        callbacks.onLaneReady?.(laidOut.lane)

        for (const patch of laidOut.patches) {
          allPatches.push(patch)
          callbacks.onNodePlaced?.(patch)
          await sleep(staggerMs)
        }

        for (const link of laidOut.links) {
          allLinks.push(link)
          callbacks.onEdgePlaced?.(link)
          await sleep(Math.round(staggerMs * 0.5))
        }
      } catch (err) {
        callbacks.onSpeakerError?.(
          speaker.id,
          err instanceof Error ? err : new Error(String(err)),
        )
      }
    }),
  )

  return { patches: allPatches, links: allLinks, lanes: allLanes }
}
