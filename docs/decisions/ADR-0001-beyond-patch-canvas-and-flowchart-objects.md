# ADR-0001: Patch-Based Spatial Canvas & Real Flowchart Objects

- **Status:** Accepted (Scaffold)
- **Date:** 2026-12-10

## Context
We want three speakers' ideas rendered as **editable flowchart objects** that visibly assemble live on screen, matching the collaborative feel of `Lumen Light Beyond`. Generating one monolithic SVG per speaker makes individual boxes harder to drag and reconnect, while pure LLM coordinate placement frequently causes overlapping nodes.

## Decision
Adopt `Lumen Light Beyond`'s infinite pan/zoom DOM compositor model (`Patch` + `BoardLink`), but decompose each speaker's flowchart into:
1. **Individual SVG stencil patches** (`start`, `process`, `decision`, `note`, `end`) tagged with `source.speaker`.
2. **Live re-anchoring connectors** (`CanvasFlowLink`) that dynamically follow node drags.
3. **Deterministic 3-lane DAG layout (`src/flowchart/layout.ts`)** so the LLM only generates semantic `{ nodes, edges }` while layout math guarantees zero overlap across all three lanes.

## Consequences
- Every flowchart box and arrow is a first-class interactive object.
- Nodes and arrows can be stamped incrementally as parallel streams arrive so users watch all 3 flowcharts build in real time.
