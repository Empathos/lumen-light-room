# Lumen Light Room — Product Requirements

**Status:** Scaffolded draft for pre-build review.
**Lineage:** Built on the spatial-canvas patterns of [`Empathos/lumen-light-beyond-v.05-inworld-7626`](https://github.com/Empathos/lumen-light-beyond-v.05-inworld-7626) and [`Empathos/lumen-light`](https://github.com/Empathos/lumen-light).

---

## 1. What It Is

**Lumen Light Room** is a multi-speaker collaborative thinking canvas where **three people** can discuss an idea naturally while the AI **listens silently**, differentiates each speaker, and — **when told to do so** — builds **three independent, editable flowcharts in parallel** on the shared whiteboard.

One sentence:

> **Lumen Light Room listens silently to three speakers (on one shared mic or separate devices), keeps each person's ideas separate, and whiteboards three independent, editable flowcharts in parallel the moment you tell it to draw.**

---

## 2. Core User Journey

1. **Optional 10-second Voice Check-In (Shared Mic):** Each speaker says *"Hi, I'm [Name]"* once so their flowchart lane carries their real name instead of generic `Speaker 1 / 2 / 3` labels. *(Skippable — falls back cleanly to `Speaker 1`, `Speaker 2`, `Speaker 3`.)*
2. **Silent Listen Mode:** The team clicks **Listen Silently** (or says *"Lumen, listen"*). TTS and audio backchannels are muted; the room talks freely without the AI interrupting or drawing prematurely.
3. **Command Trigger:** Someone tells the agent *"Lumen, whiteboard what each of us just said as flowcharts"* (by voice via Gemini Live or via the **Draw Flowcharts** button).
4. **Parallel Live Flowchart Assembly:** Three independent flowchart generators run in parallel — one per speaker — laying out real, editable flowchart objects (`Start/End`, `Process`, `Decision`, `Note` + bound re-anchoring arrows) in **three color-coded lanes** so the room watches all three flowcharts materialize side by side.
5. **Interactive Refinement:** Anyone can drag, resize, delete, or connect objects by hand, or ask Lumen to revise a specific speaker's flowchart (*"Add a compliance check to Sarah's flowchart"* or *"Connect Mitchell's step 3 to Alex's handoff"*).

---

## 3. Core Capabilities

### 3.1 Hybrid Multi-Speaker Audio
- **Shared room microphone (Phase 1):** One browser microphone captures the room silently; acoustic diarization separates the three voices.
- **Separate devices (Phase 2):** Speakers can join the same session from their own laptops/phones (via LiveKit WebRTC tracks), giving 100% deterministic per-track speaker identity without acoustic diarization errors — while still supporting mixed rooms (e.g., 2 people on a conference mic + 1 remote device).

### 3.2 Real Editable Flowchart Objects (Not Flat Images)
- Every box (`start`, `process`, `decision`, `note`, `end`) is a discrete interactive canvas object (`Patch`) stamped from a crisp vector stencil and tagged with `source.speaker`.
- Every arrow is a live connector (`BoardLink`) anchored to node bounds that automatically re-routes when a human drags any box.
- Deterministic auto-layout ensures zero overlapping shapes across all three parallel lanes.

### 3.3 Freehand User Drawing & Automatic Sketch Recognition
- Any participant can sketch freehand directly onto the whiteboard (mouse, touch, or stylus); strokes become real movable/connectable canvas objects (`author: 'user'`).
- Sketches are automatically recognized asynchronously via server-side vision (`/api/image/describe`) so the AI understands what was drawn and can connect flowchart nodes to sketches or convert rough drawings into clean flowchart objects on command.

### 3.4 Multi-Device Collaborative Board (Single Shared Canvas)
- All three participants can open the same room link (`?room=<id>`) independently on three different devices and share **one live-synced whiteboard** — seeing each other's cursors, drags, sketches, and all three AI flowcharts assembling in real time.

### 3.5 Parallel Non-Blocking Execution
- Powered by **Gemini Live API** with `NON_BLOCKING` function calling and `SILENT` / `WHEN_IDLE` response scheduling so firing three parallel flowchart generations never freezes or silences the voice loop.

---

## 4. Phased Scope

### Phase 1 — Google-Native Single-Mic Proof (Build First)
- Infinite pan/zoom spatial canvas with 3 color-coded speaker lanes (`RoomCanvas`).
- Silent browser audio buffering + optional 3-speaker voice check-in.
- On-trigger buffered diarization via **`gemini-3.5-transcribe` (`diarization: true`)** / **`gemini-2.5-flash`** (voice-enrolled speaker attribution).
- Gemini Live (`NON_BLOCKING`) voice/text trigger + 3× parallel flowchart generation (`Promise.all`) with step-by-step live object stamping and bound connectors.
- Freehand user drawing (`ink.ts`) + automatic async vision sketch recognition (`/api/image/describe`).
- Unified `RoomStore` state seam (`LocalRoomStore` with `localStorage` persistence, undo/redo, and export), ready for zero-rewrite Phase 2 multiplayer sync.

### Phase 2 — Multi-Device Shared Board & Hybrid Rooms
- **3-Device Live Collaborative Whiteboard (`YjsRoomStore`):** All three parties open `?room=<id>` on separate devices and share one conflict-free live board with real-time cursors, shared drags/sketches, and synchronized AI flowchart stamping over LiveKit Data Channels.
- **LiveKit** WebRTC room transport supporting 1 shared mic, 3 separate devices, or mixed combinations.
- **Speechmatics Realtime** streaming speaker diarization (bundled diarization, native LiveKit plugin) for live speaker-labeled transcripts while listening silently and zero-wait flowchart triggers.
- Cross-speaker synthesis tools (*"Highlight where Speaker 1 and Speaker 3 disagree"*, *"Merge into one shared flow"*).

### Non-Goals for Phase 1
- Cloud user authentication / multi-tenant database storage.
- Automatic unsolicited drawing while people are still talking (strictly listen-first, draw-on-command).
