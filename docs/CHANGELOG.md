# Değişiklik Günlüğü (Changelog)

Bu proje [Semantic Versioning (SemVer)](https://semver.org/) standardını izler.

---

## [0.3.6] - 2026-12-21 (Chrome Web Store Entegrasyonu, Bellek ve İşlemci Optimizasyonu)

### Eklenenler
- **Resmi Chrome Web Store Kurulum Bağlantısı:** Ayarlar > Tarayıcı ve Ağ sekmesindeki "Tarayıcı Eklentisini Kur" kartına, SSS merkezine, README belgelerine ve sürüm notlarına doğrudan tek tıkla kurulum sağlayan [Chrome Web Store](https://chromewebstore.google.com/detail/crabdl/gjhidljncfmnhgbpihjbdedhckpndaep) bağlantısı eklendi; gömülü yerel eklenti klasörü Firefox ve çevrimdışı kurulumlar için korundu.

### İyileştirilenler (Performans, Bellek ve CPU Optimizasyonu)
- **Olay Tabanlı Arka Plan Döngüleri (Boşta Sıfır Yoklama CPU'su):** Yerel köprü sunucusu (`bridge/mod.rs`), pano izleyicisi (`clipboard/monitor.rs`) ve RAM tasarrufu görevleri (`system.rs`) sabit aralıklı uyandırma döngüleri yerine `tokio::sync::Notify` ile olay tabanlı mimariye geçirildi; kapalıyken veya pencere açıkken periyodik CPU uyanması tamamen kaldırıldı ve ayar değişikliklerine anında tepki verilmesi sağlandı.
- **Sıfır Ayırmalı Windows Pano İzleme:** Windows üzerinde `GetClipboardSequenceNumber()` kullanılarak yalnızca pano içeriği gerçekten değiştiğinde okuma yapılır; boştayken pano kilidi açılmaz ve gereksiz bellek ayırması yapılmaz.
- **Daha Hızlı RAM Tasarrufu ve Windows Çalışma Kümesi Kırpma:** Pencere tepsiye gizlendiğinde boşta bekleme süresi 45 saniyeden 20 saniyeye indirildi; WebView2 arayüzü bellekten boşaltıldığında ve penceresiz tepsi başlangıcında `SetProcessWorkingSetSize` ile kullanılmayan sayfalar işletim sistemine geri bırakılır.
- **Yalın WebView2 Bayrakları (60 FPS Korunur):** Donanım hızlandırmaya dokunmadan, yerel masaüstü uygulamasında kullanılmayan Edge arka plan servisleri (`--disable-background-networking`, `--disable-component-update`, `--disable-default-apps`, `--disable-sync`, `msWebOOUI`/`msPdfOOUI`/`msSmartScreenProtection`) kapatıldı.
- **Rust Derleme Profili ve Minimal Tokio Özellikleri:** `tokio` bağımlılığı `full` yerine yalnızca kullanılan özelliklere daraltıldı; `[profile.release]` için `opt-level = 3`, `lto = "thin"`, `codegen-units = 1` ve `strip = true` eklendi (çökme günlüğü için `panic = "unwind"` korundu).
- **Ön Yüz Kod Bölme, İlerleme IPC Birleştirme ve Maskot Görsel Optimizasyonu:** İkincil görünümler (`HistoryView`, `TrimmerView`, `SettingsPanel`, `FaqView`, `BugReportView`) `React.lazy` ile talep üzerine yüklenecek şekilde bölündü; çoklu indirmelerde köprü ilerleme senkronizasyonu yapısal değişikliklerde anlık, yüzde güncellemelerinde 250 ms birleştirmeli hale getirildi; `public/crabdl-mascot.png` görsel kalitesinden ödün vermeden `256x256` boyutuna (198 KB -> 66 KB) optimize edildi.

### Düzeltilenler
- **Açılış Ekranı Sürüm Etiketi:** `SplashScreen.tsx` sürüm etiketi `scripts/bump-version.ps1` akışına bağlanarak her sürümde otomatik eşitlenmesi sağlandı.

### Testler
- Cargo Test (106 Rust birim testi) ve Vitest (81 Frontend ve Worker testi), 0 TypeScript hatası.

---

## [0.3.5] - 2026-12-21 (Gömülü Tarayıcı Eklentisi, Uygulama İçi Kurulum, Mağaza Paketleri ve Gizlilik Politikası)

### Eklenenler
- **Setup İçine Gömülü Eklenti ve Otomatik Yenileme:** `browser-extension` dosyaları Windows kurulum paketine gömüldü; `commands/extension.rs` ile sabit kullanıcı klasörüne (`%LOCALAPPDATA%/com.crabdl.app/extension`) hazırlanır ve sonraki CrabDL sürümlerinde otomatik yenilenir.
- **Uygulama İçi "Tarayıcı Eklentisini Kur" Paneli:** Ayarlar > Tarayıcı ve Ağ sekmesine tek tıkla **Eklenti klasörünü aç**, tarayıcı eklenti sayfası kopyalama (Chrome, Edge, Brave, Opera, Firefox), 3 adımlı rehber ve yol kopyalama eklendi.
- **İki Dilli Gizlilik Politikası (`PRIVACY.md`):** Chrome Web Store, Microsoft Edge Add-ons ve Firefox AMO başvuruları için TR/EN gizlilik politikası eklendi.
- **Çift Mağaza Eklenti ZIP ve Sabit Web İndirme Bağlantıları:** CI yayın hattı artık Chromium mağazası için temiz `CrabDL-extension-chromium.zip`, Firefox/evrensel için `CrabDL-extension.zip` ve sürüm bağımsız sabit `CrabDL-setup-x64.exe` paketlerini de üretir.

### Düzeltilenler
- **Eklenti Manifest Temizliği:** Kullanılmayan `http://localhost/*` izni `browser-extension/manifest.json` içinden kaldırıldı ve mağaza uyumlu kısa açıklama düzenlendi.

---

## [0.3.4] - 2026-12-21 (Kaynak Görünür Lisans, TR/EN Yerelleştirilmiş Kurulum Sözleşmesi ve 24 FPS WebP Demo)

### Değiştirilenler ve Eklenenler
- **Kaynak Görünür (Source-Available) Lisans:** Uygulama lisansı [LICENSE](LICENSE) (İngilizce) ve [LICENSE.tr.md](LICENSE.tr.md) (Türkçe) olarak Tüm Hakları Saklıdır / Source-Available modeline güncellendi; üçüncü taraf gömülü araçların (`yt-dlp`, `FFmpeg`) kendi lisansları [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) içinde korundu.
- **Sistem Diline Göre TR/EN Kurulum Sihirbazı Sözleşmesi:** NSIS kurulum şablonu (`src-tauri/nsis/installer.nsi`, `hooks.nsh`, UTF-8 BOM `license-en.txt` / `license-tr.txt`, `turkish-multiuser.nsh`) ile Windows diline göre Türkçe/İngilizce lisans sözleşmesi ve Türkçe "Kurulum Türünü Seçin" (Yalnızca benim için / Program Files) sayfası eklendi; varsayılan yedek dil İngilizce olarak ayarlandı.
- **24 FPS Tam Renkli Animasyonlu WebP Demo:** README içindeki kasan 256 renkli GIF yerine tam renkli, 24 FPS akıcı `docs/assets/crabdl-demo.webp` (1024x608) vitrini eklendi.

---

## [0.3.3] - 2026-12-21 (Görsel Bloklu Adlandırma, İki Dilli SSS, Canlı Rapor Takibi ve Seçilebilir Kurulum)

### Eklenenler
- **Görsel Blok Tabanlı Dosya Adlandırma ve Anlık Önizleme:** Ayarlar > Adlandırma sekmesi kod yazmadan blok ekleme/sıralama/kaldırma, klasör gruplaması, ayraç seçimi, Müzik/Video örnek geçişli canlı önizleme ve açılır gelişmiş şablon kodu ile yenilendi (`src/lib/naming.ts`, `src/components/settings/NamingSettings.tsx`).
- **İki Dilli Sıkça Sorulan Sorular (SSS) Merkezi:** 6 kategori ve 24 maddeden oluşan, Türkçe duyarlı canlı arama ve doğrudan ayar/ekran kısayollarına sahip TR/EN SSS ekranı eklendi (`src/lib/faqData.ts`, `src/components/faq/FaqView.tsx`).
- **Canlı Rapor Takibi, Spam Koruması ve Geliştirici Cevabı:** Özel rapor deposu (`CrabDL-reports`) bağlantısı, 24 saatlik tekrar koruması, 10 dakikalık bekleme süresi, cihaz bazlı şifreli durum senkronu (`/v1/reports/status`) ve Telegram üzerinden geliştirici cevabı ekleme akışı tamamlandı.
- **Küçültünce Tepsiye Gönderme ve Windows Başlangıç (Şema v8):** `minimize_to_tray` ayarı ve pencere küçültme olayı eklendi; yeni kurulumlarda Windows ile tepside başlama ve tepsiye küçültme varsayılan olarak açık gelir.
- **Hız Sınırı Kaydırıcısı ve Seçilebilir NSIS Kurulumu:** Ağ hız sınırı kaydırıcıya dönüştürüldü (`Sınırsız` ile `100 MB/sn`); NSIS kurulum sihirbazı `installMode: "both"` ile hem kullanıcı bazlı hem `Program Files` (tüm kullanıcılar) seçeneği sunar.
- **İngilizce Varsayılan README, Türkçe README ve Canlı Demo GIF:** Kök `README.md` İngilizce varsayılan ve animasyonlu arayüz demosu (`docs/assets/crabdl-demo.gif`) ile yenilendi, yanına `README.tr.md` eklendi.

### Düzeltilenler ve İyileştirilenler
- **Yönetilen `yt-dlp` Güncelleme Çıktısı:** Ham İngilizce `yt-dlp -U` satırları yerine yapılandırılmış durum kodları (`updated`, `up_to_date`, `installed`) ve `i18n` uyumlu Türkçe/İngilizce başarı/hata bildirimleri gösterilir.
- **Başlık Standardı ve Duru Türkçe:** Tüm kapsayıcı başlıkları Başlık Düzenine alındı, "Yeniden oluşturma adımları" ifadesi "Sorunun Oluşma Adımları (İsteğe Bağlı)" olarak düzeltildi, Sistem Tanılaması altına gizlilik şeffaflık bildirimi eklendi ve manuel webhook/repo girişleri kaldırıldı.
- **Hata Bildirimi Öncelik Renkleri:** Düşük (yeşil), Orta (kehribar), Yüksek (turuncu) ve Kritik (kırmızı) öncelik renkleri ile açıklayıcı ipuçları eklendi.

### Testler
- Cargo Test (103 Rust testi) ve Vitest (81 Frontend/Worker testi), 0 TypeScript hatası.

---

## [0.3.2] - 2026-12-21 (Şifreli Hata Raporu Altyapısı, Duyarlı Arayüz ve Eklenti İyileştirmeleri)

### Eklenenler
- **Uçtan Uca Şifreli Hata Raporu İletimi ve Arka Uç:** Hata ve geri bildirim raporları istemcide `ECDH (P-256) + HKDF-SHA256 + AES-256-GCM` ile şifrelenir ve gömülü WebPKI kök sertifikaları (`rustls-tls-webpki-roots`) ile sistem proxy'sini atlayarak doğrudan HTTPS üzerinden iletilir (`src-tauri/src/core/report_crypto.rs`). Sunucu tarafında (`backend/report-worker/`) şifre çözme, ikinci katman PII maskeleme, Cloudflare D1 depolama, otomatik GitHub Issue açma/kapatma ve etkileşimli Telegram yönetim botu eklendi.
- **Kategorize Edilmiş 5 Sekmeli Ayarlar ve Duyarlı Ortalanmış Arayüz:** Masaüstü çalışma alanı sol menüyü koruyarak tüm ekran genişliklerinde yatayda ortalanır; Ayarlar ekranı *Genel, İndirme, Dosya Adlandırma, Tarayıcı ve Köprü, Motor ve Sistem* sekmelerine ayrıldı ve tüm platformlar için ayrı varsayılan video/ses kalitesi kontrolleri eklendi.
- **Settings Şeması v7:** `bug_report_remote_enabled` alanı eklendi; yerleşik şifreli rapor adresi ayar dosyasına açık metin olarak yazılmaz ve eski dahili URL kayıtları `Settings::migrate()` sırasında otomatik temizlenir.

### Düzeltilenler
- **YouTube Watch ve Shorts Canlı Kanal Güncellemesi:** Video veya Shorts geçişlerinde kanal adının eski videoda takılı kalması giderildi; canlı DOM gözlemcisi ile başlık, kanal ve kapak anlık yenilenir.
- **Eklenti Sepet Metinleri ve Küresel Ses Kalitesi:** Video seçiliyken sepette "Müzik" yazması düzeltildi (`Video` / `Parça` / `Ses` / `Öğe` dinamik ayrımı); varsayılan ses kalitesi tüm platformlarda sağ tık menüsü, açılır pencere ve yüzen panelde senkronize çalışır.

### Testler
- Cargo Test (99 Rust testi) ve Vitest (76 Frontend/Worker testi), 0 TypeScript hatası.

---

## [0.3.1] - 2026-12-20 (CrabDL İlk Paketli Windows Setup ve Müzik Akışı Yükseltmesi)

### Eklenenler
- **CrabDL Markası ve Açılış Ekranı:** Uygulama, ikonu, tarayıcı eklentisi ve masaüstü açılış ekranı transparan yengeç maskotu ile **CrabDL** kimliğine taşındı (`crabdl-pair:` eşleştirme kodu, eski `upd-pair:` ile geriye dönük uyumlu).
- **Markalı Windows Setup (NSIS + MSI + Eklenti ZIP):** Türkçe/İngilizce NSIS kurulum sihirbazı (`currentUser` yönetici izinsiz kurulum, `lzma` sıkıştırma, özel CrabDL yan paneli ve üst başlık görselleri), kurumsal MSI paketi, `CrabDL-extension-v0.3.1.zip` ve `SHA256SUMS.txt` GitHub Actions (`Release & Patch Pipeline`) üzerinden otomatik paketlenir.
- **Spotify ve YouTube Music Akıllı Çözümleme:** Spotify parçaları için 2 geçişli temiz sorgu (`ytsearch5:` + süre, `- Topic`/resmi kanal ve varyant puanlaması), YouTube Music sonsuz radyo karışımı (`RDAMVM`, `RDEM`, `RDMM`) koruması, `/browse/MPREb_` ve Spotify `/collection/tracks` (Beğenilen Şarkılar) desteği.
- **Canlı Dinamik Eklenti Takibi ve Sepet İyileştirmeleri:** YouTube Music, Spotify ve YouTube Shorts'ta ilk açılışta (alt çubuk idle/duraklatılmışken) ve parça geçişlerinde kaybolmayan canlı takip; yalnızca aktif listenin parçalarını toplayan sıkı DOM izolasyonu; sepette toplam müzik sayısı, şarkı isimleri, tek tek parça çıkarma, dinamik üst/alt panel yönü ve video/ses için ayrı varsayılan kalite ön ayarları.
- **Anahtarsız tarayıcı eşleştirme:** Eklentide "Uygulamaya bağlan"a tıklayınca uygulamada 6 haneli bir kodla onay penceresi açılır, token kopyalamak gerekmez. Yalnızca eklenti kaynağı (`chrome-extension://`, `moz-extension://`) eşleştirme başlatabilir, her istek kullanıcı onayı ister, 120 saniyede sona erer ve hız sınırlıdır. Köprü yeni kurulumlarda varsayılan olarak açıktır (eski ayar dosyaları etkilenmez). Elle token yapıştırma yedek yol olarak durur.
- **Gizli, yaşa kısıtlı ve üyelere özel videolar için çerez paylaşımı:** Eklenti, `chrome.cookies` ile yalnızca `youtube.com` çerezlerini okuyup yerel köprü üzerinden uygulamaya verir (isteğe bağlı izin, kullanıcı tıklamasıyla). Chrome 127 sonrasında `--cookies-from-browser` uygulama bağlı şifreleme yüzünden çoğu kurulumda çalışmadığı için eklenti yolu kullanılır. Çerezler yalnızca bu bilgisayarda kalır, her indirmeye ayrı kopyayla verilir. Ayarlarda durum ve silme düğmesi bulunur. Çerezler 30 dakikada bir ve indirme öncesi tazelenir. Hesabınızın erişimi olmayan başkasının gizli videosu yine indirilemez.
- **Anlamlı hata mesajları:** yt-dlp hataları kodlanır (gizli, kullanılamıyor, kanal kapatılmış, yaş kısıtı, üyelere özel, bot doğrulaması, bölge, telif, ağ, disk...). Kart ham İngilizce metin yerine yerelleştirilmiş açıklama ve yönlendirme gösterir. Kalıcı hatalar "Hataları dene" sayısına girmez ve toplu denemede atlanır.
- **Erişilemeyen videolar listelenmez:** Playlistte gizli, silinmiş veya hesabı kapatılmış videolar kuyruğa girip hata vermek yerine atlanır ve "N video listelenmedi" notu gösterilir.
- **Gerçek verili boyut tahmini:** Tek videoda gerçek format boyutları, playlistte ilk videonun yoklanan gerçek boyutuyla kalibre edilmiş tablo kullanılır. Ses dönüştürme boyutu bit hızından hesaplanır (WAV dahil). Eski sabit tablo, av01 gibi güncel kodeklerde 2 ila 5 kat şişiyordu.
- **Minimal Yüzen Dock (tarayıcı eklentisi):** Eski geniş kapsül yerine tek bir cam daire. Hover ile açılan işlem çubuğu (hemen indir, biçim, sepet), etkin indirmede ilerleme halkası ve sayaç, kenara yapışan sürükleme, bırakınca yumuşak kayma, boştayken soluklaşma.
- **Biçim hatırlama:** Seçilen biçim `upd_widget_prefs_v2` içinde saklanır; müzik sayfalarında video biçimi MP3'e düşer.
- **Küçük resim üzerinde "sepete ekle":** YouTube listelerinde video küçük resmine gelince çıkan `+` düğmesi, popup ayarlarından kapatılabilir (`showThumbnailButtons`).
- **Dock içinde sepet ve çoklu kuyruk:** `BRIDGE_BATCH_DOWNLOAD` ile sepeti toplu indirme, en fazla 3 etkin görevin canlı kontrolü.
- **Çift dil:** Dock metinleri `tr` ve `en` sözlüğünden gelir (`shared/widget-core.js`).
- **Açık/koyu yüzey:** YouTube sayfa temasına (`html[dark]`) göre otomatik uyum.

- **Esnek dosya adlandırma:** `{index} - {artist} - {track}`, `{playlist}/{index} - {title}` gibi şablonlar. 16 alan (`title artist track channel playlist index total id quality type source date year month day duration`), yedek alan (`artist|channel`), biçimler (`upper lower title snake kebab nospace ascii` ve karakter sınırı), `{index:3}` sıfır dolgusu. Tekil indirme ve playlist öğesi için ayrı şablon, 10 hazır şablon, ayarlarda Rust motoruyla canlı önizleme.
- **Akıllı adlandırma kuralları:** Sıra numarası seçime değil listenin tamamına göre verilir. "Sanatçı - Şarkı" başlıktan veya kanal adından çıkarılır ("- Topic", "VEVO", "(Official Video)" temizlenir). Spotify'da sanatçı kanal alanından gelir. Boş alanların bıraktığı ayraçlar otomatik silinir. Aynı klasörde aynı ad çıkarsa `[1080p]` veya `(2)` eklenir. Yol uzunluğu Windows sınırına göre kısaltılır.
- **Altyazı geri çekilmesi:** HTTP 429 alınınca görev düşmez. Önce 8 sn bekleyip yeniden dener, sonra yalnızca elle yüklenmiş altyazıya, en sonda altyazısız indirmeye düşer. Kuyrukta "Altyazısız" veya "Kısmi altyazı" rozeti görünür. Bir görev sınıra takılınca diğer görevler ortak soğuma süresine uyar.

- **Windows ile başlatma ve sistem tepsisi:** Ayarlarda "Windows ile başlat", "Tepside başla", "Kapatınca tepside çalışmaya devam et" seçenekleri. Kapat düğmesi pencereyi gizler, indirmeler, eklenti köprüsü ve pano izleme sürer. Tepsi simgesi sol tıkla pencereyi açar, menüden çıkış yapılır, tooltip canlı indirme sayısını gösterir. Tek örnek koruması: uygulamayı ikinci kez açmak yeni süreç yerine var olan pencereyi öne getirir (eski sürümlerde port çakışması yaşatıyordu).
- **RAM tasarrufu:** Pencere gizliyken ve kuyruk boşken 45 sn sonra WebView2 bileşeni bellekten kaldırılır (yaklaşık 150 ile 300 MB). Tarayıcı eklentisinden indirme geldiğinde pencere görünmeden yeniden kurulur ve olaylar sırayla teslim edilir. İndirme, bekleyen, duraklatılmış veya hatalı iş varsa pencere yok edilmez, çünkü kuyruk yalnızca arayüzde yaşar.
- **Hata altyapısı:** `analyze_playlist` artık yapılandırılmış `ApiError` döndürür. Tüm komut çağrıları tek `invoke` sarmalayıcısından geçer, düz metin hatalar (Windows `os error 5/32/112`, ağ, motor) koda çevrilip Türkçe ve İngilizce açıklanır. Yakalanmamış `error` ve `unhandledrejection` olayları ile sessiz `console.error` çağrıları kullanıcıya bildirim (toast) olarak gösterilir ve PII maskeli tanılama günlüğüne yazılır.
- **Çökme kaydı:** Panikler `crash.log` dosyasına yazılır, sonraki açılışta tanılama günlüğüne eklenir. İndirme görevi panik yaparsa kart sonsuza dek "indiriliyor" kalmaz, hataya düşer.
- **Arayüz ikonları:** Ayar anahtarlarına ikon kutuları, yeni "Sistem ve başlangıç" bölümü.

### Düzeltilenler
- **Türkçe başlıklarda `[Errno 22] Invalid argument`:** Windows'ta borulu yt-dlp çıktısı ANSI kod sayfasıyla (cp1254) gelir ve "Ü" gibi harfler geçersiz UTF-8 olur. Satır okuyucu hata verip döngüyü bitirince boru kapanır, yt-dlp de yazarken `Errno 22` ile ölürdü. Artık `--encoding utf-8` zorlanır ve stdout/stderr okuyucuları kayıplı UTF-8 ile okur, geçersiz bir bayt asla okumayı durdurmaz. Analiz (`-J`) çıktısı da UTF-8 olur.
- **İlerleme %0'da kalıyordu:** yt-dlp `--print` kullanılınca sessiz moda geçip ilerleme satırlarını yazmıyordu. Komuta `--progress` eklendi. Sessiz mod "Destination" satırlarını da gizlediğinden iptalde `.part` temizliği şablondan türetilen ön ekle yapılır.
- **İlerleme çubuğu tamamlanıp sıfırlanıyordu:** Video ve ses akışları ayrı indirilir ve her biri %0'dan %100'e gider. `ProgressTracker` akışları (beklenen boyutlarıyla) tek ve geri gitmeyen bir genel yüzdede birleştirir, kalan süre tüm akışları kapsar, birleştirme aşaması için %99'da durur.
- **Tarayıcı dock'u yanıp sönüyordu:** Her ilerleme tikinde ağaç `innerHTML` ile baştan kurulduğundan panelin açılış animasyonu ve halka geçişi yeniden başlıyordu. Çizim artık düğümleri yerinde günceller (`patchChildren`), odak ve eşleştirme kutusu metni doğal olarak korunur.
- **`HTTP Error 429` ile altyazı hatası:** yt-dlp altyazıyı videodan önce indirdiği için tek bir 429 tüm görevi düşürüyordu.
- **`%` içeren başlıklar:** "100% Saf" gibi başlıklar yt-dlp çıktı şablonunu bozuyordu, artık `%%` olarak kaçışlanır.
- **Aynı başlıklı iki video** sessizce tek dosyaya yazılıp atlanıyordu. Artık ayrı adlandırılır.
- `--sub-langs all` gibi girdiler 5 dille sınırlanır ve doğrulanır, `--sleep-subtitles 2` eklendi.

### Değiştirilenler
- Playlist alt klasörünü artık arka uç belirler (şablonda `{playlist}` varsa tekrar eklenmez). Varsayılan şablonlar `{title}` olduğundan mevcut kullanıcıların dosya adları değişmez.
- Dock saf yardımcıları `browser-extension/shared/widget-core.js` içine taşındı ve Vitest ile test edildi (+11 test).
- Yeniden çizim artık HTML değişmediyse atlanır; eşleştirme kutusuna yazılan metin ve odak yenilemelerde korunur.
- Fare tıklamasından sonra çubuk açık kalmaz (`:focus-within` yerine `:focus-visible`).

### Testler
- Rust 93 (+51: adlandırma motoru, altyazı merdiveni, ayar göçü, ilerleme izleyici, hata sınıflandırma ve `ApiError`, çerez deposu, eşleştirme, tepsi/RAM tasarrufu kuyruk kuralı) ve Vitest 66 (+25: hata normalleştirme dahil).

---

## [0.3.1] - 2026-12-14 (Yayın Hazırlığı ve Güvenlik Yaması)

### Eklenenler
- **Yönetilen Motor Dizini ve Kendini Onaran Kurulum:** `yt-dlp` ve FFmpeg için yazılabilir `%LOCALAPPDATA%` dizini; eksik veya bozuk motor resmi kaynaktan otomatik kurulur (`commands/engine.rs`).
- **Arayüz:** Yenilenen ikon seti, tıklanabilir biçim rozetleri, tema anahtarı ve canlı ekran görüntüleri.
- **`LICENSE` (MIT) ve `THIRD_PARTY_NOTICES.md`:** Gömülü yt-dlp (Unlicense) ve FFmpeg (GPL v3) bildirimleri kurulum paketine kaynak olarak eklenir (`bundle.resources`).
- **Sürüm betiği:** `bump-version.ps1` artık kenar çubuğu ve Hata Bildirimi ekranındaki sürüm etiketlerini de günceller.

### Değiştirilenler
- **Güncelleyici sıkılaştırıldı:** `download_and_verify_update` yalnızca `https://` adresini ve 64 haneli geçerli SHA-256 değerini kabul eder; hash yoksa indirme başlamaz (`validate_update_request`).
- **Tauri güvenlik ayarları:** `csp` tanımlandı (`null` kaldırıldı), `assetProtocol.scope` `["**"]` yerine boş bırakıldı. Kırpıcı önizlemesi, kullanıcının seçtiği tek dosyayı `probe_media` içinde çalışma anında izin listesine ekler.
- **Yetenekler:** Arayüz tarafından kullanılmayan `fs:default` izni kaldırıldı.
- **Yayın hattı:** `release.yml` indirilen `yt-dlp.exe` ve FFmpeg arşivinin SHA-256 değerini resmi sağlama toplamlarıyla doğrular.
- **Meta veriler:** `Cargo.toml` yazar ve lisans alanları, `tauri.conf.json` `$schema` adresi düzeltildi.

### Düzeltilenler
- `bump-version.ps1`, Windows PowerShell 5.1 üzerinde UTF-8 dosyalarını bozuyordu (Türkçe karakterler ve BOM). Tüm okuma/yazma işlemleri BOM'suz UTF-8 ile yapılır.

### Testler
- Toplam **72 otomatik test** hedefi korunur: Rust birim testleri 42 (yeni: `rejects_unverifiable_or_insecure_update_requests`) + Vitest 30.

---

## [0.3.0] - 2026-12-12 (Faz 2 Tamamlandı)

### Eklenenler
- **CI/CD ve Yama Dağıtım Hattı:** `.github/workflows/ci.yml` kalite kapısı, `.github/workflows/release.yml` otomatik Windows derleme + SHA-256 + `version.json` yayın hattı, `scripts/bump-version.ps1` ve `scripts/generate-manifest.ps1`.
- **Uygulama İçi SHA-256 Doğrulamalı Güncelleyici:** `download_and_verify_update` komutu, akışlı indirme ilerlemesi (`update-download-progress`) ve bütünlük uyuşmazlığında otomatik dosya silme.
- **MV3 Tarayıcı Eklentisi (`browser-extension/`):** Shadow DOM izoleli sürüklenebilir yüzen kapsül, YouTube/YT Music/Spotify dinamik temaları, 4 sekmeli komuta merkezi (Bu Sayfa, Kuyruk, Sepet, Ayarlar), çoklu sayfa indirme sepeti, evrensel sağ tık menüsü, klavye kısayolları (`Alt+Shift+D`, `Alt+Shift+B`) ve 1-tık eşleştirme (`upd-pair:...`).
- **Loopback Köprü v2 (`src-tauri/src/bridge/mod.rs`):** `127.0.0.1` üzerinde `X-Bridge-Token` doğrulamalı `/health`, `/status`, `/analyze`, `/download`, `/download-batch`, `/task/*`, `/focus` uçları ve canlı görev anlık görüntü senkronu.
- **Kalıcı İndirme Geçmişi (`history.json`):** `commands/history.rs`, `historyStore.ts` ve `HistoryView.tsx` (500 kayıt, arama, tip filtresi, dosya varlık kontrolü, tekrar indir/kırp).
- **Canlı Kırpıcı Önizleme:** Tauri `assetProtocol` + `convertFileSrc` ile yerleşik video/ses oynatıcı ve anlık Başlangıç/Bitiş (Set IN/OUT) işaretleme.
- **Gelişmiş Ağ ve Medya Seçenekleri:** Hız sınırı (`--limit-rate`), HTTP/SOCKS5 proxy, video altyazı gömme (`--write-subs --embed-subs`) ve kuyruk toplam hız göstergesi.
- **Hata Bildirimi ve Anonim Sistem Tanılaması:** `core/diagnostics.rs` (PII maskeleme + 60 kayıtlı olay tamponu), `commands/bug_report.rs` (Webhook/Discord API, yerel JSON paketi, `.md`/`.json` dışa aktarma, GitHub Issue bağlantısı) ve `BugReportView.tsx`.
- **Belgeler:** `docs/ARCHITECTURE.md`, `docs/PHASES_AND_ROADMAP.md`, `docs/CHANGELOG.md`.

### Değiştirilenler
- **Arayüz Yenilemesi:** Klasik mor gradyan/bulanık cam tasarım kaldırılıp Kobalt/Grafit masaüstü tasarım sistemine, `Plus Jakarta Sans` + `JetBrains Mono` (`tabular-nums`) tipografisine geçildi.
- **Duru Türkçe (`src/lib/i18n.ts`):** Tüm Türkçe metinler sadeleştirildi ve uzun tire (`—`, `–`) kullanımı Vitest testiyle kalıcı olarak yasaklandı.
- **Ayarlar Şeması:** `Settings` şeması geriye dönük uyumlu biçimde `v4` sürümüne yükseltildi.

### Testler
- Toplam **60/60 otomatik test** (36 Rust birim testi + 24 Vitest testi), 0 TypeScript hatası, 0 Rust uyarısı.

---

## [0.2.0] - 2026-12-12 (Faz 1 Tamamlandı)

### Eklenenler
- Saf Rust çekirdek modülleri (`core/binaries.rs`, `core/sanitizer.rs`, `core/spotify.rs`, `core/ytdlp.rs`) ve `tauri.conf.json` `externalBin` gömülü `yt-dlp` + `ffmpeg` yapılandırması.
- API anahtarsız Spotify `track`/`album`/`playlist` çözümleme ve YouTube eşleştirme.
- FFmpeg tabanlı Medya Kırpıcı (`probe_media`, `trim_media`, `cancel_trim`, GIF dışa aktarma).
- Arka plan Pano İzleyici (`clipboard/monitor.rs`) ve `ClipboardToast`.
- Çift katmanlı güncelleme altyapısı (`yt-dlp -U` + SemVer manifest kontrolü) ve Sistem Teşhisi ekranı.
- Otomatik sürüm doğrulama betiği (`scripts/release-check.ps1`).

### Düzeltilenler
- Duraklatılan indirmelerin devam ettirilememesi (`resume` hatası) ve gecikmeli progress/error yarış durumu.
- İptal edilen indirmelerin `.part`/`.ytdl` dosyalarının yanlış dizinde aranması.
- Windows'ta siyah konsol penceresi açılması (`CREATE_NO_WINDOW` eklendi).
- Aydınlık/Karanlık/Sistem tema geçişinin uygulanmaması.
- SponsorBlock ayarının backend'e aktarılmaması, `download-complete` dosya yolunun boş gelmesi ve `useTrimmer.ts` içindeki `@ts-nocheck`.

### Testler
- 38 otomatik test (24 Rust + 14 Vitest).

---

## [0.1.0] - 2026-03-17 (Faz 0)
- Tauri v2 + React + Tailwind başlangıç iskeleti, temel YouTube tekil/playlist listeleme, kuyruk ve Python sidecar taslağı (`master.md`).
