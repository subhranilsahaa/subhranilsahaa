# Real UI (`src/ui/`)

This directory is reserved for the final production UI (`VITE_UI=main`).

## Contract & Boundary Rules

1. Import **only** from `"@api"`, React, Tailwind CSS, shadcn/ui, and `lucide-react`.
2. **Never** import from `src/engine/**`, `src/app/**`, or relative paths outside `src/ui/`.
3. **Never** instantiate or directly access `Worker`, `FFmpeg`, `Dexie`, `WebCodecs` (`VideoEncoder`/`VideoDecoder`), `AudioContext`, `Blob` object URLs (`URL.createObjectURL`), or the internal preview canvas.
4. Export a single default React component named `EditorUI` with no required props from `src/ui/index.tsx`.
5. Run `npm run check:boundaries` and `npm run build` to verify boundary compliance.

Refer to `docs/UI_CONTRACT.md` for all available commands, hooks, types, preview stage helpers, and `?fixture=` scenarios.
