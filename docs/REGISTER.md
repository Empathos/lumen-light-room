# Product Register — Lumen Light Room (LR-)

QTrellis-style product register matching the `Lumen Light` / `Lumen Light Beyond` convention.

## Register

| ID | Item (≤5 words) | From | Status | Proof | Note |
| :--- | :--- | :--- | :--- | :--- | :--- |
| LR-001 | 3-speaker silent-listen whiteboard | — | concept | [PRD](../PRD.md) | Root theme: listen silently to 3 speakers, whiteboard 3 independent flowcharts on command |
| LR-002 | Core domain types & contracts | LR-001 | scaffolded | [room.ts](../src/types/room.ts) | SpeakerProfile, DiarizedTurn, FlowNode, FlowEdge, SpeakerFlowchart |
| LR-003 | Deterministic 3-lane flowchart layout | LR-001 | scaffolded | [layout.ts](../src/flowchart/layout.ts) | Collision-free DAG placement across 3 color-coded lanes; unit tested |
| LR-004 | Flowchart SVG object stencils | LR-001 | scaffolded | [stencils.ts](../src/flowchart/stencils.ts) | Parameterized start/process/decision/note/end SVGs styled per speaker |
| LR-005 | Parallel 3-speaker runner | LR-003 | scaffolded | [parallelRunner.ts](../src/flowchart/parallelRunner.ts) | `Promise.all` across 3 speakers with incremental node/edge emission; unit tested |
| LR-006 | Infinite 3-lane spatial canvas | LR-004 | scaffolded | [RoomCanvas.tsx](../src/canvas/RoomCanvas.tsx) | Pan/zoom DOM compositor, draggable flowchart nodes, live re-anchoring arrows |
| LR-007 | Silent room audio recorder | LR-001 | scaffolded | [silentRecorder.ts](../src/audio/silentRecorder.ts) | Browser MediaRecorder buffer + optional 3-second speaker enrollment clips |
| LR-008 | Google buffered diarization API | LR-007 | planned | [SPEC](SPEC.md) | Phase 1 `/api/diarize` using `gemini-3.5-transcribe` / `gemini-2.5-flash` |
| LR-009 | Live LLM flowchart generator | LR-005 | planned | [SPEC](SPEC.md) | Phase 1 `/api/flowchart/generate` returning strict JSON `{ nodes, edges }` |
| LR-010 | Gemini Live NON_BLOCKING trigger | LR-001 | scaffolded | [geminiLiveClient.ts](../src/realtime/geminiLiveClient.ts) | Ephemeral token WebSocket with `NON_BLOCKING` + `SILENT`/`WHEN_IDLE` scheduling |
| LR-011 | Revise single speaker flowchart | LR-006 | planned | [SPEC](SPEC.md) | Voice/text targeted edits to one lane without disturbing other speakers |
| LR-012 | Local scene persistence + undo | LR-006 | planned | [PRD](../PRD.md) | Port `localStorage` scene persistence & `Ctrl+Z` snapshot stack from Beyond |
| LR-013 | LiveKit hybrid multi-device rooms | LR-001 | planned | [ADR-0004](decisions/ADR-0004-livekit-speechmatics-hybrid-rooms-phase2.md) | Phase 2: 1 shared mic OR 3 separate device tracks in one room |
| LR-014 | Speechmatics live streaming diarization | LR-013 | planned | [ADR-0004](decisions/ADR-0004-livekit-speechmatics-hybrid-rooms-phase2.md) | Phase 2: live speaker-labeled transcript + zero-wait trigger |
| LR-015 | Freehand ink drawing on canvas | LR-006 | scaffolded | [ADR-0005](decisions/ADR-0005-freehand-drawing-and-sketch-recognition.md) | Smoothed SVG user sketches (`ink.ts`) as first-class movable/connectable patches |
| LR-016 | Automatic sketch vision pre-read | LR-015 | planned | [ADR-0005](decisions/ADR-0005-freehand-drawing-and-sketch-recognition.md) | Async HTTP `/api/image/describe` (`gemini-2.5-flash`) writes `ai.description` tag; fed into flowchart & voice context |
| LR-017 | `RoomStore` state seam for sync | LR-006 | scaffolded | [ADR-0006](decisions/ADR-0006-multiplayer-shared-board-yjs-livekit.md) | Unified `RoomStore` contract (`LocalRoomStore` Phase 1 → `YjsRoomStore` Phase 2) |
| LR-018 | 3-device live shared whiteboard | LR-017 | planned | [ADR-0006](decisions/ADR-0006-multiplayer-shared-board-yjs-livekit.md) | Phase 2: Yjs CRDT over LiveKit Data Channels + live color-coded speaker cursors on `?room=<id>` |

## Risks

| ID | Risk (≤5 words) | From | Status | Note |
| :--- | :--- | :--- | :--- | :--- |
| RISK-001 | Overlapping voices hurt diarization | LR-008 | open | Mitigated in Phase 1 by full-buffer context + optional 3s voice check-ins; solved in Phase 2 by per-device tracks |
| RISK-002 | Post-trigger diarization latency | LR-008 | open | Phase 1 buffered diarization adds ~2–5s after command; Phase 2 streaming eliminates wait |
| RISK-003 | Long silent sessions exceed payload | LR-007 | open | Chunk or upload via Gemini Files API for sessions > 5 minutes |
| RISK-004 | LLM emits invalid edge IDs | LR-009 | mitigated | `layout.ts` defensively drops dangling edges and normalizes orphan nodes |
| RISK-005 | Sketch pixels stall voice channel | LR-016 | mitigated | Delegated HTTP `/api/image/describe` keeps pixels off the Gemini Live audio WebSocket (ADR-0005) |
| RISK-006 | Multi-device edit conflicts | LR-018 | mitigated | Yjs CRDT (`YjsRoomStore`) resolves concurrent drags/sketches/AI stamps conflict-free (ADR-0006) |
