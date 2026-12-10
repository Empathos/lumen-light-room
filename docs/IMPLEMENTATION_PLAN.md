# Implementation Plan — Lumen Light Room

Ordered vertical slices prepared for pre-build review. Each slice has explicit verification gates (`npm run typecheck`, `npm test`, and live smoke checks).

---

## Pre-Build Scaffold (Complete — Ready for Review)
- [x] Public repo created at `Empathos/lumen-light-room`
- [x] `PRD.md`, `docs/SPEC.md`, `docs/ARCHITECTURE.md`, `docs/REGISTER.md`, and 4 ADRs authored
- [x] TypeScript + React + Vite + Vitest + CI workflow scaffolded
- [x] Pure 3-lane flowchart auto-layout (`src/flowchart/layout.ts`), SVG object stencils (`src/flowchart/stencils.ts`), and parallel 3-speaker step runner (`src/flowchart/parallelRunner.ts`) implemented with passing unit tests
- [x] Interactive `RoomCanvas` (pan/zoom, 3 speaker lanes, draggable flowchart nodes, live re-anchoring arrows) + floating `ControlDock` + offline 3-speaker demo mode wired

---

## Phase 1 — Google-Native Shared-Mic Build

### Slice 1.1: Silent Recorder + Speaker Voice Check-In (`LR-007`)
- Wire `SilentRecorder` in `ControlDock` with mic permission UX, live volume meter (confirming silent capture), and optional 3-second *"Hi, I'm [Name]"* enrollment per speaker.
- **Gate:** Record 15s multi-voice clip locally; confirm clean WebM/Opus or PCM base64 payload and zero AI audio bleed.

### Slice 1.2: `/api/diarize` Endpoint (`LR-008`)
- Implement `diarizeRoomAudio()` in `server/backend.ts` calling **`gemini-3.5-transcribe` (`diarization: true`)** (with `gemini-2.5-flash` voice-enrolled fallback when speaker reference clips are present).
- **Gate:** Unit tests on response normalization + live 3-speaker test recording returning cleanly attributed `DiarizedTurn[]`.

### Slice 1.3: `/api/flowchart/generate` Parallel Generator (`LR-009`)
- Implement `generateSpeakerFlowchart()` in `server/backend.ts` using Gemini structured JSON output (`responseSchema`) to extract `{ title, nodes, edges }` for one speaker's transcript.
- Wire `runParallelSpeakerFlowcharts()` to fire all 3 calls concurrently (`Promise.all`) and stream nodes + arrows onto `RoomCanvas`.
- **Gate:** 3 speakers' transcripts produce 3 independent, non-overlapping, editable flowcharts side by side in < 5s.

### Slice 1.4: Gemini Live `NON_BLOCKING` Voice Trigger (`LR-010`)
- Implement `/api/live-token` ephemeral token minting and wire `GeminiLiveClient` with `NON_BLOCKING` tool declarations (`start_silent_listen`, `draw_speaker_flowcharts`, `revise_speaker_flowchart`, `connect_across_speakers`) and `SILENT` / `WHEN_IDLE` response scheduling.
- **Gate:** Spoken command *"Lumen, whiteboard what each of us said as flowcharts"* triggers parallel drawing without stalling or double-speaking.

### Slice 1.5: Persistence, Undo/Redo, & Export (`LR-012`)
- Port `localStorage` scene persistence, `Ctrl+Z` snapshot stack, and Markdown/SVG export from `Lumen Light Beyond`.

---

## Phase 2 — Hybrid Rooms (1 Shared Mic or 3 Separate Devices)

### Slice 2.1: LiveKit Room Transport (`LR-013`)
- Implement `/api/room/token` and `LiveKitRoomAdapter` so 1–3 devices can join the same room URL.
- Separate device tracks bypass acoustic diarization (100% deterministic speaker identity).

### Slice 2.2: Speechmatics Realtime Streaming Diarization (`LR-014`)
- Connect Speechmatics Realtime to shared-mic tracks so a live speaker-labeled transcript scrolls during silent listening and flowchart triggers execute with zero post-trigger transcription wait.
