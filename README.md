<p align="center">
  <img src="docs/assets/crabdl-mascot.png" alt="CrabDL" width="128" />
</p>

<h1 align="center">CrabDL (v0.3.2)</h1>

<p align="center">
  <a href="https://github.com/taskhostw/CrabDL/releases/latest"><strong>Windows Setup İndir (v0.3.2)</strong></a>
</p>

YouTube ve Spotify tekil medya, albüm ve oynatma listelerini yüksek hızda indirebilen; gömülü `yt-dlp` ve `FFmpeg` motorlarıyla sıfır bağımlılıklı, MV3 tarayıcı eklentili, CI/CD destekli modern Tauri v2 (Rust) masaüstü uygulaması.

## Ekran Görüntüleri

![CrabDL İndirici - Karanlık Tema](docs/screenshots/downloader-dark.png)

| Açılış Yükleme Ekranı | Aydınlık Tema | Ayarlar | Hata Bildirimi |
| :---: | :---: | :---: | :---: |
| ![CrabDL Açılış Ekranı](docs/screenshots/splash.png) | ![CrabDL Aydınlık Tema](docs/screenshots/downloader-light.png) | ![CrabDL Ayarlar](docs/screenshots/settings.png) | ![CrabDL Hata Bildirimi](docs/screenshots/bug-report.png) |

## Özellikler

- **YouTube ve Spotify:** Tekil video, Shorts, YouTube Music, oynatma listesi ve Spotify parça, albüm, herkese açık oynatma listesi desteği (API anahtarı gerektirmez).
- **Biçim ve Kalite:** MP4, MKV, WebM (360p ile 8K arası) ve MP3, M4A, WAV (128K ile 320K / VBR), gömülü altyazı, üst veri ve kapak görseli.
- **Paralel Kuyruk Yönetimi:** 1 ile 10 arası eşzamanlı görev, gerçek Duraklat/Devam Ettir (`--continue`), İptal + `.part` temizliği, Hatalıları Dene, hız sınırı, proxy desteği ve canlı toplam hız özeti.
- **Kalıcı İndirme Geçmişi:** Oturumlar arası `history.json`, arama ve filtreleme, diskte dosya varlık denetimi, tek tıkla tekrar indir veya kırpıcıda aç.
- **SponsorBlock:** Sponsor, reklam ve tanıtım bölümlerini otomatik atlama.
- **Canlı Önizlemeli Medya Kırpıcı:** Yerleşik oynatıcı ile anlık Başlangıç/Bitiş seçimi, kayıpsız kopyalama, biçim dönüşümü ve GIF dışa aktarma.
- **Esnek Dosya Adlandırma:** `{index} - {artist} - {track}` veya `{playlist}/{index} - {title}` gibi şablonlar, 16 alan, biçimler, 10 hazır şablon, canlı önizleme, çakışma ve yol uzunluğu koruması.
- **429 Dayanıklı Altyazı:** Altyazı sunucusu sınır koyunca indirme düşmez, kademeli olarak yalnızca elle yüklenmiş altyazıya ve gerekirse altyazısız indirmeye geçer.
- **MV3 Tarayıcı Eklentisi ve Loopback Köprü v2:** Chrome, Edge, Brave, Opera, Vivaldi ve Firefox için Shadow DOM izoleli minimal yüzen dock, küçük resim üzerinde sepete ekleme, çoklu sayfa indirme sepeti, canlı kuyruk kontrolü, sağ tık menüsü ve 1-tık eşleştirme.
- **Hata Bildirimi ve Anonim Sistem Tanılaması:** Kişisel verileri (kullanıcı adı, dosya yolu, proxy şifresi, köprü anahtarı) otomatik maskeleyen şeffaf hata/öneri bildirim ekranı.
- **Çift Katmanlı Güncelleme ve CI/CD:** Açılışta sessiz `yt-dlp -U`, uygulama içi SHA-256 doğrulamalı yama indirici, GitHub Actions CI/CD hattı.
- **Tema ve Duru Türkçe:** Kobalt/Grafit karanlık ve aydınlık masaüstü teması, tam TR/EN dil desteği.

## Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Masaüstü ve Çekirdek | Tauri v2 (Rust, Tokio, Reqwest Rustls WebPKI, ECDH P-256 / AES-256-GCM, SHA-256) |
| Arayüz | React 18, TypeScript, Tailwind CSS, Zustand |
| Medya Motorları | Gömülü `yt-dlp` ve `FFmpeg` (`externalBin`, `CREATE_NO_WINDOW`) |
| Tarayıcı Eklentisi | Manifest V3 (Shadow DOM, Service Worker vekili, Loopback `127.0.0.1`) |
| Testler | Cargo Test (99 Rust testi) ve Vitest (76 Frontend testi) |

## Geliştirme ve Doğrulama

### Gereksinimler
- [Node.js](https://nodejs.org/) (v18+)
- [Rust](https://rustup.rs/) (stable)

### Komutlar

```powershell
# Bağımlılıkları yükle
npm install

# Geliştirme modunda çalıştır
npm run tauri dev

# Tüm otomatik testler, tip kontrolü ve 4'lü sürüm tutarlılığı doğrulaması
powershell -ExecutionPolicy Bypass -File scripts/release-check.ps1

# Üretim paketi oluştur
npm run tauri build
```

## Proje Yapısı

```text
├── src/                        # React + TypeScript arayüzü
│   ├── __tests__/              # Vitest otomatik testleri
│   ├── components/             # download, history, trimmer, settings, bugreport, layout, common
│   ├── hooks/                  # React kancaları
│   ├── store/                  # Zustand durum yönetimi
│   ├── services/               # Tauri IPC sarıcıları ve event bus
│   ├── lib/                    # Duru TR/EN i18n ve yardımcılar
│   └── types/                  # Merkezi TypeScript modelleri
├── src-tauri/                  # Rust native çekirdek
│   ├── binaries/               # Gömülü yt-dlp ve ffmpeg (externalBin, gitignored)
│   └── src/
│       ├── core/               # binaries, ytdlp, spotify, sanitizer, diagnostics, report_crypto
│       ├── commands/           # download, engine, history, trimmer, settings, updater, bug_report
│       ├── clipboard/          # Arka plan pano izleyicisi
│       └── bridge/             # Loopback Köprü v3 (127.0.0.1)
├── browser-extension/          # Chrome / Edge / Brave / Firefox MV3 eklentisi
├── backend/report-worker/      # Şifreli hata raporu toplayıcı ve yönetim botu
├── docs/                       # Mimari, faz planı, sürüm günlüğü ve ekran görüntüleri
├── updates/                    # Yama manifest şablonu (version.example.json)
├── scripts/                    # release-check, bump-version, generate-manifest
└── .github/workflows/          # CI kalite kapısı ve Release/Patch hattı
```

## Belgeler ve Kayıtlar

- [Sistem Mimarisi ve Dosya Sahiplik Haritası](docs/ARCHITECTURE.md)
- [Faz İlerleme Mimarisi, ADR ve Yol Haritası](docs/PHASES_AND_ROADMAP.md)
- [Değişiklik Günlüğü (Changelog)](docs/CHANGELOG.md)
- [Geliştirme ve QA Raporu](docs/DEVELOPMENT_REPORT.md)
- [Tarayıcı Eklentisi Kurulum Rehberi](browser-extension/README.md)

## Lisans

Uygulama kodu [MIT](LICENSE) lisanslıdır. Gömülü `yt-dlp` (Unlicense) ve `FFmpeg` (GPL v3) kendi lisanslarını korur; ayrıntılar için [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasına bakın.
