<p align="center">
  <img src="docs/assets/crabdl-mascot.png" alt="CrabDL" width="128" />
</p>

<h1 align="center">CrabDL</h1>

<p align="center">
  <strong>YouTube, YouTube Music ve Spotify için hızlı, sıfır bağımlılıklı masaüstü medya indirici ve kırpıcı</strong>
</p>

<p align="center">
  <a href="https://github.com/taskhostw/CrabDL/releases/latest"><strong>Windows Setup İndir (v0.3.6)</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="https://chromewebstore.google.com/detail/crabdl/gjhidljncfmnhgbpihjbdedhckpndaep"><strong>Chrome Web Store</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="README.md">English</a>
  &nbsp;|&nbsp;
  <a href="README.tr.md"><strong>Türkçe</strong></a>
</p>

<p align="center">
  <img src="docs/assets/crabdl-demo.webp" alt="CrabDL Etkileşimli Tanıtım" width="900" />
</p>

**Tauri v2 (Rust)** ve **React + TypeScript** ile geliştirilen CrabDL, SHA-256 doğrulamalı resmi `yt-dlp` ve `FFmpeg` motorlarını gömülü olarak içerir; sıfır bir Windows bilgisayarda ek kurulum gerektirmeden doğrudan çalışır.

---

## Ekran Görüntüleri

| İndirici (Karanlık) | İndirici (Aydınlık) | Görsel Dosya Adlandırma |
| :---: | :---: | :---: |
| ![CrabDL İndirici Karanlık](docs/screenshots/downloader-dark.png) | ![CrabDL İndirici Aydınlık](docs/screenshots/downloader-light.png) | ![CrabDL Görsel Adlandırma](docs/screenshots/naming.png) |

| Ayarlar ve Hız Kaydırıcısı | Şifreli Hata Bildirimi | Aranabilir SSS |
| :---: | :---: | :---: |
| ![CrabDL Ayarlar](docs/screenshots/settings.png) | ![CrabDL Hata Bildirimi](docs/screenshots/bug-report.png) | ![CrabDL SSS](docs/screenshots/faq.png) |

---

## Öne Çıkan Özellikler

- **YouTube, YouTube Music ve Spotify:** Tekil video, Shorts, oynatma listesi, albüm ve parça indirme (Spotify API anahtarı gerekmez). İki geçişli akıllı eşleştirici resmi `- Topic` kaynaklarını ve doğru süreyi önceliklendirir; üst veri ve kapak görselini otomatik gömer.
- **Yüksek Kaliteli Video ve Ses Biçimleri:** 360p ile 4K/8K arası MP4, MKV, WebM ve 128K ile 320K / VBR arası MP3, M4A, kayıpsız WAV desteği; isteğe bağlı altyazı ve SponsorBlock reklam atlama.
- **Paralel Kuyruk ve Tam Kontrol:** 1 ile 10 arası eşzamanlı görev, gerçek Duraklat/Devam Ettir (`--continue`), otomatik `.part` temizlikli İptal, Hatalıları Dene, HTTP/SOCKS5 proxy ve kademeli hız sınırı kaydırıcısı (`Sınırsız` ile `100 MB/sn` arası).
- **Görsel Blok Tabanlı Dosya Adlandırma:** Kod yazmadan görsel blokları (`Sanatçı`, `Şarkı Adı`, `Sıra No`, `Kalite`, `Tarih` vb.) tıklayıp birleştirme, klasör gruplaması, ayraç seçimi, hazır kombinasyonlar, anlık canlı önizleme ve ileri düzey kullanıcılar için açılır şablon kodu.
- **Dahili Medya Kırpıcı:** İndirilen dosyaları uygulama içinde canlı oynatarak Başlangıç/Bitiş seçme, kayıpsız anında kesim (`copy`), biçim dönüşümü ve yüksek kaliteli GIF dışa aktarma.
- **MV3 Tarayıcı Eklentisi:** Chrome, Edge, Brave, Opera, Vivaldi ve Firefox uyumlu; kenara yapışan Shadow DOM yüzen panel, küçük resim `+` düğmeleri, çoklu sayfa Sepet ile toplu indirme, sağ tık menüsü, 6 haneli tek tıkla eşleştirme ve gizli/yaşa kısıtlı videolar için yerel YouTube çerez paylaşımı.
- **Windows Başlangıç, Sistem Tepsisi ve RAM Tasarrufu:** Windows ile başlama, küçültünce tepsiye gönderme, kapatınca tepside çalışma ve olay tabanlı WebView2 RAM tasarrufu ile çalışma kümesi kırpma (20 saniye boşta kalınca yaklaşık 150 ile 300 MB bellek boşaltır, arka planda sıfır yoklama CPU'su ile indirmeler ve eklenti köprüsü kesilmeden sürer).
- **Çift Katmanlı Otomatik Güncelleme:** `yt-dlp` açılışta yazılabilir `%LOCALAPPDATA%` klasöründe yönetici izni istemeden kendini günceller; uygulama güncellemeleri yalnızca HTTPS üzerinden 64 haneli SHA-256 doğrulamasıyla indirilir.
- **Uçtan Uca Şifreli Hata Bildirimi ve İki Dilli SSS:** Kişisel verileri otomatik temizleyen anonim tanılama, ECDH P-256 + AES-256-GCM şifreli gönderim, uygulama içi canlı rapor/cevap takibi ve 24 konuluk aranabilir TR/EN Sıkça Sorulan Sorular merkezi.

---

## Kurulum (Windows x64)

1. [Son Sürüm](https://github.com/taskhostw/CrabDL/releases/latest) sayfasından **`CrabDL-setup-x64.exe`** (`CrabDL_0.3.6_x64-setup.exe`) kurulum dosyasını indirin.
   - Kurulum sihirbazı ve lisans sözleşmesi Windows sistem dilinize göre otomatik olarak Türkçe veya İngilizce açılır.
   - Kurulum sırasında **Yalnızca benim için** (yönetici izni gerekmez) veya **Tüm kullanıcılar için (`Program Files`)** seçeneğini tercih edebilirsiniz.
   - Kurumsal dağıtımlar için **`CrabDL_0.3.6_x64_en-US.msi`** paketi de sunulur.
2. *(Tarayıcı Eklentisi)* Chrome, Edge, Brave, Opera ve Vivaldi tarayıcıları için [Chrome Web Store](https://chromewebstore.google.com/detail/crabdl/gjhidljncfmnhgbpihjbdedhckpndaep) üzerinden tek tıkla kurabilirsiniz. Firefox veya çevrimdışı kurulum için eklenti dosyaları kurulumun içinde gömülü gelir: CrabDL içinde **Ayarlar > Tarayıcı ve Ağ > Eklenti klasörünü aç** düğmesini kullanabilir veya [Son Sürüm](https://github.com/taskhostw/CrabDL/releases/latest) sayfasından **`CrabDL-extension.zip`** paketini indirebilirsiniz.

> **Windows SmartScreen Notu:** Tüm kurulum paketleri doğrudan GitHub Actions üzerinde kaynak koddan derlenir ve gömülü `yt-dlp` / `FFmpeg` ikilileri paketleme sırasında resmi SHA-256 özetleriyle doğrulanır. Ticari kod imzalama sertifikası bulunmayan ilk sürümlerde Windows SmartScreen uyarısı görürseniz **Ek bilgi -> Yine de çalıştır** adımıyla kurulumu tamamlayabilir, dosya bütünlüğünü `SHA256SUMS.txt` ile doğrulayabilirsiniz.

---

## Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Masaüstü ve Çekirdek | Tauri v2, Rust, Tokio, Reqwest (`rustls-tls-webpki-roots`), ECDH P-256 + AES-256-GCM, SHA-256 |
| Arayüz | React 18, TypeScript, Tailwind CSS, Zustand |
| Medya Motorları | Gömülü `yt-dlp` ve `FFmpeg` (`externalBin`, `CREATE_NO_WINDOW`) |
| Tarayıcı Eklentisi | Manifest V3 (Shadow DOM, Service Worker vekili, `127.0.0.1` yerel köprü) |
| Otomatik Testler | 106 Rust birim testi (`cargo test`) + 81 Frontend ve Worker testi (`vitest`) |

---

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

# Tüm otomatik testler, tip kontrolü, derleme ve 4'lü sürüm tutarlılığı kapısı
powershell -ExecutionPolicy Bypass -File scripts/release-check.ps1

# Windows üretim paketlerini oluştur (NSIS + MSI)
npm run tauri build
```

---

## Proje Yapısı

```text
├── src/                        # React + TypeScript masaüstü arayüzü
│   ├── __tests__/              # Vitest birim, UI render, i18n ve worker testleri
│   ├── components/             # download, history, trimmer, settings, faq, bugreport, layout, common
│   ├── hooks/                  # İş akışı kancaları
│   ├── store/                  # Zustand durum yönetimi
│   ├── services/               # Tip güvenli Tauri IPC sarıcıları ve olay veriyolu
│   ├── lib/                    # Duru TR/EN i18n, SSS veri seti ve görsel adlandırma yardımcıları
│   └── types/                  # Merkezi TypeScript modelleri
├── src-tauri/                  # Rust native çekirdek
│   ├── binaries/               # Gömülü yt-dlp ve ffmpeg (CI'da indirilir, gitignored)
│   └── src/
│       ├── core/               # binaries, ytdlp, spotify, naming, sanitizer, cookies, diagnostics, report_crypto
│       ├── commands/           # download, engine, naming, history, trimmer, settings, updater, bug_report
│       ├── clipboard/          # Arka plan pano izleyicisi
│       └── bridge/             # Yerel köprü (127.0.0.1) ve 6 haneli eşleştirme
├── browser-extension/          # Chrome / Edge / Brave / Opera / Firefox MV3 eklentisi
├── backend/report-worker/      # Şifreli hata raporu toplayıcı, D1 depolama, GitHub Issues ve Telegram botu
├── docs/                       # Mimari harita, yol haritası, değişiklik günlüğü ve ekran görüntüleri
├── scripts/                    # release-check, bump-version, generate-manifest
└── .github/workflows/          # CI kalite kapısı ve Release/Patch hattı
```

---

## Belgeler

- [English README](README.md)
- [Gizlilik Politikası (TR / EN)](PRIVACY.md)
- [Sistem Mimarisi ve Dosya Sahiplik Haritası](docs/ARCHITECTURE.md)
- [Faz İlerleme Mimarisi, ADR ve Yol Haritası](docs/PHASES_AND_ROADMAP.md)
- [Değişiklik Günlüğü (Changelog)](docs/CHANGELOG.md)
- [Tarayıcı Eklentisi Kurulum Rehberi](browser-extension/README.md)

---

## Lisans

CrabDL **Kaynak Görünür (Tüm Hakları Saklıdır / Source-Available)** lisansı altındadır. Kaynak kodu güvenlik doğrulaması ve kişisel, ticari olmayan kullanım amacıyla inceleyebilir ve yerel olarak derleyebilirsiniz; yazılı izin olmaksızın kopyalamak, değiştirmek, başka adla yayınlamak veya yeniden dağıtmak yasaktır. Ayrıntılar için [LICENSE.tr.md](LICENSE.tr.md) (Türkçe) ve [LICENSE](LICENSE) (English) dosyalarına bakın.

Ayrı süreçler olarak gömülü gelen `yt-dlp` (The Unlicense) ve `FFmpeg` (GNU GPL v3) ile üçüncü taraf kütüphaneler kendi lisanslarını korur; ayrıntılar için [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasına bakın.
