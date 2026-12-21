# Sistem Mimarisi ve Dosya Sahiplik Haritası (v0.3.6)

Bu belge, **CrabDL** projesinde hangi bileşenin nereden geldiğini, katmanlar arası veri akışını, tüm Tauri IPC sözleşmelerini ve tarayıcı eklentisi köprü protokolünü tek kaynak olarak belgeler.

---

## 1. Uçtan Uca Mimari Diyagramı

```mermaid
flowchart TB
    subgraph Ext["Tarayıcı Eklentisi (browser-extension/, MV3)"]
        Content["Shadow DOM Minimal Dock (floating-injector.js + widget-core.js)"]
        Popup["4 Sekmeli Komuta Merkezi (popup.js)"]
        SW["Service Worker & Sağ Tık Menüsü (service-worker.js)"]
        Content <-->|chrome.runtime.sendMessage| SW
        Popup <-->|chrome.runtime.sendMessage| SW
    end

    subgraph FE["Masaüstü Arayüz (src/, React 18 + TypeScript + Zustand)"]
        Views["Görünümler (UrlInput, PlaylistView, QueuePanel, HistoryView, TrimmerView, SettingsPanel, BugReportView)"]
        Stores["Durum Yönetimi (appStore, downloadStore, historyStore, settingsStore)"]
        IPC["IPC Katmanı (tauriApi.ts, eventBus.ts)"]
        Views --> Stores
        Stores --> IPC
    end

    subgraph BE["Masaüstü Çekirdek (src-tauri/src/, Tauri v2 + Rust)"]
        Bridge["Loopback Köprü v2 (bridge/mod.rs, 127.0.0.1)"]
        Commands["Tauri Komutları (download, history, trimmer, settings, updater, bug_report)"]
        Core["Saf Çekirdek Modüller (binaries, ytdlp, spotify, sanitizer, diagnostics)"]
        Bg["Arka Plan Görevleri (clipboard/monitor.rs, açılış yt-dlp -U)"]
        State["AppState (Settings v5, History, TaskSnapshots, RecentLogs)"]
        Bridge --> State
        Commands --> Core
        Commands --> State
        Bg --> State
    end

    subgraph Engines["Gömülü Motorlar ve Dış Servisler"]
        YTDLP["yt-dlp (externalBin)"]
        FFMPEG["ffmpeg (externalBin)"]
        HTTP["HTTPS İstemcisi (reqwest + Rustls WebPKI + ECDH/AES-256-GCM)"]
    end

    SW <-->|HTTP 127.0.0.1 + X-Bridge-Token| Bridge
    IPC <-->|Tauri Invoke & Events| Commands
    Bridge -->|Tauri Events| IPC
    Bg -->|Tauri Events| IPC
    Core --> YTDLP
    Core --> FFMPEG
    Core --> HTTP
```

---

## 2. Neyin Nereden Geldiği (Klasör ve Modül Sahiplik Haritası)

### 2.1. Masaüstü Frontend (`src/`)
| Yol | Sorumluluk | İlişkili Katman |
|---|---|---|
| `src/index.css`, `index.html` | Kobalt/Grafit tasarım tokenları, Plus Jakarta Sans + JetBrains Mono tipografi, koyu/açık tema değişkenleri | Tüm UI bileşenleri |
| `src/types/index.ts` | Rust ile birebir eşleşen TypeScript veri modelleri | `tauriApi.ts`, `eventBus.ts`, Store'lar |
| `src/services/tauriApi.ts` | 19 Tauri `invoke` komutunun tip güvenli sarıcıları | Hook'lar, bileşenler |
| `src/services/eventBus.ts` | 12 Tauri arka plan olayının (`listen`) sarıcıları | `MainLayout.tsx`, `useClipboard.ts`, `useTrimmer.ts`, `UpdateBanner.tsx` |
| `src/store/appStore.ts` | Aktif sekme (`download`, `history`, `trimmer`, `settings`, `bugreport`), URL girişi, seçim seti, pano ve güncelleme durumu | Layout ve tüm görünümler |
| `src/store/downloadStore.ts` | Paralel indirme kuyruğu durum makinesi, yarış durumu koruması (`paused`/`cancelled` kilidi), `processQueue` | `useDownload.ts`, `MainLayout.tsx`, `QueuePanel.tsx` |
| `src/store/historyStore.ts` | Oturumlar arası kalıcı `history.json` durum yönetimi | `MainLayout.tsx`, `HistoryView.tsx` |
| `src/store/settingsStore.ts` | Ayar şeması v5 varsayılanları ve canlı ayar senkronu | Tüm bileşenler |
| `src/lib/i18n.ts` | Duru Türkçe ve İngilizce çeviri sözlüğü (uzun tiresiz, Vitest ile anahtar eşitliği korumalı) | Tüm bileşenler |
| `src/lib/naming.ts` | Adlandırma bağlamı (`NamingContext`), hazır şablonlar, alan listesi, playlist sıra numarası ve imlece alan ekleme. Şablon çözümleme Rust'tadır | `useDownload.ts`, `MainLayout.tsx`, `NamingSettings.tsx` |
| `src/lib/utils.ts` | URL sınıflandırma, Windows dosya adı temizleme, zaman damgası ve hız dönüştürücüleri | Bileşenler ve testler |
| `src/hooks/` | `useDownload`, `usePlaylist`, `useClipboard`, `useTrimmer` iş akışı kancaları | `components/` |
| `src/components/layout/` | `MainLayout.tsx` (tema, event dinleyici, bridge yönlendirici), `Sidebar.tsx`, `Header.tsx` | Uygulama kabuğu |
| `src/components/download/` | `UrlInput.tsx`, `FormatSelector.tsx`, `PlaylistView.tsx`, `QueuePanel.tsx`, `DownloadCard.tsx` | İndirici sekmesi |
| `src/components/history/` | `HistoryView.tsx` (arama, video/ses filtresi, dosya varlık denetimi, tekrar indir/kırp) | Geçmiş sekmesi |
| `src/components/trimmer/` | `TrimmerView.tsx` (`convertFileSrc` canlı önizleme, Set IN/OUT), `TimeRangeSlider.tsx` | Kırpıcı sekmesi |
| `src/components/settings/` | `SettingsPanel.tsx` (5 sekmeli ayarlar, tema, dil, Windows başlangıç/tepsi, kaydırıcılı hız sınırı, köprü, yerelleştirilmiş motor güncelleme, şeffaf sistem tanılaması), `NamingSettings.tsx` (görsel blok tabanlı adlandırma oluşturucu, ayraç/klasör seçici, anlık canlı önizleme, açılır gelişmiş şablon kodu) | Ayarlar sekmesi |
| `src/components/bugreport/` | `BugReportView.tsx` (öncelik renkli hata/öneri formu, şeffaf anonim tanılama önizlemesi, gönderilen raporlarım ve canlı durum/cevap takibi) | Hata Bildir sekmesi |
| `src/components/faq/`, `src/lib/faqData.ts` | `FaqView.tsx` (canlı aramalı, 6 kategorili, 24 maddelik iki dilli TR/EN Sıkça Sorulan Sorular merkezi ve ayar kısayolları) | SSS sekmesi |
| `src/components/common/` | `BrandIcons.tsx`, `SplashScreen.tsx`, `ClipboardToast.tsx`, `UpdateBanner.tsx`, `EngineHealthBanner.tsx`, `BridgePairDialog.tsx`, `Toaster.tsx`, `ErrorBoundary.tsx` | Açılış yükleme ekranı, bildirimler, ikonlar ve koruma |
| `src/__tests__/` | Vitest birim ve regresyon testleri (10 dosya, 81 test) | `npm test` |

### 2.2. Masaüstü Rust Çekirdeği (`src-tauri/src/`)
| Yol | Sorumluluk | Not |
|---|---|---|
| `src-tauri/src/lib.rs` | Uygulama kurulumu, yönetilen motor dizini kaydı, ayar/geçmiş yükleme, pano ve köprü sunucuları, 30 komut kaydı | Giriş noktası |
| `src-tauri/src/system.rs` | Sistem tepsisi (aç/çık menüsü, canlı indirme sayısı tooltip'i), Windows ile başlatma (`--autostart`), tek örnek, küçültünce (`minimize_to_tray`) ve kapatınca (`close_to_tray`) tepsiye gizleme, olay tabanlı RAM tasarrufu (gizli ve boşta pencere 20 sn sonra yok edilir ve Windows çalışma kümesi kırpılır, kuyruk boş değilse korunur), yalın WebView2 bayrakları, pencere yeniden oluşturma ve `deliver_ui_event` ile olay kuyruğu | Yaşam döngüsü |
| `src-tauri/src/state.rs` | `AppState`, `Settings` (şema v8 + v1..v7 migrasyon), `HistoryEntry`, `BridgeTaskSnapshot`, `recent_logs` | Merkezi durum |
| `src-tauri/src/core/binaries.rs` | Yazılabilir motor çözümü (`Managed > Bundled > DevBinaries > SystemPath`), `ensure_writable_copy`, `CREATE_NO_WINDOW` | Sıfır bağımlılık |
| `src-tauri/src/core/naming.rs` | Dosya adlandırma motoru: `{index} - {artist} - {track}` şablonları, `/` ile klasör, `a\|b` yedek alan, `:upper`/`:ascii`/`:40` biçimleri, boş alan ayraç temizliği, `%` kaçışı, yol uzunluğu bütçesi (Windows 260), oturum içi benzersizlik kaydı (`reserve_unique`) | İndirme, önizleme |
| `src-tauri/src/core/sanitizer.rs` | Dosya/klasör adı temizleme, Windows ayrılmış ad (`CON`, `NUL` vb.) ve path traversal koruması | Güvenlik |
| `src-tauri/src/core/spotify.rs` | API anahtarsız Spotify `track`/`album`/`playlist` embed JSON çözümleyici, parça bazlı kapak çıkarıcı, 2 aşamalı temiz sorgu (`ytsearch5:`) + süre ve `- Topic` puanlamalı akıllı YouTube eşleştirici | Spotify desteği |
| `src-tauri/src/core/ytdlp.rs` | `yt-dlp` argüman üretici (SponsorBlock, altyazı, proxy, hız sınırı, metadata, kapak), YouTube Music sonsuz radyo karışımı (`RDAMVM`, `RDEM`, `RDMM`) koruması, progress ve `FINAL_PATH` ayrıştırıcı, `ProgressTracker`, altyazı geri çekilme merdiveni ve HTTP 429 ortak soğuma süresi | İndirme motoru |
| `src-tauri/src/core/report_crypto.rs` | Hata raporları için ECDH (P-256) + HKDF-SHA256 + AES-256-GCM uçtan uca zarf şifrelemesi | İletim gizliliği |
| `src-tauri/src/core/diagnostics.rs` | `scrub_pii` kişisel veri maskeleme (kullanıcı yolu, proxy şifresi, token) ve 60 kayıtlı olay halka tamponu | Gizlilik ve tanılama |
| `src-tauri/src/commands/download.rs` | `analyze_playlist`, `start_download` (görev başına `supervise` döngüsü: altyazı 429 hatasında 8 sn bekleyip yeniden dener, sonra yalnızca elle yüklenmiş altyazı, en sonda altyazısız indirir; her aşamada duraklat/iptal dinlenir), `pause_download`, `cancel_download` ve `.part`/`.ytdl` temizliği |
| `src-tauri/src/commands/naming.rs` | `preview_filename`: ayarlar ekranındaki canlı önizleme, gerçek indirmeyle aynı motor | Ayarlar | İndirme yaşam döngüsü |
| `src-tauri/src/commands/history.rs` | Atomik `history.json` kalıcılığı, 500 kayıt limiti, dosya varlık kontrolü | Geçmiş yönetimi |
| `src-tauri/src/commands/trimmer.rs` | `probe_media`, `trim_media`, `cancel_trim`, canlı FFmpeg `-progress pipe:1`, GIF (`palettegen`) | Medya kırpıcı |
| `src-tauri/src/commands/settings.rs` | Ayar okuma/atomik yazma, `spawn_blocking` dosya/klasör seçiciler, `open_in_explorer`, `get_diagnostics`, köprü token yenileme | Sistem ve ayarlar |
| `src-tauri/src/commands/updater.rs` | SemVer manifest kontrolü, yalnızca `https` + zorunlu 64 haneli SHA-256 ile akışlı yama indirme (`validate_update_request`), yazılabilir dizinde `yt-dlp -U` + otomatik yedek indirme | Çift katmanlı güncelleme |
| `src-tauri/src/commands/engine.rs` | `check_engine_health`, `install_missing_engines`, resmi `yt-dlp`/FFmpeg ZIP çıkarıcı, PE/ELF başlık doğrulaması | Kendi kendini onaran motor |
| `src-tauri/src/commands/extension.rs` | `get_extension_install_info`, `prepare_and_open_extension_folder`, gömülü MV3 eklentiyi sabit `%LOCALAPPDATA%` klasörüne eşitleme ve sürüm yükselince sessiz yenileme | Yerleşik eklenti kurulumu |
| `src-tauri/src/commands/bug_report.rs` | Anonim tanılama toplama, E2EE şifreli iletim, yerel rapor takip deposu (`submitted_reports.json`), tekrar/cooldown/kota koruması ve canlı durum senkronu | Hata bildirimi |
| `src-tauri/src/clipboard/monitor.rs` | Arka plan pano tarayıcısı, URL tekilleştirme | Pano izleme |
| `src-tauri/src/bridge/mod.rs` | `127.0.0.1` loopback HTTP/1.1 sunucusu, `Content-Length` okuyucu, `X-Bridge-Token` doğrulama, yalnızca eklenti kaynağına CORS, eşleştirme ve çerez uçları | Tarayıcı köprüsü v3 |
| `src-tauri/src/bridge/pairing.rs` | Anahtarsız eşleştirme kayıt defteri: 6 haneli doğrulama kodu, 120 sn TTL, hız sınırı, eklenti kaynağı denetimi, token'ın tek seferlik teslimi | Tokensiz bağlantı |
| `src-tauri/src/core/cookies.rs` | Eklentiden gelen çerezleri yalnızca `youtube.com` alan adıyla Netscape dosyasına yazar, durum, çalıştırma kopyası, temizleme | Gizli/yaşa kısıtlı videolar |
| `src-tauri/src/core/errors.rs` | yt-dlp hata metnini koda çevirir (`private`, `unavailable`, `terminated`, `network` ...), `retryable` ve `needs_cookies` bayrakları | Anlamlı hata mesajları |
| `src-tauri/src/commands/cookies.rs` | `get_cookie_status`, `clear_browser_cookies` | Çerez paylaşımı |

### 2.3. Tarayıcı Eklentisi (`browser-extension/`)
| Yol | Sorumluluk |
|---|---|
| `browser-extension/manifest.json` | Chrome, Edge, Brave, Opera, Vivaldi ve Firefox (121+) uyumlu MV3 manifesti |
| `browser-extension/shared/protocol.js` | URL algılama (YouTube, YT Music `/browse/MPREb_`, sonsuz radyo ayrımı, Spotify `/collection/tracks`), kalite ön ayarları, eşleştirme kodu ayrıştırma, sepet tekilleştirme, süre/kapak yardımcıları |
| `browser-extension/background/service-worker.js` | Mixed-Content ve CORS engellerini aşan köprü vekili, sağ tık menüleri, klavye kısayolları, araç çubuğu rozeti |
| `browser-extension/content/floating-injector.js` | Shadow DOM izoleli minimal dock: kenara yapışan sürükleme, ilerleme halkası, açılır panel, YouTube küçük resim `+` düğmeleri, YouTube Music (`ytmusic-responsive-header-renderer`) ve sanallaştırılmış Spotify DOM (Beğenilen Şarkılar + özel listeler) artımlı parça toplayıcı |
| `browser-extension/shared/widget-core.js` | Klasik betik (`globalThis.UPDWidgetCore`): biçim hazırları, konum/halka/özet hesapları, küçük resim hedefi çözümleme, tr/en sözlüğü. DOM ve `chrome.*` kullanmaz, Vitest ile test edilir |
| `browser-extension/popup/` | 4 sekmeli (Bu Sayfa, Kuyruk, Sepet, Ayarlar) eklenti penceresi |
| `browser-extension/scripts/generate-icons.mjs` | 16/32/48/128px PNG ikon üreteci |

### 2.4. Otomasyon, Belgeler ve Arşiv
| Yol | Sorumluluk |
|---|---|
| `backend/report-worker/` | Şifreli hata raporu toplayıcı, D1 depolama, GitHub Issues köprüsü ve Telegram yönetim botu |
| `.github/workflows/ci.yml`, `release.yml` | Otomatik test kapısı ve tag tabanlı çoklu paket / `version.json` yayın hattı |
| `scripts/release-check.ps1`, `bump-version.ps1`, `generate-manifest.ps1` | Yerel doğrulama, 4 dosya sürüm eşitleme ve SHA-256 manifest üretimi |
| `updates/version.example.json` | Uzak güncelleme manifesti şablonu |
| `docs/` | Mimari, faz planı, sürüm günlüğü ve geliştirme raporu |
| `sidecar/`, `master.md` | v0.1.0 ilk tasarım belgesi ve kullanımdan kaldırılmış Python sidecar arşivi |

---

## 3. Tauri IPC Sözleşmesi

### 3.1. Komutlar (`invoke`)
| Komut | Rust Modülü | Amaç |
|---|---|---|
| `analyze_playlist` | `commands::download` | YouTube/Spotify URL çözümleme. Hata durumunda düz metin yerine `ApiError { code, message, needs_cookies }` reddeder (kodlar: `invalid_url`, `spotify`, `parse`, `empty`, `engine_missing` ve yt-dlp sınıfları) |
| `start_download` | `commands::download` | Gömülü `yt-dlp` ile indirme başlatma |
| `pause_download` | `commands::download` | Süreci durdurma (`.part` korunur) |
| `preview_filename` | `commands::naming` | Adlandırma şablonunu örnek veriyle çözer, geçersiz alanları `issues` ile bildirir |
| `cancel_download` | `commands::download` | Süreci sonlandırma ve `.part`/`.ytdl` temizliği |
| `get_history` / `add_history_entry` / `delete_history_entry` / `clear_history` / `check_file_exists` | `commands::history` | Kalıcı indirme geçmişi CRUD ve disk kontrolü |
| `probe_media` / `trim_media` / `cancel_trim` | `commands::trimmer` | FFmpeg medya inceleme, kırpma, GIF dışa aktarma |
| `get_settings` / `save_settings` | `commands::settings` | Şema v5 ayar okuma (+ `filename_template`, `playlist_filename_template`) ve atomik kayıt |
| `select_output_directory` / `select_media_file` | `commands::settings` | `spawn_blocking` native dialog seçiciler |
| `open_in_explorer` | `commands::settings` | İşletim sistemi dosya yöneticisinde gösterme |
| `get_diagnostics` | `commands::settings` | Canlı motor ve durum teşhisi |
| `get_bridge_status` / `regenerate_bridge_token` | `commands::settings` | Tarayıcı köprüsü bilgisi ve anahtar yenileme |
| `sync_bridge_tasks` | `bridge` | Frontend kuyruk anlık görüntüsünü köprüye aktarma |
| `bridge_pair_pending` / `bridge_pair_decide` | `bridge` | Bekleyen eklenti eşleştirme istekleri ve kullanıcı kararı (`requestId`, `approve`) |
| `log_client_error` | `commands::settings` | Arayüzde yakalanan hatayı PII maskeli tanılama günlüğüne yazar (`context`, `message`) |
| `frontend_ready` | `system` | Arayüz tüm olay dinleyicilerini kurunca çağrılır; pencere gizliyken biriken köprü olaylarını teslim aldırır |
| `get_autostart_enabled` | `system` | Windows ile başlatma kaydının gerçek (kayıt defteri) durumu |
| `get_cookie_status` / `clear_browser_cookies` | `commands::cookies` | Paylaşılan çerezlerin durumu (içerik asla dönmez) ve silme |
| `probe_size_hints` | `commands::download` | Tek videonun gerçek format boyutları (boyut tahminini kalibre eder) |
| `check_for_updates` / `download_and_verify_update` / `update_yt_dlp` | `commands::updater` | SemVer kontrol, SHA-256 doğrulamalı indirme ve yazılabilir dizinde `yt-dlp -U` |
| `check_engine_health` / `install_missing_engines` | `commands::engine` | Canlı `yt-dlp`/FFmpeg sağlık kontrolü ve tek tıkla eksik motor kurulumu/onarımı |
| `collect_anonymous_diagnostics` / `submit_bug_report` / `export_bug_report` / `get_submitted_bug_reports` / `refresh_bug_report_statuses` / `delete_submitted_bug_report` | `commands::bug_report` | PII maskeli tanılama, E2EE uzak/yerel rapor iletimi, tekrar/cooldown/kota koruması, canlı durum takibi ve dışa aktarım |

### 3.2. Olaylar (`app.emit` / `listen`)
- **İndirme:** `download-progress`, `download-complete` (`videoId`, `filePath`, isteğe bağlı `warning`: `subtitles_skipped` veya `subtitles_manual_only`), `download-error` (`videoId`, `error`, `code`, `retryable`, `needsCookies`)
- **Kırpma:** `trim-progress`, `trim-complete`, `trim-error`
- **Pano, Güncelleme ve Motor:** `clipboard-detected`, `update-download-progress`, `engine-updated`, `engine-install-progress`
- **Tarayıcı Köprüsü v3:** `bridge-url-received`, `bridge-download-request`, `bridge-batch-request`, `bridge-task-action`, `bridge-pair-request` (`requestId`, `code`, `browser`, `origin`), `bridge-paired`, `cookies-updated` (`enabled`, `present`, `count`, `signed_in`, `updated_at`)

### 3.3. Tarayıcı Köprüsü v3 HTTP Uçları (`127.0.0.1:<port>`)
| Yöntem ve Yol | Yetki | İşlev |
|---|---|---|
| `GET /health` | Açık | Sürüm, protokol sürümü ve aktif indirme sayısı |
| `GET /status` | `X-Bridge-Token` | Canlı kuyruk listesi ve ayar özeti |
| `POST /analyze` | `X-Bridge-Token` | Bağlantıyı masaüstü uygulamasında açıp çözümle |
| `POST /download` | `X-Bridge-Token` | Odak çalmadan anında arka planda indir |
| `POST /download-batch` | `X-Bridge-Token` | Eklenti sepetinden toplu kuyruğa aktarım |
| `POST /task/{pause\|resume\|cancel\|retry\|remove}` | `X-Bridge-Token` | Aktif/bekleyen görev kontrolü |
| `POST /task/open` | `X-Bridge-Token` | Tamamlanan dosyayı klasöründe göster |
| `POST /focus` | `X-Bridge-Token` | Masaüstü penceresini öne getir |
| `POST /pair/request` | Eklenti `Origin` (`chrome-extension://`, `moz-extension://`) | Anahtarsız eşleştirme başlatır, uygulamada kod ve onay penceresi açar (403: web sayfası, 429: çok sık) |
| `POST /pair/poll` | Aynı eklenti `Origin` | `pending`, `approved` (+ `token`, `port`, tek sefer), `denied`, `expired` |
| `POST /cookies` | `X-Bridge-Token` | `chrome.cookies` çıktısını alır, yalnızca `youtube.com` çerezlerini yazar. İlk paylaşımda `use_browser_cookies` açılır |
| `GET /cookies/status` | `X-Bridge-Token` | Çerez sayısı, oturum durumu, son güncelleme |
| `POST /cookies/clear` | `X-Bridge-Token` | Çerez dosyasını siler ve kullanımı kapatır |

**Gizlilik ve güvenlik:** Çerezler yalnızca `127.0.0.1` üzerinden gelir, uygulama veri klasöründe (`cookies/youtube.txt`) kalır ve yt-dlp'ye her indirme için ayrı bir kopya olarak (`--cookies`) verilir, iş bitince silinir. Hiçbir zaman ağa gönderilmez, günlüğe veya hata raporuna yazılmaz. CORS yalnızca eklenti kaynaklarına verilir, bir web sitesi yanıtı okuyamaz. Eşleştirmede web sayfaları `Origin` başlığını değiştiremediği için başlatamaz.

---

## 3.1. Pencere Güvenliği (CSP ve Varlık Erişimi)

- `tauri.conf.json` içinde `csp` tanımlıdır: betikler yalnızca `self`, görseller `https:`/`data:`/`asset:`, medya `asset:`, IPC `ipc:` ile sınırlıdır. Google Fonts için yalnızca `fonts.googleapis.com` (stil) ve `fonts.gstatic.com` (yazı tipi) açıktır.
- `assetProtocol.scope` boştur. `probe_media`, kullanıcının seçtiği tek dosyayı çalışma anında `asset_protocol_scope().allow_file(...)` ile izin listesine ekler; böylece kırpıcı önizlemesi diskin geri kalanını okuyamaz.
- `capabilities/default.json` içinde `fs:default` yoktur; dosya işlemleri Rust komutlarında yapılır.

## 4. Ayarlar Şema Evrimi (Geriye Dönük Uyumluluk)

| Şema | Sürüm | Eklenen Alanlar | Migrasyon Garantisi |
|---|---|---|---|
| `v1` | `v0.1.0` | Temel dizin, tema, eşzamanlılık, pano, SponsorBlock, dil | `Settings::migrate()` eski `"1080p"` / `"320kbps"` değerlerini normalize eder |
| `v2` | `v0.2.0` | `sponsorblock_categories`, `embed_metadata`, `embed_thumbnail`, `playlist_subfolder`, `auto_update_ytdlp`, `update_manifest_url` | Eksik alanlar `#[serde(default)]` ile doldurulur |
| `v3` | `v0.3.0` | `download_rate_limit`, `proxy_url`, `download_subtitles`, `subtitle_langs`, `bridge_enabled`, `bridge_port`, `bridge_token` | Port `< 1024` veya zayıf token otomatik düzeltilir |
| `v4` | `v0.3.0` | `bug_report_endpoint`, `bug_report_repo` | Tüm v1/v2/v3 `settings.json` dosyaları kayıpsız yükseltilir |
| `v5` | `v0.3.1` | `use_browser_cookies`, `launch_at_startup`, `start_minimized`, `close_to_tray`, `ram_saver`, `filename_template`, `playlist_filename_template` | Eski dosyalarda tepsi ve RAM tasarrufu kapalı kalır (davranış değişmez), yeni kurulumda açık gelir |
| `v7` | `v0.3.2` | `bug_report_remote_enabled` | Yerleşik şifreli uç nokta ayar dosyasına açık metin yazılmaz; eski dahili URL'ler otomatik temizlenir |
| `v8` | Güncel | `minimize_to_tray` | Yeni kurulumlarda `launch_at_startup` ve `minimize_to_tray` açık gelir; eski ayar dosyalarında `#[serde(default)]` ile mevcut kullanıcı davranışı korunur |
