# ADR-0006: Multi-Device Collaborative Board via `RoomStore` + Yjs / LiveKit

- **Status:** Accepted (Phase 1 Seam / Phase 2 Sync)
- **Date:** 2026-12-10

## Context
All three speakers need to be able to open the same room URL independently on **three different devices** (laptops, tablets, or phones) and collaborate simultaneously on **one single shared whiteboard** — seeing each other's cursors, box drags, hand-drawn sketches, and all three AI flowcharts assembling live in real time — while still working cleanly on a single shared screen in Phase 1.

## Decision
1. **Abstract Board State Behind `RoomStore` from Day 1 (`src/store/roomStore.ts`):**
   - All canvas mutations (`upsertLane`, `upsertPatch`, `movePatch`, `removePatch`, `upsertLink`, `setTurns`, `setCursor`, `clear`) go through a single `RoomStore` contract rather than raw React `useState` scattered across components.
2. **Phase 1 Implementation (`LocalRoomStore`):**
   - In-memory + `localStorage` persistence with undo/redo snapshots for immediate single-device development and demos.
3. **Phase 2 Implementation (`YjsRoomStore` over LiveKit Data Channels / WebSocket):**
   - Back `RoomStore` with a **Yjs CRDT `Y.Doc`** keyed by `?room=<room-id>`, synced over **LiveKit Data Channels** (riding on the same LiveKit WebRTC room already used for separate per-speaker audio tracks in `ADR-0004`) or a lightweight Yjs WebSocket relay.
   - Broadcast live presence (`SpeakerCursor` color-coded by `SpeakerId`) so all three devices see each other drawing and dragging in real time with conflict-free CRDT merges.

## Consequences
- Upgrading from single-device Phase 1 to 3-device live multiplayer in Phase 2 requires **zero rewrite** of `RoomCanvas`, `ink.ts`, or the parallel 3-speaker flowchart engine.
- One shared room link delivers both multi-device speaker audio and real-time collaborative whiteboarding.
