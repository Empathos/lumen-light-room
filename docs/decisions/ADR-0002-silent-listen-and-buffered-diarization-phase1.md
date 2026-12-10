# ADR-0002: Silent-Listen First + Buffered Google Diarization (Phase 1)

- **Status:** Accepted (Scaffold)
- **Date:** 2026-12-10

## Context
Users want the agent to **listen silently first** while three speakers discuss their ideas, and only draw **when told to do so**. Neither Gemini Live nor OpenAI Realtime natively supports streaming speaker diarization over a single WebSocket mic stream, whereas Google's non-streaming transcription endpoints (`gemini-3.5-transcribe` with `diarization: true`, and `gemini-2.5-flash` multimodal audio) do support high-accuracy multi-speaker diarization.

## Decision
For Phase 1 (shared room mic), buffer audio silently on the client during `listening_silently` mode (with optional 3-second voice check-ins per speaker for real-name attribution). On trigger, submit the buffer to `/api/diarize` for full-context Google diarization before fanning out the 3 parallel flowchart calls.

## Consequences
- Zero additional third-party STT vendors required in Phase 1.
- Higher diarization accuracy than real-time streaming because the model sees the full utterance window at once.
- Adds ~2–5 s of diarization latency on trigger (eliminated in Phase 2 via streaming diarization).
