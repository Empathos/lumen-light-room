# Lumen Light Room

A **multi-speaker collaborative thinking canvas** in the **Lumen Light** family.

**Lumen Light Room** listens silently to up to **three speakers** — whether they are sharing a single room microphone or joining from separate devices — differentiates who said what, and on command builds **three independent, individually editable flowcharts in parallel** on an infinite spatial whiteboard so everyone can watch their ideas take shape side by side.

> **Status:** Scaffolded and spec-ready for Phase 1 build (awaiting build review). See [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md) and [`docs/REGISTER.md`](./docs/REGISTER.md).

---

## Core Workflow

```text
1. Listen Silently     [Shared Room Mic] or [3 Separate Devices]
         │             (TTS & backchannels muted; audio buffered / tracked)
         ▼
2. Trigger on Command  "Lumen, whiteboard what each of us said as flowcharts"
         │             (Gemini Live NON_BLOCKING + SILENT/WHEN_IDLE)
         ▼
3. Differentiate       Phase 1: Buffered diarization (gemini-3.5-transcribe /
         │                      voice-enrolled gemini-2.5-flash)
         │             Phase 2: LiveKit tracks (multi-device) + Speechmatics (shared mic)
         ▼
4. Parallel Render     3× concurrent flowchart generators (Promise.all)
         │             → Auto-layout (3 color-coded speaker lanes)
         │             → Editable stencil nodes + re-anchoring connector arrows
         ▼
5. Live Steering       Drag nodes, revise any speaker's flowchart by voice or text
```

---

## Documentation

| Document | Purpose |
| :--- | :--- |
| [`PRD.md`](./PRD.md) | Product vision, target workflow, 3-speaker UX, and Phase 1 / Phase 2 scope |
| [`docs/SPEC.md`](./docs/SPEC.md) | Binding TypeScript interfaces, tool schemas, wire contracts, and layout rules |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | End-to-end audio, diarization, Gemini Live, and spatial canvas architecture |
| [`docs/REGISTER.md`](./docs/REGISTER.md) | QTrellis product register (`LR-`, `RISK-`, `IDEA-` rows) |
| [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md) | Ordered Phase 1 & Phase 2 vertical slices with verification gates |
| [`docs/decisions/`](./docs/decisions/) | Architecture Decision Records (ADRs) |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Spec-first workflow, testing, and security boundaries |

---

## Quick Start (Scaffold)

```bash
cp .env.local.example .env.local
# Add GEMINI_API_KEY (Phase 1); optionally LIVEKIT_* and SPEECHMATICS_API_KEY (Phase 2)

npm install
npm run typecheck
npm test
npm run dev
```

Default local dev server: `http://localhost:5290/`

---

## Repository Layout

```text
lumen-light-room/
├── PRD.md
├── CONTRIBUTING.md
├── LICENSE
├── docs/
│   ├── ARCHITECTURE.md
│   ├── IMPLEMENTATION_PLAN.md
│   ├── REGISTER.md
│   ├── SPEC.md
│   └── decisions/
│       ├── ADR-0001-beyond-patch-canvas-and-flowchart-objects.md
│       ├── ADR-0002-silent-listen-and-buffered-diarization-phase1.md
│       ├── ADR-0003-gemini-live-non-blocking-parallel-tools.md
│       └── ADR-0004-livekit-speechmatics-hybrid-rooms-phase2.md
├── server/
│   ├── backend.ts              # Framework-agnostic API handlers (keys stay server-side)
│   └── devPlugin.ts            # Vite dev middleware exposing /api/*
├── src/
│   ├── App.tsx                 # Main spatial canvas + control dock wiring
│   ├── audio/
│   │   ├── silentRecorder.ts   # Phase 1 shared-mic silent buffer & voice check-in
│   │   └── livekitAdapter.ts   # Phase 2 hybrid multi-device WebRTC room adapter
│   ├── canvas/
│   │   └── RoomCanvas.tsx      # Infinite pan/zoom spatial canvas (3 speaker lanes)
│   ├── diarization/
│   │   ├── types.ts            # Unified Diarizer contract (buffered & streaming)
│   │   └── googleDiarizer.ts   # Phase 1 /api/diarize client
│   ├── flowchart/
│   │   ├── layout.ts           # Deterministic 3-lane non-overlapping flowchart layout
│   │   ├── parallelRunner.ts   # 3× concurrent flowchart orchestrator with step streaming
│   │   └── stencils.ts         # Parameterized SVG flowchart object stencils
│   ├── realtime/
│   │   └── geminiLiveClient.ts # Gemini Live NON_BLOCKING + SILENT/WHEN_IDLE client
│   ├── types/
│   │   └── room.ts             # Core domain types (Speaker, Transcript, Flowchart, Patch)
│   └── ui/
│       └── ControlDock.tsx     # Floating liquid-glass room controls & transcript drawer
└── tests/
    ├── layout.test.ts          # 3-lane layout & collision-free placement tests
    └── parallelRunner.test.ts  # Parallel 3-speaker incremental emission tests
```

---

## License

MIT — see [`LICENSE`](./LICENSE).
