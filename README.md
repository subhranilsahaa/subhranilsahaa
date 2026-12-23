<div align="center">

# Subhranil Saha

**Information Technology Student · Aspiring Developer · Builder**

`Kolkata, India` · `Learning by building`

<br />

![Focus](https://img.shields.io/badge/Focus-Software%20%26%20AI-9F8FEF?style=flat-square)
![Status](https://img.shields.io/badge/Status-Always%20learning-9F8FEF?style=flat-square)

</div>

---

### About me

I'm a first-year Information Technology student interested in building useful software with thoughtful design. I enjoy exploring how technology can solve everyday problems, making things simpler, and learning through experimentation.

### What I'm exploring

| Area | Interest |
| :--- | :--- |
| **Development** | Web experiences, software development and automation |
| **Artificial intelligence** | Emotion-aware systems and practical AI applications |
| **Digital privacy** | Document tools, metadata and privacy-conscious workflows |
| **Design** | Minimal interfaces and thoughtful user experiences |

### Current work

- **Frame** — Local-first browser editor for photos, videos and audio, with on-device media processing.
- **Hushfile** — Exploring privacy-focused document utilities.
- **Emotion AI** — Exploring how AI can understand and distinguish human emotions.

### Currently learning

- Programming fundamentals and problem-solving
- Software development and version control
- Building, testing and improving real-world projects

---

<details>
<summary><strong>Frame — Project documentation</strong></summary>

# Frame Local Media Editor

Local-first browser photo, video, and audio editor built with React 19, Vite, Tailwind 4, WebCodecs / Canvas, FFmpeg.wasm, and IndexedDB (Dexie). All media processing and exports stay completely on the user's device.

## Development

```bash
npm install        # also runs copy-ffmpeg-assets into public/ffmpeg/{st,mt}
npm run dev        # starts Vite dev server with COOP/COEP headers
npm run check:ci   # boundaries check, docs contract check, tsc, vitest, and vite build
```

### UI Target & Launch Query Flags

- Production builds default to `src/ui/index.tsx` (`main`). Set `VITE_UI=placeholder` only when running contract coverage against `src/ui-placeholder/index.tsx`.
- `?home=1` — Open the Home / Hero welcome screen immediately on load (even when media is loaded).
- `?home=0` — Skip the Home welcome screen on initial launch and open straight into the editor workspace.
- `?fixture=<scenario>` — Load a deterministic in-memory `@api` fixture scenario without invoking real workers (disables Home auto-open unless `?home=1` is also set).

## Production Hosting & Multi-Threaded FFmpeg Headers

Multi-threaded `@ffmpeg/core-mt` uses `SharedArrayBuffer`, which browsers enable over **HTTPS** only when cross-origin isolation headers are returned:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Without these headers, exports continue to work automatically via single-threaded `@ffmpeg/core` (`st`), at reduced speed. Preconfigured header/SPA files included in this repository:

- Vercel: `vercel.json`
- Netlify: `netlify.toml`
- Static hosts / Cloudflare `_headers`: `public/_headers`

Also note that `public/ffmpeg/{st,mt}/ffmpeg-core.wasm` are ~31 MB each, so verify single-file limits on your host (for example, hosts with a strict 25 MiB per-file asset cap cannot serve uncompressed static WASM files directly from their asset bundle).

## Keyboard Shortcuts

- `Space` — Play / Pause (Video & Audio modes)
- `J` / `K` / `L` — Shuttle reverse, pause, forward
- `Left` / `Right` (`+ Shift`) — Step 1 frame (or 10 frames)
- `Home` / `End` — Jump to project start / end
- `I` / `O` (or `[` / `]`) — Set In / Out points
- `S` — Split clip at playhead
- `M` — Add timeline marker at playhead
- `Mod+D` — Duplicate selection
- `Mod+A` / `Mod+C` / `Mod+V` — Select all / Copy / Paste timeline clips
- `Delete` / `Backspace` — Delete selection
- `+` / `-` / `\` — Zoom timeline in / out / fit project
- `F` — Toggle fullscreen stage preview
- `Mod+Z` / `Mod+Shift+Z` / `Ctrl+Y` — Undo / Redo
- `Mod+S` — Save project locally
- `Mod+I` / `Mod+E` — Import media / Open Export dialog
- `Mod+K` / `?` — Command palette / Keyboard shortcuts reference
- `Escape` — Close dialogs, menus, crop mode, or clear selection

## Architecture Boundaries

- `src/ui/**` communicates strictly through `@api` (`src/api/`), React, Tailwind, and `lucide-react`.
- Verified continuously via `npm run check:boundaries` and `docs/UI_CONTRACT.md`.

</details>

---

<div align="center">

*Build intentionally. Stay curious. Keep learning.*

</div>
