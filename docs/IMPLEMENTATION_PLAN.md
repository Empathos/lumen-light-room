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

## Phase 1 — Google-Native Shared-Mic Build (Implemented)

- [x] **Slice 1.1 (`LR-007`):** Silent room recorder with live RMS mic level meter + 3-second per-speaker voice check-in (`src/audio/silentRecorder.ts`, `src/ui/ControlDock.tsx`).
- [x] **Slice 1.2 (`LR-008`):** `/api/diarize` implemented in `server/backend.ts` with optional enrolled voice clips and strict JSON schema normalization.
- [x] **Slice 1.3 (`LR-009`):** `/api/flowchart/generate` implemented in `server/backend.ts` + parallel 3-speaker fan-out (`Promise.all`) with recognized user sketch context.
- [x] **Slice 1.4 (`LR-010`):** `/api/live-token` ephemeral token minting + `GeminiLiveRoomClient` (`Behavior.NON_BLOCKING` + `SILENT`/`WHEN_IDLE` scheduling).
- [x] **Slice 1.5 (`LR-015`, `LR-016`):** Freehand pencil drawing in `RoomCanvas` + client SVG-to-PNG rasterization + async `/api/image/describe` vision pre-read.
- [x] **Slice 1.6 (`LR-012`, `LR-017`):** `LocalRoomStore` with `localStorage` persistence, coalesced `Ctrl+Z`/`Ctrl+Shift+Z` undo/redo, and Markdown/Mermaid session export.

---

## Phase 2 — 3-Device Shared Board & Hybrid Rooms

### Slice 2.1: LiveKit Room Transport + 3-Device Shared Board (`LR-013`, `LR-018`)
- Implement `/api/room/token`, `LiveKitRoomAdapter`, and `YjsRoomStore` (Yjs CRDT synced over LiveKit Data Channels) keyed by `?room=<id>`.
- Separate device tracks provide 100% deterministic speaker identity while all three devices view and edit one live collaborative whiteboard with color-coded speaker cursors.

### Slice 2.2: Speechmatics Realtime Streaming Diarization (`LR-014`)
- Connect Speechmatics Realtime to shared-mic tracks so a live speaker-labeled transcript scrolls during silent listening and flowchart triggers execute with zero post-trigger transcription wait.
