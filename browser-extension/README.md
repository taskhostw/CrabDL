# CrabDL Tarayıcı Eklentisi (MV3)

YouTube, YouTube Music ve Spotify için Shadow DOM izoleli, modern ve çift yönlü tarayıcı eklentisi.

## Öne Çıkan Özellikler
- **Minimal Yüzen Dock:** Tek bir 44 piksellik cam daire olarak durur; üzerine gelince `Hemen indir`, biçim seçici ve `Sepete ekle` çubuğu açılır. Etkin indirme varsa daire ilerleme halkasına dönüşür ve kaç indirme olduğunu gösterir. Sürükleyip bırakınca en yakın kenara yapışır, konumunu hatırlar, boştayken hafifçe soluklaşır. YouTube, YouTube Music ve Spotify vurgu renklerini ve YouTube'un açık/koyu temasını izler, tam ekranda gizlenir.
- **Hatırlanan Biçim:** Son seçtiğiniz biçim (4K, 1080p, 720p, MP3, M4A, WAV) sonraki sayfalarda da önde gelir; müzik sayfalarında video biçimi seçiliyse otomatik MP3'e düşer.
- **Küçük Resim Üzerinde Sepete Ekle:** YouTube liste, arama, kanal ve öneri sayfalarında video küçük resmine gelince çıkan `+` düğmesiyle, videoyu açmadan sepete ekleyin. Ayarlardan kapatılabilir.
- **Dock İçinde Sepet ve Kuyruk:** Sepeti tek tıkla toplu indirin veya temizleyin; etkin indirmelerin (en fazla 3) yüzde, hız ve Duraklat / Devam / İptal / Tekrar dene / Klasörde göster işlemlerini sayfadan ayrılmadan yönetin.
- **Klavye ve Erişilebilirlik:** `Esc` veya dışarı tıklama paneli kapatır, Tab ile dock'a odaklanınca çubuk açılır, tüm düğmelerin etiketi vardır, `prefers-reduced-motion` desteklenir.
- **Türkçe ve İngilizce:** Dock, eklenti ayarındaki dili kullanır.
- **Odak Çalmadan Anında İndirme:** Sayfa içinden 4K/1080p/720p MP4/MKV/WebM veya MP3 320K/M4A/WAV seçip SponsorBlock & Altyazı bayraklarıyla arka planda tek tıkla başlatır.
- **Akıllı Video / Playlist Kapsam Geçişi:** Bir playlist içindeki videoyu izlerken *Sadece Bu Video* ↔ *Tüm Playlist* geçişi sunar.
- **Çoklu Sayfa İndirme Sepeti (Batch Basket):** Farklı sekmelerde gezerken beğendiğiniz içerikleri `+` veya `Alt+Shift+B` ile sepette toplayıp tek seferde (opsiyonel klasör adıyla) toplu indirebilirsiniz.
- **Canlı Çift Yönlü Kuyruk Kontrolü:** Aktif indirmelerin yüzdesini, hızını ve ETA'sını tarayıcı içinden izleyin; **Duraklat / Devam Ettir / İptal / Klasörde Göster** aksiyonlarını pencere değiştirmeden yönetin.
- **Evrensel Sağ Tık Menüsü & Kısayollar:** Herhangi bir web sitesindeki YouTube/Spotify linkine sağ tıklayın veya `Alt+Shift+D` / `Alt+Shift+B` kullanın.
- **Güvenli Loopback Mimari:** Yalnızca `127.0.0.1` üzerinde, kodla onaylanan anahtarsız eşleştirme ve `X-Bridge-Token` doğrulamasıyla haberleşir; tüm HTTP istekleri Service Worker üzerinden geçerek Mixed-Content / CORS engellerini ortadan kaldırır.

## Kurulum

### Chrome Web Store (Önerilen: Chrome / Edge / Brave / Opera / Vivaldi)
1. [CrabDL Chrome Web Store](https://chromewebstore.google.com/detail/crabdl/gjhidljncfmnhgbpihjbdedhckpndaep) sayfasını açın.
2. **Chrome'a Ekle** düğmesine tıklayın ve kurulumu onaylayın.

### Manuel / Çevrimdışı Kurulum (Chromium)
1. CrabDL uygulamasında **Ayarlar > Tarayıcı ve Ağ > Eklenti klasörünü aç** düğmesine tıklayın (veya bu deponun `browser-extension` klasörünü kullanın).
2. Tarayıcı adres çubuğuna `chrome://extensions` (Edge için `edge://extensions`) yazın.
3. Sağ üstten **Geliştirici Modu (Developer Mode)** seçeneğini açın.
4. **Paketlenmemiş öğe yükle (Load unpacked)** butonuna tıklayın ve açılan eklenti klasörünü seçin.

### Firefox (121+)
1. Adres çubuğuna `about:debugging#/runtime/this-firefox` yazın.
2. **Geçici Eklenti Yükle (Load Temporary Add-on)** ile `browser-extension/manifest.json` dosyasını seçin.

## 1-Tık Eşleştirme
1. Masaüstü uygulamasında **Ayarlar → Tarayıcı Eklentisi Köprüsü** bölümünden **Yerel Loopback Köprüsünü Aç** anahtarını etkinleştirin.
2. **Eşleştirme Kodunu Kopyala** butonuna tıklayın.
3. Tarayıcı eklentisi penceresinde **Ayarlar → 1-Tık Hızlı Eşleştirme** kutusuna yapıştırıp **Eşleştir ve Bağlan**'a basın.
