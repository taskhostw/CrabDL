# Legacy Python Sidecar (Arşiv — v0.1.0)

Bu dizin projenin ilk taslak aşamasındaki (v0.1.0) Python sidecar iskeletini içerir.

**v0.2.0 itibarıyla aktif olarak kullanılmamaktadır.** Sıfır bağımlılık (Zero-Dependency), düşük bellek kullanımı ve tek paket dağıtım hedefleri doğrultusunda tüm YouTube, Spotify, FFmpeg Trimmer, Clipboard Monitor ve Updater işlevleri doğrudan Rust native çekirdeğine (`src-tauri/src/core/` ve `src-tauri/src/commands/`) taşınmıştır.

Ayrıntılar için bkz. [docs/DEVELOPMENT_REPORT.md](../docs/DEVELOPMENT_REPORT.md).
