# `gph-gui` — Graphene Desktop GUI (Tauri v2)

Cross-platform desktop app for **Graphene (`gph`)**, built with **Tauri v2 (`2.13.x`)**, **React + Vite + TypeScript**, and a lossless **CodeMirror 6** Markdown editor wired directly to [`gph-core`](https://github.com/YasserCherfaoui/gph).

All notes remain plain UTF-8 `.md` files compatible with Obsidian, `gph` (CLI/TUI), and [`gph-gpui`](https://github.com/YasserCherfaoui/gph-gpui).

## Features

- **Shared Rust Core:** Every vault operation, FTS5 search, tag list, and backlink lookup calls `gph-core` via typed Tauri IPC commands.
- **Lossless CodeMirror 6 Editor:** Saves plain `.md` files with zero destructive reformatting.
- **Arabic / RTL & Emoji Ready:** Uses per-line bidirectional text detection (`perLineTextDirection: true`), `dir="auto"` preview rendering, and native emoji font fallbacks.
- **`[[wiki-links]]` & `#tags`:** Highlighted in the editor; `Cmd/Ctrl+Click` (or click in Preview) navigates to or creates linked notes.
- **Edit / Split / Preview Modes:** Toggle between raw editor, side-by-side live preview, and full preview.
- **Auto-Save + `Cmd/Ctrl+S`:** 700ms debounced auto-save keeps `.gph/index.db` and backlinks continuously in sync.
- **Instant Search, Daily Note, File Tree & Backlinks Panel.**

## Polyrepo Map

| Repository | Description |
| --- | --- |
| [`gph-docs`](https://github.com/YasserCherfaoui/gph-docs) | Specifications, ADRs (`001`–`004`), task breakdowns, and **user manuals** |
| [`gph`](https://github.com/YasserCherfaoui/gph) | Shared `gph-core` library crate + `gph` CLI & TUI binary |
| **`gph-gui`** *(this repo)* | Tauri v2 + React/Vite + CodeMirror 6 desktop app |
| [`gph-gpui`](https://github.com/YasserCherfaoui/gph-gpui) | Pure-Rust, zero-WebView GPU-accelerated native desktop app (`gpui`) |

## Prerequisites

- **Rust** (stable, via `rustup`)
- **Node.js** 18+ and `npm`
- Sibling checkout of `gph` at `../gph` (referenced by `src-tauri/Cargo.toml`)
- Platform WebView dependencies required by Tauri v2 (macOS: Xcode Command Line Tools; Linux: `webkit2gtk-4.1`; Windows: WebView2)

## Development & Build

```bash
npm install

# Run desktop app in development mode
npm run tauri dev

# Build frontend only (type-check + Vite bundle)
npm run build

# Type-check Rust backend only
cd src-tauri && cargo check

# Build production desktop bundle
npm run tauri build
```

See the full user manual in [`gph-docs/manuals/gph-gui.md`](https://github.com/YasserCherfaoui/gph-docs/blob/main/manuals/gph-gui.md).

## License

MIT
