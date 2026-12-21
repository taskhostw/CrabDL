<p align="center">
  <img src="docs/assets/crabdl-mascot.png" alt="CrabDL" width="128" />
</p>

<h1 align="center">CrabDL</h1>

<p align="center">
  <strong>Fast, zero-dependency desktop downloader and media trimmer for YouTube, YouTube Music, and Spotify</strong>
</p>

<p align="center">
  <a href="https://github.com/taskhostw/CrabDL/releases/latest"><strong>Download Windows Setup (v0.3.6)</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="https://chromewebstore.google.com/detail/crabdl/gjhidljncfmnhgbpihjbdedhckpndaep"><strong>Chrome Web Store</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="README.md"><strong>English</strong></a>
  &nbsp;|&nbsp;
  <a href="README.tr.md">Türkçe</a>
</p>

<p align="center">
  <img src="docs/assets/crabdl-demo.webp" alt="CrabDL Interactive Walkthrough" width="900" />
</p>

Built with **Tauri v2 (Rust)** and **React + TypeScript**, CrabDL ships with bundled, SHA-256 verified `yt-dlp` and `FFmpeg` binaries so it works out of the box on a clean Windows PC with zero manual setup.

---

## Screenshots

| Downloader (Dark) | Downloader (Light) | Visual File Naming |
| :---: | :---: | :---: |
| ![CrabDL Downloader Dark](docs/screenshots/downloader-dark.png) | ![CrabDL Downloader Light](docs/screenshots/downloader-light.png) | ![CrabDL Visual File Naming](docs/screenshots/naming.png) |

| Settings & Speed Slider | Encrypted Bug Report | Searchable FAQ |
| :---: | :---: | :---: |
| ![CrabDL Settings](docs/screenshots/settings.png) | ![CrabDL Bug Report](docs/screenshots/bug-report.png) | ![CrabDL FAQ](docs/screenshots/faq.png) |

---

## Highlights

- **YouTube, YouTube Music & Spotify:** Download single videos, Shorts, playlists, albums, and tracks without any Spotify API key. Two-pass smart audio matching prefers official `- Topic` uploads and accurate durations, embedding metadata and cover art automatically.
- **High-Resolution Video & Audio Formats:** MP4, MKV, and WebM up to 4K/8K, plus MP3, M4A, and lossless WAV (128K to 320K / VBR) with optional subtitles and SponsorBlock segment removal.
- **Parallel Queue & Full Control:** Run 1 to 10 concurrent transfers with real Pause/Resume (`--continue`), Cancel with automatic `.part` cleanup, Retry Failed, HTTP/SOCKS5 proxy, and a step-based speed limit slider (`Unlimited` to `100 MB/s`).
- **Visual Block-Based File Naming:** Combine friendly visual blocks (`Artist`, `Track`, `Track No`, `Quality`, `Date`, etc.) with folder grouping, separators, one-click presets, an always-visible live preview, and an optional advanced template code editor.
- **Built-In Media Trimmer:** Preview downloaded files directly inside CrabDL, set IN/OUT markers, perform instant lossless stream cuts (`copy`), convert formats, or export sharp palette-optimized GIFs.
- **Companion MV3 Browser Extension:** Works on Chrome, Edge, Brave, Opera, Vivaldi, and Firefox. Includes a draggable Shadow DOM floating dock, thumbnail `+` buttons, multi-page Basket batch downloads, right-click actions, one-click 6-digit pairing (no token copying), and local-only YouTube cookie sync for private/age-restricted videos.
- **Windows Startup, System Tray & RAM Saver:** Optional start with Windows, minimize to tray, close to tray, and event-driven idle WebView2 RAM saver with Windows working-set trimming (~150 to 300 MB freed after 20s idle, zero background polling CPU while downloads and the extension bridge stay active).
- **Two-Layer Self-Updating Engine:** `yt-dlp` updates silently on startup in a writable `%LOCALAPPDATA%` directory (no admin prompt required), while app updates verify 64-hex SHA-256 checksums strictly over HTTPS.
- **End-to-End Encrypted Feedback & Bilingual FAQ:** Submit bug reports or suggestions with optional PII-scrubbed diagnostics over ECDH P-256 + AES-256-GCM, track live status and developer replies inside the app, and browse a 24-topic searchable EN/TR FAQ.

---

## Installation (Windows x64)

1. Download **`CrabDL-setup-x64.exe`** (`CrabDL_0.3.6_x64-setup.exe`) from the [Latest Release](https://github.com/taskhostw/CrabDL/releases/latest) page.
   - The setup wizard and license agreement automatically match your Windows system language (English or Turkish).
   - During setup, choose either **Only for me** (no administrator prompt required) or **For anyone using this computer (`Program Files`)**.
   - An enterprise **`CrabDL_0.3.6_x64_en-US.msi`** installer is also provided.
2. *(Browser Extension)* Install in one click from the [Chrome Web Store](https://chromewebstore.google.com/detail/crabdl/gjhidljncfmnhgbpihjbdedhckpndaep) (Chrome, Edge, Brave, Opera, Vivaldi). For Firefox or offline installs, open **Settings -> Browser & Network -> Open extension folder** inside CrabDL (bundled locally and auto-refreshed on updates) or download **`CrabDL-extension.zip`** from the [Latest Release](https://github.com/taskhostw/CrabDL/releases/latest).

> **Windows SmartScreen Note:** All installers are built directly from source on GitHub Actions, and bundled `yt-dlp` and `FFmpeg` binaries are SHA-256 verified during packaging. Because independent builds are not signed with a commercial certificate yet, Windows SmartScreen may show a warning on early versions. Choose **More info -> Run anyway** and optionally verify your download against `SHA256SUMS.txt`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Desktop & Core | Tauri v2, Rust, Tokio, Reqwest (`rustls-tls-webpki-roots`), ECDH P-256 + AES-256-GCM, SHA-256 |
| Frontend | React 18, TypeScript, Tailwind CSS, Zustand |
| Media Engines | Bundled `yt-dlp` & `FFmpeg` (`externalBin`, `CREATE_NO_WINDOW`) |
| Browser Extension | Manifest V3 (Shadow DOM, Service Worker proxy, `127.0.0.1` loopback bridge) |
| Automated Tests | 106 Rust unit tests (`cargo test`) + 81 Frontend & Worker tests (`vitest`) |

---

## Development & Verification

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+)
- [Rust](https://rustup.rs/) (stable)

### Commands

```powershell
# Install dependencies
npm install

# Run desktop app in development mode
npm run tauri dev

# Run full verification gate (TypeScript, Vitest, Vite build, Cargo test, 4-way version check)
powershell -ExecutionPolicy Bypass -File scripts/release-check.ps1

# Build Windows release packages (NSIS + MSI)
npm run tauri build
```

---

## Project Structure

```text
├── src/                        # React + TypeScript desktop UI
│   ├── __tests__/              # Vitest unit, UI render, i18n, and worker tests
│   ├── components/             # download, history, trimmer, settings, faq, bugreport, layout, common
│   ├── hooks/                  # Workflow hooks
│   ├── store/                  # Zustand state stores
│   ├── services/               # Typed Tauri IPC wrappers and event bus
│   ├── lib/                    # Bilingual EN/TR i18n, FAQ dataset, visual naming helpers
│   └── types/                  # Shared TypeScript models
├── src-tauri/                  # Native Rust core
│   ├── binaries/               # Bundled yt-dlp & ffmpeg (fetched in CI, gitignored)
│   └── src/
│       ├── core/               # binaries, ytdlp, spotify, naming, sanitizer, cookies, diagnostics, report_crypto
│       ├── commands/           # download, engine, naming, history, trimmer, settings, updater, bug_report
│       ├── clipboard/          # Background clipboard URL watcher
│       └── bridge/             # Local loopback bridge (127.0.0.1) & 6-digit pairing
├── browser-extension/          # Chrome / Edge / Brave / Opera / Firefox MV3 extension
├── backend/report-worker/      # Encrypted report collector, D1 storage, GitHub Issues & Telegram bot
├── docs/                       # Architecture map, roadmap, changelog, and screenshots
├── scripts/                    # release-check, bump-version, generate-manifest
└── .github/workflows/          # CI quality gate and Release/Patch pipeline
```

---

## Documentation

- [Turkish README (Türkçe)](README.tr.md)
- [Privacy Policy (EN / TR)](PRIVACY.md)
- [System Architecture & Ownership Map](docs/ARCHITECTURE.md)
- [Phases, ADR & Roadmap](docs/PHASES_AND_ROADMAP.md)
- [Changelog](docs/CHANGELOG.md)
- [Browser Extension Setup Guide](browser-extension/README.md)

---

## License

CrabDL is **Source-Available (All Rights Reserved)**. You may read, audit, and build the source code for security verification or personal, non-commercial use; copying, modifying, rebranding, or redistributing the code or binaries without written permission is prohibited. See [LICENSE](LICENSE) (English) and [LICENSE.tr.md](LICENSE.tr.md) (Türkçe).

Bundled standalone tools (`yt-dlp` under The Unlicense and `FFmpeg` under GNU GPL v3) and third-party libraries remain under their respective licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for details.
