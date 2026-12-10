# ADR-0003: Gemini Live `NON_BLOCKING` Parallel Tool Orchestration

- **Status:** Accepted (Scaffold)
- **Date:** 2026-12-10

## Context
Earlier `Lumen Light` iterations on the OpenAI Realtime protocol experienced voice stalls and out-of-order turn failures (`BUG-007` / `RISK-004`) when executing multiple tools concurrently, requiring custom async-ack and `injectResult` workarounds.

## Decision
Use the **Gemini Live API** (`BidiGenerateContent` via ephemeral tokens, building on `ADR-0013` / `LL-014`) with `behavior: 'NON_BLOCKING'` tool declarations and `SILENT` / `WHEN_IDLE` response scheduling. Keep TTS muted during `listening_silently` mode and only vocalize concise confirmations once triggered.

## Consequences
- Firing 3 parallel speaker flowchart generations never blocks or silences the live voice channel.
- Consolidates voice, diarization, and flowchart authoring under a single `GEMINI_API_KEY` in Phase 1.
