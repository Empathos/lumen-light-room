# ADR-0004: LiveKit + Speechmatics for Hybrid Multi-Device Rooms (Phase 2)

- **Status:** Proposed (Phase 2)
- **Date:** 2026-12-10

## Context
Speakers will sometimes share a single room microphone and sometimes join from separate devices. Additionally, users may want a live speaker-labeled transcript visible during silent listening with zero post-trigger transcription delay.

## Decision
Design clean `RoomAudioSource` and `Diarizer` interfaces in Phase 1 so Phase 2 can drop in:
1. **LiveKit** WebRTC rooms — separate devices arrive as distinct participant audio tracks (100% deterministic speaker identity, no acoustic diarization needed).
2. **Speechmatics Realtime** — handles shared-mic tracks with bundled real-time speaker diarization and native LiveKit agent integration.

## Consequences
- Phase 1 ships quickly with minimal infrastructure, while Phase 2 upgrades audio capture and diarization without rewriting the canvas or flowchart engine.
