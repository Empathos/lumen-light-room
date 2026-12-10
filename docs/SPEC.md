# SPEC — Lumen Light Room v0.1

Binding engineering contract for Phase 1 (Google-native silent-listen + 3-speaker parallel flowcharts) with explicit extension seams for Phase 2 (LiveKit + Speechmatics hybrid rooms).

---

## S1. Commands & Environment

- `npm install` — install dependencies
- `npm run dev` — Vite dev server + local API proxy (`http://localhost:5290`)
- `npm run typecheck` — `tsc -b --noEmit`
- `npm test` — `vitest run`
- `npm run build` — `tsc -b && vite build`

All API keys remain server-side (`server/backend.ts` via Vite middleware locally or serverless functions in production). Keys must never be exposed to client bundles.

---

## S2. Core Domain Types (`src/types/room.ts`)

```ts
export type SpeakerId = 'speaker_1' | 'speaker_2' | 'speaker_3'

export type AudioSourceMode = 'shared-mic' | 'multi-device' | 'hybrid'

export type ListenMode = 'idle' | 'listening_silently' | 'diarizing' | 'drawing'

export type FlowNodeKind = 'start' | 'process' | 'decision' | 'note' | 'end'

export interface SpeakerProfile {
  id: SpeakerId
  displayName: string        // e.g., "Mitchell" or default "Speaker 1"
  color: string              // Hex accent for lane header, nodes, and connectors
  laneIndex: 0 | 1 | 2
  enrolledClipBase64?: string
}

export interface DiarizedTurn {
  id: string
  speakerId: SpeakerId
  speakerLabel: string
  text: string
  startMs: number
  endMs: number
  confidence?: number
}

export interface FlowNode {
  id: string                 // Unique within speaker lane (prefixed by speakerId on canvas)
  kind: FlowNodeKind
  label: string
  detail?: string
}

export interface FlowEdge {
  id: string
  from: string
  to: string
  label?: string             // e.g., "Yes", "No", "Retry"
}

export interface CanvasFlowPatch {
  id: string
  speakerId: SpeakerId
  author: 'assistant' | 'user'
  kind: FlowNodeKind | 'ink'
  label: string
  detail?: string
  bounds: Bounds
  svg: string
  color: string
  tags: Record<string, string> // e.g., source.speaker, ai.description
}

export interface SpeakerCursor {
  speakerId: SpeakerId
  displayName: string
  color: string
  x: number
  y: number
  updatedAt: number
}
```

---

## S3. Server API Contract (`server/backend.ts`)

| Endpoint | Method | Purpose | Phase |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Liveness + configured provider flags (no secrets) | Phase 1 |
| `/api/live-token` | `POST` | Mint ephemeral Gemini Live API token for WebSocket session | Phase 1 |
| `/api/diarize` | `POST` | Diarize buffered room audio (`audioBase64`, `mimeType`, optional `enrolledSpeakers[]`) → `{ turns: DiarizedTurn[] }` using `gemini-3.5-transcribe` / `gemini-2.5-flash` | Phase 1 |
| `/api/flowchart/generate` | `POST` | Generate a structured `SpeakerFlowchart` JSON (`nodes[]`, `edges[]`) from one speaker's turns + recognized board sketches (invoked 3× in parallel via `Promise.all`) | Phase 1 |
| `/api/image/describe` | `POST` | Delegated async vision pre-read of a user's hand-drawn `CanvasInkPatch` (`imageBase64`, `mimeType`) → `{ description: string }` via `gemini-2.5-flash` (ADR-0005) | Phase 1 |
| `/api/room/token` | `POST` | Mint LiveKit room token for hybrid multi-device audio + Yjs Data Channel board sync (ADR-0004, ADR-0006) | Phase 2 |

---

## S4. Gemini Live Tool Contract (`src/realtime/geminiLiveClient.ts`)

Tools are declared with **`behavior: 'NON_BLOCKING'`** so parallel flowchart execution never freezes voice interaction:

1. `start_silent_listen {}` — enters `listening_silently`, mutes TTS/backchannel output, starts audio capture.
2. `draw_speaker_flowcharts { instruction?: string, speakers?: SpeakerId[] }` — stops/snapshots the silent buffer, runs diarization (in `shared-mic` mode), triggers 3× parallel flowchart generation, and streams nodes + connectors into each speaker's lane. Scheduling: intermediate steps `SILENT`; completion notification `WHEN_IDLE`.
3. `revise_speaker_flowchart { speakerId: SpeakerId, instruction: string }` — updates one speaker's flowchart in place without disturbing the other two lanes.
4. `connect_across_speakers { fromSpeaker: SpeakerId, fromLabel: string, toSpeaker: SpeakerId, toLabel: string, label?: string }` — adds a cross-lane dependency arrow between two speakers' nodes.

---

## S5. Deterministic 3-Lane Layout (`src/flowchart/layout.ts`)

- Three parallel vertical lanes (`laneIndex` `0`, `1`, `2`) separated by `LANE_GAP_X` (`140px`), each with a fixed `LANE_WIDTH` (`460px`) and header banner.
- Nodes inside each lane are laid out top-to-bottom using deterministic DAG layering (topological rank + horizontal centering for branches) so **no two nodes within or across lanes ever overlap**.
- Each laid-out node yields a `CanvasFlowPatch` (`id`, `speakerId`, `bounds`, `kind`, `label`, `svg`, `tags: { 'source.speaker': speakerId }`), and each edge yields a `CanvasFlowLink` (`id`, `fromPatchId`, `toPatchId`, `label`, `color`).

---

## S6. Incremental Live Assembly (`src/flowchart/parallelRunner.ts`)

- `runParallelSpeakerFlowcharts()` executes all 3 speaker generators concurrently (`Promise.all`).
- As each speaker's graph resolves, nodes and edges are emitted step-by-step (configurable stagger, default `90ms` per object in UI, `0ms` in tests) via `onNodePlaced` / `onEdgePlaced` callbacks so users visibly watch all three flowcharts construct in real time.

---

## S7. Freehand Drawing & Sketch Recognition (`src/canvas/ink.ts`, ADR-0005)

- Users can toggle **Draw / Pencil** mode to sketch directly on `RoomCanvas`.
- Pointer paths are smoothed via midpoint-quadratic Bézier interpolation into a standalone SVG `CanvasFlowPatch` (`author: 'user'`, `kind: 'ink'`), automatically tagged with the lane's `source.speaker` when drawn inside a speaker lane.
- On stroke completion, the patch is rasterized and posted asynchronously to `POST /api/image/describe`; the returned summary is written into `tags['ai.description']` and included in the board inventory passed to Gemini Live and `/api/flowchart/generate`.

---

## S8. Multiplayer State Seam (`src/store/roomStore.ts`, ADR-0006)

- All canvas mutations (`upsertLane`, `upsertPatch`, `movePatch`, `removePatch`, `upsertLink`, `setTurns`, `setCursor`, `clear`) flow through a single `RoomStore` interface.
- **Phase 1:** `LocalRoomStore` (in-memory + `localStorage` persistence).
- **Phase 2:** `YjsRoomStore` backed by a Yjs `Y.Doc` keyed by `?room=<room-id>` and synced over LiveKit Data Channels (or a Yjs WebSocket relay), enabling all 3 speakers to open the same URL on 3 different devices and collaborate simultaneously on one shared board with live color-coded cursors.
