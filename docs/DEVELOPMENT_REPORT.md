# CrabDL: Mimari, İyileştirme, Yama ve Test Geliştirme Raporu (v0.3.0)

Bu belge; **CrabDL** projesinin v0.1.0 başlangıç iskeletinden **v0.3.0** CI/CD hatlı, SHA-256 doğrulamalı güncelleyicili, kalıcı geçmişli, canlı kırpıcı önizlemeli ve yerel tarayıcı köprülü üretim mimarisine taşınmasını detaylandırır.

---

## 1. Mimari Dönüşüm Özeti (v0.1.0 → v0.2.0)

### Temel Mimari Karar: Python Sidecar Yerine Saf Rust Native Çekirdek
v0.1.0 aşamasında `sidecar/` altında Python iskeleti (`NotImplementedError`) bulunurken, çalışan kod Rust üzerinden sistem `PATH`'indeki `yt-dlp`'yi çağırıyordu. Bu durum iki parçalı, bakımı zor ve Python çalışma zamanı gerektiren kırılgan bir yapı oluşturuyordu.

v0.2.0 ile **tek ve sıfır bağımlılıklı (Zero-Dependency)** mimariye geçildi:
- **Rust Core (`src-tauri/src/core/`):** Binary çözümleme (`binaries.rs`), güvenli dosya adı sanitizasyonu (`sanitizer.rs`), API anahtarsız Spotify çözümleyici (`spotify.rs`) ve `yt-dlp` argüman/çıktı ayrıştırıcısı (`ytdlp.rs`) saf, yan etkisiz ve birim test edilebilir modüllere ayrıldı.
- **Tauri `externalBin` Entegrasyonu:** `src-tauri/binaries/` içindeki `yt-dlp` ve `ffmpeg` ikilileri `tauri.conf.json` üzerinden doğrudan paketlenecek şekilde yapılandırıldı; Windows'ta siyah konsol açılmasını önleyen `CREATE_NO_WINDOW` bayrağı tüm alt süreçlere uygulandı.
- **Tam IPC Sözleşmesi:** 15 Tauri `command` ve 8 `event` tipi Rust ve TypeScript arasında birebir senkronize edildi.

### Sistem Mimarisi Diyagramı

```mermaid
flowchart TB
    subgraph Frontend["React 18 + TypeScript + Tailwind + Zustand"]
        UI["UI Bileşenleri (UrlInput, PlaylistView, QueuePanel, TrimmerView, SettingsPanel)"]
        Toast["ClipboardToast & UpdateBanner"]
        Stores["Zustand Stores (appStore, downloadStore, settingsStore)"]
        IPC_FE["IPC Katmanı (tauriApi.ts + eventBus.ts)"]
        UI --> Stores
        Toast --> Stores
        Stores --> IPC_FE
    end

    subgraph Backend["Tauri v2 / Rust Native Core"]
        Cmds["Commands (download, trimmer, settings, updater)"]
        Core["Core Modüller (binaries, ytdlp, spotify, sanitizer)"]
        Bg["Arka Plan İşçileri (Clipboard Monitor + Startup yt-dlp Updater)"]
        State["AppState (Schema-v2 Settings + Active Process Channels)"]
        Bridge["Faz 2 Köprü Sözleşmesi (bridge/mod.rs)"]
        Cmds --> Core
        Cmds --> State
        Bg --> State
    end

    subgraph Engines["Gömülü Motorlar (Zero-Dependency)"]
        YTDLP["yt-dlp (externalBin)"]
        FFMPEG["ffmpeg (externalBin)"]
        HTTP["HTTPS Client (reqwest + Schannel/Native TLS)"]
    end

    IPC_FE <-->|Tauri Invoke & Events| Cmds
    Bg -->|Events| IPC_FE
    Core --> YTDLP
    Core --> FFMPEG
    Core --> HTTP
```

---

## 2. Düzeltilen Kusurlar ve Eklenen Yetenekler

| Alan | v0.1.0 Sorunu / Eksik | v0.2.0 Çözümü |
|---|---|---|
| **Pause → Resume** | `resume()` içinde `updateProgress` durumu hep `"downloading"` yaptığı için `processQueue` görevi hiç başlatmıyordu. | `requeueTask()` eklendi; `yt-dlp --continue` ile kaldığı `.part` dosyasından gerçekten devam ediyor. |
| **Pause/Cancel Yarış Durumu** | Süreç sonlanırken gecikmeli gelen `download-progress` veya `download-error` eventi `paused`/`cancelled` görevi bozuyordu. | `updateProgress` yalnızca `"downloading"` görevleri kabul eder; `markError` duraklatılmış/iptal edilmiş görevleri yok sayar. |
| **İptal `.part` Temizliği** | `dest_paths` göreli dosya adı tutuyordu, `remove_file` yanlış dizinde arıyordu. | `working_dir.join(dest)` ile mutlak yol kaydediliyor; `.part`, `.part-Frag*`, `.ytdl`, `.temp` kalıntıları eksiksiz temizleniyor. |
| **Gömülü Binary & CMD Penceresi** | `Command::new("yt-dlp")` sistem `PATH`'ine bağımlıydı ve Windows'ta konsol penceresi açıyordu. | `resolve_binary()` (`Bundled > DevBinaries > SystemPath`), `--ffmpeg-location` ve `CREATE_NO_WINDOW` eklendi. |
| **Spotify Desteği** | `yt-dlp` Spotify URL'sinde başarısız oluyordu; Python servisi boştu. | Saf Rust `core/spotify.rs`: `/track/`, `/album/`, `/playlist/` ve `/intl-tr/` linklerini API anahtarsız çözüp YouTube eşleştirmesi yapıyor. |
| **SponsorBlock & Metadata** | UI toggle vardı ama backend'e iletilmiyordu. | `sponsorblock_enabled`, `sponsorblock_categories`, `embed_metadata`, `embed_thumbnail` uçtan uca bağlandı (WAV/WebM korumalı). |
| **Medya Kırpıcı (Trimmer)** | Statik ekran, tip uyuşmazlığı, `@ts-nocheck` ve `Err("Henüz implemente edilmedi")`. | `probe_media`, `trim_media`, `cancel_trim` + canlı FFmpeg `-progress pipe:1` + GIF dışa aktarma + `TimeRangeSlider` + Kuyruktan tek tıkla aktarım. |
| **Pano Takibi (Clipboard)** | Arka plan döngüsü boş, `ClipboardToast` `null` dönüyordu. | `clipboard/monitor.rs` Tokio task + tekilleştirme + `ClipboardToast` ("Analiz Et" / "Yoksay" + 12sn otomatik kapanma). |
| **Tema (Dark/Light/System)** | `index.html`'de sabit `class="dark"` vardı; tema seçimi çalışmıyordu. | `MainLayout` içinde `matchMedia` dinleyicili canlı `dark` sınıf yönetimi eklendi. |
| **Tamamlanan Dosya Yolu** | `download-complete` event'inde `filePath: ""` dönüyordu; `open_in_explorer` bağlı değildi. | `--print after_move:FINAL_PATH:%(filepath)s` ile gerçek çıktı yolu yakalanıp "Klasörde Göster" ve "Kırpıcıda Aç" butonlarına bağlandı. |
| **Güvenlik & Sağlamlık** | `Mutex::lock().unwrap()`, blocking dialog async içinde, path traversal kontrolü yoktu. | Tüm lock'lar güvenli hata yönetimine alındı; dialoglar `spawn_blocking`'e taşındı; `sanitize_output_template` ile backend path traversal koruması eklendi. |
| **i18n & UI Kusurları** | Sabit Türkçe başlıklar, kırık `text-gradient`, yazım hatası, aktif buton rengi eksik, `maxResolution` bağlı değil. | %100 TR/EN eşitliği (Vitest ile kilitli), `text-gradient-primary`, aktif sekme vurgusu, playlist içi arama filtresi ve `maxResolution` bağlantısı tamamlandı. |

---

## 3. Tekli ve Toplu İndirme Durum Makinesi

```mermaid
stateDiagram-v2
    [*] --> queued: enqueueDownload / enqueueBatch
    queued --> downloading: processQueue (aktif < limit)
    queued --> paused: pause
    queued --> cancelled: cancel
    downloading --> downloading: download-progress
    downloading --> paused: pause (kill, .part korunur)
    downloading --> cancelled: cancel (taskkill + .part temizliği)
    downloading --> completed: download-complete (FINAL_PATH)
    downloading --> error: download-error
    paused --> queued: resume (requeueTask, progress korunur)
    paused --> cancelled: cancel
    error --> queued: retry / retryAllFailed (progress = 0)
    cancelled --> queued: retry (progress = 0)
    completed --> [*]: removeTask / clearCompleted
```

### Toplu İndirme (Batch) Özellikleri
- **Eşzamanlılık Kontrolü:** 1–10 arası ayarlanabilir işçi limiti (`concurrent_downloads`); bir görev bittiğinde, duraklatıldığında, iptal edildiğinde veya hata verdiğinde sıradaki görev otomatik başlar.
- **Akıllı Tekrar (Duplicate) Koruması:** 50 parçalık bir playlist tekrar indirilirken 50 adet onay kutusu çıkarmaz; tek bir toplu onay ile tekrarları atlayıp yalnızca eksikleri indirir.
- **Playlist Alt Klasörü & Çakışma Önleme:** Playlist başlığı Windows güvenli klasör adına dönüştürülür; aynı video farklı format/kalitede indirilirse dosya adına otomatik `_1080` veya `_audio_320K` eki eklenir.
- **Liste İçi Arama & Cherry-Pick:** 5'ten fazla öğe içeren listelerde anlık başlık/kanal filtresi açılır; gizli/silinmiş YouTube girdileri otomatik elenir.

---

## 4. Güncelleme ve Kusursuz Yama (Patch) Dağıtım Mimarisi

Uygulama ileride yeni özellik veya acil yama alırken kullanıcı verisini bozmadan güncellenebilmesi için **4 sütunlu** yapı kurulmuştur:

### 4.1. Çift Katmanlı Güncelleme
1. **Canlı Motor Yaması (`yt-dlp -U`):**
   - YouTube arayüz/API değişikliği yaptığında uygulama güncellemesi beklemeden arka planda (`auto_update_ytdlp: true`) veya Ayarlar → `yt-dlp Motorunu Güncelle` üzerinden motor yamalanır.
2. **Uygulama Yaması (`version.json` / Tauri `latest.json` Uyumlu):**
   - [updater.rs](../src-tauri/src/commands/updater.rs) yapılandırılabilir `update_manifest_url` üzerinden manifest okur, `semver::Version` ile karşılaştırır ve platforma (`windows-x86_64`, `darwin-aarch64`, `linux-x86_64`) uygun indirme linkini [UpdateBanner.tsx](../src/components/common/UpdateBanner.tsx) ile sunar.
   - Örnek manifest şablonu: [updates/version.example.json](../updates/version.example.json).
   - Kritik yamalar `"mandatory": true` ile kapatılamaz bildirim olarak zorlanabilir.

### 4.2. Geriye Dönük Uyumlu Ayar Migrasyonu (`settings.json`)
- [state.rs](../src-tauri/src/state.rs) içindeki `Settings` yapısı şema sürümü ve her alan için `#[serde(default = "...")]` içerir.
- Eski v0.1.0 kullanıcılarının `"1080p"` / `"320kbps"` değerleri `Settings::migrate()` ile otomatik `"1080"` / `"320K"` standardına taşınır; ayar yazımı geçici dosya (`settings.json.tmp` → `rename`) ile atomiktir, elektrik kesintisinde ayar dosyası bozulmaz.

### 4.3. Sistem Teşhisi (`get_diagnostics`)
- Ayarlar ekranındaki **Sistem Teşhisi** kartı; uygulama sürümünü, ayar şema sürümünü, `yt-dlp` ve `ffmpeg` ikililerinin nereden çözüldüğünü (`bundled`, `dev_binaries`, `system_path`) ve sürümlerini canlı raporlar. Bir yama sonrası sahadan gelen hata bildirimleri saniyeler içinde teşhis edilir.

### 4.4. Yama Öncesi Otomatik Doğrulama Kapısı
- [scripts/release-check.ps1](../scripts/release-check.ps1) her sürüm/yama öncesi:
  1. `tsc --noEmit` (sıfır tip hatası)
  2. `vitest run` (tüm frontend testleri)
  3. `vite build` (production bundle)
  4. `cargo test` (tüm Rust testleri)
  5. `package.json`, `tauri.conf.json` ve `Cargo.toml` sürüm eşitliği + gömülü binary kontrolü
  adımlarını otomatik doğrular.

---

## 5. Kapsamlı Test ve Kalite Güvence Matrisi

### 5.1. Otomatik Test Envanteri (38 Test)

| Katman | Test Dosyası / Modül | Kapsam |
|---|---|---|
| **Rust (24 test)** | `core::sanitizer` (5) | Yasaklı karakterler, UTF-8 Türkçe kesme, Windows `CON`/`NUL`/`COM1` koruması, boş girdi, path traversal (`../../`) engelleme |
| **Rust** | `core::ytdlp` (5) | SponsorBlock + FFmpeg argüman üretimi, WAV'da thumbnail atlama, progress `NA`/`Unknown` güvenliği, `FINAL_PATH` & Merger ayrıştırma, `[Private/Deleted video]` filtreleme |
| **Rust** | `core::spotify` (3) | Track/Album/Playlist/`intl-tr` URL ayrıştırma, `__NEXT_DATA__` playlist & tekil parça JSON parse, `ytsearch1:` üretimi |
| **Rust** | `core::binaries` (2) | Gömülü binary önceliklendirme ve sistem `PATH` fallback |
| **Rust** | `commands::trimmer` (3) | FFmpeg `Duration:` & akış ayrıştırma, `out_time_us` yüzde hesabı, GIF (`palettegen`) ve kayıpsız `copy` argüman üretimi |
| **Rust** | `commands::updater` (2) | SemVer yükseltme tespiti, platform URL seçimi, aynı/eski sürümde false dönüşü |
| **Rust** | `clipboard::monitor` (2) | YouTube (watch/playlist/shorts/music/youtu.be) + Spotify algılama; çok satırlı/alakasız metin reddi |
| **Rust** | `state` (2) | Eski v1 `settings.json` migrasyonu ve `concurrent_downloads` sınır (1–10) sıkıştırması |
| **Vitest (14 test)** | `downloadStore.test.ts` (7) | Eşzamanlılık limiti, SponsorBlock/metadata aktarımı, **pause→resume regresyonu**, **gecikmeli progress/error yarış durumu regresyonu**, `retryAllFailed`, `clearCompleted`, `removeTask` |
| **Vitest** | `i18n.test.ts` (3) | `tr`/`en` anahtar eşitliği, boş değer kontrolü, `{n}`/`{version}` değişken eşleşmesi |
| **Vitest** | `utils.test.ts` (4) | URL sınıflandırma, sanitizasyon, zaman damgası parse/format, dosya & tahmini boyut hesapları |

### 5.2. Canlı / Uçtan Uca Kabul Test Matrisi (Manuel QA)
1. **Tekil Video (4K/1080p MP4 + MP3):** İndirme, hız/ETA akışı, tamamlanınca "Klasörde Göster" ve "Kırpıcıda Aç".
2. **Büyük Playlist (20+ video):** Arama filtresi, cherry-pick, alt klasör oluşturma, 3 eşzamanlı limit, duraklat/devam ettir, toplu iptal sonrası sıfır `.part` artığı.
3. **Spotify Playlist & Parça:** Herkese açık Spotify linki → otomatik Ses sekmesi → MP3 320K indirme + gömülü kapak fotoğrafı ve ID3 etiketleri.
4. **SponsorBlock:** Sponsor içeren videoda toggle açık/kapalı karşılaştırması.
5. **Trimmer:** İndirilen videoyu tek tıkla Kırpıcıya gönderme → 10sn kayıpsız `copy` kesme + 5sn `GIF` üretme + işlem ortasında İptal.
6. **Clipboard & Tema & Dil:** Link kopyalayınca toast açılması; Aydınlık/Karanlık/Sistem geçişi; TR ↔ EN anlık geçiş.
7. **Sıfır Bağımlılık Testi:** Sistem `PATH`'inden `yt-dlp` ve `ffmpeg` çıkarıldığında dahi uygulamanın gömülü binary'ler ile çalışması (`Sistem Teşhisi` kartında `[bundled]` / `[dev_binaries]` görünmesi).

---

## 6. v0.3.0 ile Tamamlanan Faz 2-3 Yetenekleri ve Kalan Yol Haritası

### v0.3.0'da Tamamlananlar ✅
- [x] **GitHub Actions CI/CD & Release Hattı:** [ci.yml](../.github/workflows/ci.yml) (push/PR kalite kapısı) + [release.yml](../.github/workflows/release.yml) (`v*.*.*` tag ile resmi `yt-dlp`/`ffmpeg` indirme, bundle build, SHA-256 hesaplama ve `version.json` yayını).
- [x] **Uygulama İçi SHA-256 Doğrulamalı Yama İndirici:** `download_and_verify_update` komutu + `UpdateBanner` canlı ilerleme çubuğu + bütünlük uyuşmazlığında otomatik dosya imhası + [bump-version.ps1](../scripts/bump-version.ps1) & [generate-manifest.ps1](../scripts/generate-manifest.ps1).
- [x] **Tarayıcı Eklentisi Yerel Loopback Köprüsü v2 (`127.0.0.1`) & MV3 Companion Eklentisi:** [bridge/mod.rs](../src-tauri/src/bridge/mod.rs) (çift yönlü `/health`, `/status`, `/analyze`, `/download`, `/download-batch`, `/task/*`, `/focus`) + [browser-extension/](../browser-extension/README.md) (Shadow DOM yüzen kapsül, platform temaları, çoklu sayfa indirme sepeti, canlı kuyruk yönetimi, sağ tık menüsü, klavye kısayolları ve 1-tık eşleştirme).
- [x] **Kalıcı İndirme Geçmişi (`history.json`):** [history.rs](../src-tauri/src/commands/history.rs) + [HistoryView.tsx](../src/components/history/HistoryView.tsx), 500 kayıtlı atomik kalıcılık, arama, tip filtresi, dosya varlık kontrolü, tek tıkla tekrar indirme/kırpma.
- [x] **Canlı Trimmer Önizleme & Set IN / Set OUT:** `convertFileSrc` (`assetProtocol`) ile gömülü video/ses oynatıcı üzerinden anlık kesim noktası belirleme.
- [x] **Gelişmiş Ağ ve Medya Kontrolleri (Settings Schema v3):** Hız limiti (`--limit-rate`), HTTP/SOCKS5 Proxy (`--proxy` + `reqwest::Proxy`), Altyazı gömme (`--write-subs --embed-subs`), ve Kuyruk toplam hız/ilerleme özeti.

### Sonraki Aşama (v0.4.0 Adayları)
- [ ] **Tauri Ed25519 İmzalı Sessiz Kurulum (`tauri-plugin-updater`):** Repo oluşturulduğunda `TAURI_SIGNING_PRIVATE_KEY` secret'ı eklenerek tek tıkla yeniden başlatmalı otomatik yama kurulumu.
- [ ] **Chrome / Firefox Tarayıcı Eklentisi Paketi:** Mevcut `127.0.0.1:47821/analyze` köprüsüne bağlanan hafif Manifest V3 eklentisi.
- [ ] **Spotify Özel (Private) Playlist Desteği:** İsteğe bağlı kullanıcı OAuth PKCE bağlantısı.
- [ ] **Çoklu Platform Release Matrisi:** `release.yml` içine `macos-latest` (ARM64) ve `ubuntu-latest` (AppImage/deb) işlerinin eklenmesi.
