# Faz Bazlı İlerleme Mimarisi, Karar Kayıtları (ADR) ve Yol Haritası

Bu belge projenin hangi fazlardan geçerek bugüne ulaştığını, her fazın tamamlanma kriterlerini, kritik mimari kararların gerekçelerini ve sonraki fazların somut planını takip eder.

---

## 1. Faz İlerleme Özeti

```mermaid
flowchart LR
    F0["Faz 0 (v0.1.0)\nİlk İskelet\nTamamlandı"] --> F1["Faz 1 (v0.2.0)\nSıfır Bağımlılıklı Çekirdek\nTamamlandı"]
    F1 --> F2["Faz 2 (v0.3.0)\nCI/CD, Eklenti, Yeni UI, Hata Raporu\nTamamlandı"]
    F2 --> F3["Faz 3 (v0.4.0)\nİmzalı Auto-Updater & Çoklu Platform\nPlanlandı"]
```

| Faz | Sürüm | Durum | Ana Teslimatlar | Otomatik Test Kapısı |
|---|---|---|---|---|
| **Faz 0** | `v0.1.0` | Tamamlandı (Arşiv) | İlk Tauri + React + Python sidecar taslağı, temel YouTube listeleme | Yok |
| **Faz 1** | `v0.2.0` | Tamamlandı | Saf Rust çekirdeği, gömülü `yt-dlp`/`ffmpeg`, Pause/Resume/Cancel onarımı, API anahtarsız Spotify, SponsorBlock, FFmpeg Kırpıcı + GIF, Pano İzleme, SemVer Güncelleyici ve doğrulama kapısı | 38 test (24 Rust + 14 Vitest) |
| **Faz 2** | `v0.3.0` | Tamamlandı | GitHub Actions CI/CD ve yama hattı, SHA-256 doğrulamalı güncelleyici, Kalıcı Geçmiş, Canlı Kırpıcı Önizleme, Proxy/Hız Sınırı/Altyazı, Loopback Köprü v2, MV3 Tarayıcı Eklentisi, Kobalt/Grafit Arayüz Yenilemesi, Hata Bildirimi & Anonim Tanılama, Duru Türkçe | 60 test (36 Rust + 24 Vitest) |
| **Faz 3** | `v0.4.0` | Planlandı | Ed25519 imzalı `tauri-plugin-updater`, macOS/Linux release matrisi, Spotify özel liste OAuth PKCE, tarayıcı mağaza yayını, dalga formu kırpıcı | Hedef: 80+ test + E2E |

---

## 2. Faz 3 (v0.4.0) Somut Yapılacaklar Listesi

### 2.1. İmzalı Sessiz Güncelleme ve Çoklu Platform Dağıtımı
- [ ] GitHub repository secret olarak `TAURI_SIGNING_PRIVATE_KEY` oluşturmak ve `tauri-plugin-updater` eklentisini mevcut `version.json` şemasıyla bağlamak.
- [ ] `.github/workflows/release.yml` içine `macos-latest` (`aarch64-apple-darwin`) ve `ubuntu-latest` (`x86_64-unknown-linux-gnu`) derleme işlerini eklemek.
- [ ] Windows SmartScreen uyarısını azaltmak için opsiyonel kod imzalama adımını release iş akışına tanımlamak.

### 2.2. Tarayıcı Eklentisi Mağaza Yayını ve Ek Yetenekler
- [ ] `browser-extension/` paketleme scripti (`scripts/pack-extension.ps1`) ile Chrome Web Store ve Firefox AMO için imzalanabilir `.zip` üretmek.
- [ ] Eklenti içinde YouTube oynatma listesi sayfalarında tek tek parça seçerek sepete ekleme desteği eklemek.

### 2.3. Gelişmiş Medya ve Kuyruk Özellikleri
- [ ] Kırpıcı ekranında FFmpeg ile oluşturulan ses dalga formu (waveform) görselleştirmesi.
- [ ] İsteğe bağlı Spotify OAuth PKCE girişi ile özel (private) ve beğenilen (Liked Songs) listelerini çözmek.
- [ ] Uygulama kapanırken yarım kalan `queued` / `paused` görevleri diske kaydedip sonraki açılışta geri yüklemek.

---

## 3. Mimari Karar Kayıtları (ADR)

### ADR-001: Python Sidecar Yerine Saf Rust Çekirdeği + Gömülü İkililer
- **Karar:** `sidecar/` içindeki Python katmanı arşivlenip tüm mantık `src-tauri/src/` altında Rust ile yazıldı.
- **Gerekçe:** Kullanıcının makinesinde Python kurulu olmasını gerektirmemek, PyInstaller paket boyutunu ve RAM tüketimini sıfırlamak, tek kurulum paketinde sıfır bağımlılık sağlamak.

### ADR-002: Gömülü `yt-dlp` / `ffmpeg` ve Windows `CREATE_NO_WINDOW`
- **Karar:** Harici motorlar `tauri.conf.json` `externalBin` ve `core::binaries::resolve_binary()` üzerinden çözülür; tüm komutlar `hidden_command()` ile başlatılır.
- **Gerekçe:** Sistem `PATH` bağımlılığını kaldırmak ve Windows'ta siyah komut istemi pencerelerinin açılıp kapanmasını tamamen engellemek.

### ADR-003: Tarayıcı Eklentisinde Service Worker Vekil Mimarisi
- **Karar:** Eklentinin tüm `http://127.0.0.1` istekleri content script yerine MV3 `service-worker.js` üzerinden yapılır; Rust köprüsü `Access-Control-Allow-Private-Network: true` başlığı döndürür.
- **Gerekçe:** HTTPS YouTube/Spotify sayfalarından HTTP loopback adresine doğrudan istek atıldığında tarayıcıların uyguladığı Mixed-Content ve Private Network Access engellerini kalıcı biçimde aşmak.

### ADR-004: Hata Bildiriminde Gönderim Öncesi PII Maskeleme
- **Karar:** Tüm hata günlükleri ve kullanıcı metinleri `core::diagnostics::scrub_pii()` filtresinden geçirilir; kullanıcı adı, klasör yolları, proxy kimlik bilgileri ve köprü anahtarları hiçbir zaman rapora girmez.
- **Gerekçe:** Kullanıcının gizliliğini koruyarak cihaz ve motor tanılamasını tam şeffaflıkla toplayabilmek.

### ADR-005: Şema Sürümlü Ayarlar (`v1 -> v5`)
- **Karar:** `Settings` struct'ındaki her yeni alan `#[serde(default)]` taşır ve `Settings::migrate()` ile normalize edilir; diske yazım geçici dosya + `rename` ile atomiktir.
- **Gerekçe:** Gelecekte gönderilecek herhangi bir yamanın eski kullanıcı ayarlarını bozmasını imkansız kılmak.

### ADR-006: Kobalt / Grafit Masaüstü Tasarım Sistemi ve Duru Türkçe
- **Karar:** Neon mor gradyan ve bulanık cam kartlar kaldırılıp solid grafit/taş yüzeyler, 1px kenarlıklar, `Plus Jakarta Sans` + `tabular-nums` tipografi ve uzun tiresiz duru Türkçe benimsendi (Vitest ile kilitlendi).
- **Gerekçe:** Uygulamanın jenerik web şablonu yerine gerçek bir masaüstü medya aracı hissi vermesi.

### ADR-007: Anahtarsız Eşleştirme ve Yerel Çerez Paylaşımı
- **Karar:** Eklenti köprü anahtarını elle kopyalatmak yerine 6 haneli kodla, uygulamada kullanıcı onayıyla eşleşir. Yalnızca eklenti kaynakları (`chrome-extension://`, `moz-extension://`, `safari-web-extension://`) eşleştirme başlatabilir, istek 120 saniyede düşer. Gizli veya yaşa kısıtlı videolar için YouTube çerezleri eklentinin `chrome.cookies` erişimiyle (isteğe bağlı izin) yalnızca yerel köprüye iletilir, her indirmede kopyası kullanılıp silinir.
- **Gerekçe:** Chrome 127 sonrasında uygulama bağlı şifreleme `--cookies-from-browser` yolunu çoğu kurulumda bozdu. Çerezler hiçbir dış sunucuya gitmez, hesabın erişimi olmayan içerik yine indirilemez.

### ADR-008: Tepside Çalışma ve RAM Tasarrufu
- **Karar:** Kapat düğmesi pencereyi gizler, köprü, pano izleme ve indirmeler Rust tarafında sürer. RAM tasarrufu açıkken pencere gizli ve kuyruk boşken 45 saniye sonra yok edilir, tarayıcıdan istek gelince görünmeden yeniden kurulur. Arayüz hazır olana kadar gelen olaylar `pending_ui_events` kuyruğunda bekler ve `frontend_ready` ile teslim edilir. İndirme, bekleyen, duraklatılmış veya hatalı iş varsa pencere yok edilmez.
- **Gerekçe:** İndirme kuyruğu yalnızca arayüz belleğinde yaşadığı için pencereyi yok etmek işleri kaybettirirdi. Koşullu yok etme WebView2 belleğini (yaklaşık 150 ile 300 MB) iş kaybı olmadan geri verir. Eski kullanıcılarda ayarlar kapalı gelir, davranış değişmez.

### ADR-009: Tauri Eklenti Sürümlerini Kilitli Yığına Sabitleme
- **Karar:** `tauri-plugin-autostart` (`=2.5.1`) ve `tauri-plugin-single-instance` (`=2.4.5`) tam sürümle sabitlenir. Daha yeni sürümler `tauri ^2.12` ister ve `cargo` tüm yığını (`tauri`, `wry`, `tao`, WebView2 bağları) bu yayında kendiliğinden yükseltirdi.
- **Gerekçe:** Doğrulanmış çalışma zamanını beklenmedik bir yükseltmeden korumak. Yığın yükseltmesi kendi PR'ında, npm paketleriyle (`@tauri-apps/api`, eklenti paketleri) birlikte ve elle sınanarak yapılmalıdır.

---

## 4. Yeni Bir Faz Başlatma Protokolü

Her yeni faz veya büyük özellik eklenirken şu sıra takip edilir:
1. Gerekli mimari değişiklikleri önce `docs/ARCHITECTURE.md` sınırlarına göre tasarla.
2. Kod ve birim testlerini (Rust + Vitest) birlikte geliştir.
3. Sürüm yükseltilecekse `scripts/bump-version.ps1 -Version X.Y.Z` çalıştır.
4. `docs/ARCHITECTURE.md`, `docs/PHASES_AND_ROADMAP.md` ve `docs/CHANGELOG.md` dosyalarını güncelle.
5. `powershell -ExecutionPolicy Bypass -File scripts/release-check.ps1` kapısını geçmeden commit veya tag atma.
