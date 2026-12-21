# Third-Party Notices / Üçüncü Taraf Bildirimleri

CrabDL (Source-Available, All Rights Reserved) uses the components below. Each keeps its own license.
CrabDL (Kaynak Görünür, Tüm Hakları Saklıdır) aşağıdaki bileşenleri kullanır; her biri kendi lisansı ile dağıtılır.

## Bundled executables / Gömülü çalıştırılabilir dosyalar

These programs are shipped next to the application and started as separate processes.
Bu programlar uygulamanın yanında gelir ve ayrı süreçler olarak çalıştırılır.

| Component | License | Source |
|---|---|---|
| yt-dlp | The Unlicense (public domain) | https://github.com/yt-dlp/yt-dlp |
| FFmpeg (gyan.dev "release-essentials" Windows build) | GNU GPL v3 or later (the build enables GPL components) | Source code: https://ffmpeg.org/download.html and https://www.gyan.dev/ffmpeg/builds/ |

FFmpeg is **not** modified by this project. The exact FFmpeg build is downloaded from the
official gyan.dev release at build time. The complete corresponding source code of FFmpeg is
available at the addresses above, and the GPL v3 text is at https://www.gnu.org/licenses/gpl-3.0.html.

FFmpeg değiştirilmemiştir. Tam kaynak kodu yukarıdaki adreslerden alınabilir.

## Application dependencies / Uygulama bağımlılıkları

| Component | License |
|---|---|
| Tauri v2 and official plugins | MIT or Apache-2.0 |
| Rust crates (tokio, reqwest, serde, regex, semver, sha2, zip, url, rand, dirs, hex) | MIT or Apache-2.0 |
| React, React DOM, React Router | MIT |
| Zustand | MIT |
| Tailwind CSS, tailwindcss-animate, class-variance-authority, clsx, tailwind-merge | MIT |
| lucide-react | ISC |
| Plus Jakarta Sans, JetBrains Mono (loaded from Google Fonts) | SIL Open Font License 1.1 |

Run `npm ls --all` and `cargo tree --manifest-path src-tauri/Cargo.toml` for the full, exact list.

## Trademarks and content / Markalar ve içerik

YouTube, Spotify and other names belong to their owners. This project is not affiliated with
or endorsed by them. Users are responsible for following the terms of the services they use
and the copyright law that applies to the content they download.
