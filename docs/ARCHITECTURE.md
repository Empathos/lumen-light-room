# Architecture — Lumen Light Room

## System Overview

```mermaid
flowchart TD
    subgraph Capture["1. Hybrid Audio Capture"]
        MIC["Shared Room Mic (Phase 1: MediaRecorder)"]
        LK["3 Separate Devices (Phase 2: LiveKit WebRTC Tracks)"]
    end

    subgraph Diarize["2. Speaker Attribution"]
        BUF["Buffered Google Diarizer (/api/diarize: gemini-3.5-transcribe / gemini-2.5-flash)"]
        STR["Streaming Diarizer (Phase 2: Speechmatics Realtime)"]
        TRK["Deterministic Track ID (Multi-Device)"]
    end

    subgraph Control["3. Trigger & Orchestration"]
        GL["Gemini Live API (NON_BLOCKING + SILENT/WHEN_IDLE)"]
        UI["ControlDock (Listen Silently / Draw Flowcharts)"]
    end

    subgraph Engine["4. Parallel Flowchart Engine"]
        P1["Speaker 1 Generator"]
        P2["Speaker 2 Generator"]
        P3["Speaker 3 Generator"]
        LAY["3-Lane Auto-Layout (layout.ts)"]
    end

    subgraph Canvas["5. Spatial Whiteboard (RoomCanvas)"]
        L1["Lane 1: Blue Editable Nodes + Arrows"]
        L2["Lane 2: Emerald Editable Nodes + Arrows"]
        L3["Lane 3: Amber Editable Nodes + Arrows"]
    end

    MIC --> BUF
    MIC -. "Phase 2" .-> STR
    LK --> TRK

    BUF --> GL
    STR --> GL
    TRK --> GL
    UI --> GL

    GL --> P1 & P2 & P3
    P1 & P2 & P3 --> LAY
    LAY --> L1 & L2 & L3
```

## Key Architectural Seams

1. **Audio Source Independence (`src/audio/`):**
   - `SilentRecorder` (Phase 1) captures a single room audio stream silently and optionally records short 3-second voice check-in clips per speaker.
   - `LiveKitRoomAdapter` (Phase 2) implements the same `RoomAudioSource` interface, emitting pre-attributed per-participant tracks when speakers use separate devices.
2. **Diarizer Pluggability (`src/diarization/`):**
   - Both buffered on-trigger diarization (`GoogleBufferedDiarizer`) and live streaming diarization (`StreamingDiarizer`) normalize into the same `DiarizedTurn[]` structure keyed by `SpeakerId`.
3. **Parallel Generation + Deterministic Geometry (`src/flowchart/`):**
   - Separating *semantic graph extraction* (LLM returns structured `{ nodes, edges }`) from *spatial geometry* (`layout.ts` computes collision-free 3-lane coordinates) guarantees crisp, legible flowcharts every time.
   - `stencils.ts` renders crisp SVG flowchart objects (`start`, `process`, `decision`, `note`, `end`) matching `Lumen Light Beyond`'s `Patch` paradigm.
4. **Canvas Direct Manipulation (`src/canvas/RoomCanvas.tsx`):**
   - Pan/zoom DOM compositor hosting draggable SVG node patches and an SVG connector overlay that re-anchors arrows live whenever any node moves.
5. **Key Custody (`server/backend.ts`):**
   - All external provider keys (`GEMINI_API_KEY`, `SPEECHMATICS_API_KEY`, `LIVEKIT_API_SECRET`) live strictly in server middleware / serverless functions.
