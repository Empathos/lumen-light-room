# Contributing to Lumen Light Room

We work **spec-first** and record significant architectural choices as ADRs under `docs/decisions/`.

## Workflow
1. Read `PRD.md`, `docs/SPEC.md`, and `docs/REGISTER.md` before making behavioral changes.
2. Update `docs/SPEC.md` when contracts or tool schemas change, and log progress in `docs/REGISTER.md`.
3. Never commit `.env.local` or expose API keys to browser code (`VITE_*` must never hold secret keys).
4. Run verification before committing:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
