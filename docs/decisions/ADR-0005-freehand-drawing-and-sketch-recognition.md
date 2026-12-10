# ADR-0005: Freehand Drawing & Delegated Vision Sketch Recognition

- **Status:** Accepted (Scaffold)
- **Date:** 2026-12-10

## Context
A core pillar of the original `Lumen Light` and `Lumen Light Ultra / Beyond` direction (`LL-006`, `LL-007`, `LL-012`, `LU-019`) is that humans are co-authors on the board — not passive viewers. In a 3-speaker room, any participant should be able to sketch freehand directly on the whiteboard (with a mouse, stylus, or finger) and have the AI automatically understand what they drew without bloating the realtime voice channel with raw image bytes.

## Decision
1. **Freehand Ink as First-Class `CanvasInkPatch` Objects (`src/canvas/ink.ts`):**
   - Provide a toggleable Draw/Pencil tool in `RoomCanvas` that captures pointer strokes, applies midpoint-quadratic smoothing into clean SVG paths, and saves each sketch as a movable, selectable, connectable `CanvasInkPatch` (`author: 'user'`, attributed to the speaker/lane where it was drawn).
2. **Asynchronous Delegated Vision Pre-Read (`POST /api/image/describe`):**
   - When a stroke session completes, rasterize the sketch client-side and send it over HTTP to server-side `gemini-2.5-flash` vision (never over the Gemini Live voice channel).
   - Store the concise recognition result on the patch's `tags['ai.description']` metadata.
3. **Joint Audio + Sketch Context:**
   - When `draw_speaker_flowcharts` or `revise_speaker_flowchart` runs, include all recognized user sketches (their `id`, `speakerId`, `bounds`, and `ai.description`) alongside the 3 speaker transcripts so the agent can reference sketches, connect AI flowchart nodes to hand-drawn objects, or convert a rough sketch into clean flowchart stencils on command.

## Consequences
- Human drawings and AI-generated flowchart objects coexist natively on the same spatial canvas.
- Voice latency stays flat because image pixels travel strictly over async HTTP.
