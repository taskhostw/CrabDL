# Proje Tanımı: Ultimate Playlist Downloader (Tauri + React + Python)

Sen kıdemli bir Full-Stack ve Masaüstü Uygulama Geliştiricisisin. Amacımız; kullanıcıların YouTube ve Spotify oynatma listelerini detaylı seçeneklerle, yüksek hızda ve modern bir kullanıcı arayüzü ile indirebilecekleri, ultra hafif bir masaüstü uygulaması geliştirmek.

Şu an kod yazmaya başlama. Önce aşağıdaki gereksinimleri, mimariyi ve metodolojiyi analiz et. Onayladıktan sonra projeyi modüllere bölerek adım adım ilerleyeceğiz.

## 1. Temel Özellikler
* **Çoklu Platform Desteği:** * YouTube (Tekil video ve Oynatma Listeleri).
  * Spotify Playlist Desteği (Spotify API'den metadata çekilip, YouTube üzerinden en yüksek kaliteli eşleşmeyi bularak indirme ve metadata/kapak fotoğrafı gömme işlemi).
* **Seçici İndirme ve Format:**
  * Listeden istenilen videoları seçebilme (Cherry-picking).
  * Video (MP4, MKV, WebM) ve Ses (MP3, M4A, WAV) formatları.
  * İstenilen çözünürlük (4K, 1080p vb.) ve ses kalitesi (320kbps vb.) seçimi.
* **Eşzamanlı İndirme:** İndirme hızını maksimize etmek için paralel indirme (1-10 arası görev sınırı).

## 2. "Killer" (Fark Yaratan) Özellikler
* **SponsorBlock Entegrasyonu:** `yt-dlp`'nin SponsorBlock özelliği kullanılarak videolardaki "sponsorlu içerik, intro, outro" kısımlarının isteğe bağlı olarak otomatik kesilmesi.
* **Audio & Video Trimmer:** İndirme sonrası kullanıcıların (örn: zil sesi yapmak için) ses veya videonun sadece belirli bir saniyesini (başlangıç ve bitiş süresi girerek) `ffmpeg` ile kırpabilmesi. (Video-to-GIF opsiyonel olarak altyapıda hazır bırakılacak).
* **Clipboard Monitor (Pano Takibi):** Uygulama açıkken panoya bir YouTube veya Spotify linki kopyalandığında, uygulamanın bunu algılayıp "Panodaki listeyi analiz edeyim mi?" diye sorması (Kapatılabilir bir ayar olmalıdır).
* **Gelecek Planı (Faz 2):** Mimari, ileride bir "Tarayıcı Eklentisi" (Browser Extension) ile haberleşebilecek şekilde (basit bir yerel port dinleme) tasarlanmalıdır.

## 3. Güncelleme Mekanizması (Çift Aşamalı)
* **Backend (Motor) Güncellemesi:** Uygulama her açıldığında arka planda sessizce `yt-dlp --update` komutunu çalıştırarak YouTube'un altyapı değişikliklerine anında adapte olmalıdır.
* **Frontend (Arayüz) Güncellemesi:** GitHub Releases üzerinden `version.json` kontrolü yapılmalı. Yeni sürüm varsa kullanıcıya zarif bir bildirimle indirme linki (veya otomatik güncelleme onayı) sunulmalıdır.

## 4. Teknoloji Yığını (Tech Stack)
* **Core Engine:** `yt-dlp` (İndirme) ve `ffmpeg` (Kırpma, dönüştürme ve birleştirme işlemleri için).
* **Desktop Framework:** `Tauri` (Rust). Electron yerine seçilmiştir; minimum RAM tüketimi ve çok küçük dosya boyutu hedeflenmektedir.
* **Frontend:** `React` (TypeScript), `Tailwind CSS`.
* **UI Framework:** `Shadcn UI` (Modern, karanlık/aydınlık tema destekli, minimalist ve akıcı). Varsayılan tema: Dark Mode.
* **Backend İletişimi:** Tauri'nin `Command` yapısı (Rust) veya arka planda paketlenmiş hafif bir `Python/FastAPI` sidecar (yan süreç) kullanılacaktır. Hangisinin daha efektif olacağı ilk aşamada değerlendirilecektir.

## 5. Mimari Prensipler
* **Bağımlılık Yok (Zero-Dependency):** Kullanıcının bilgisayarına Python veya FFmpeg kurması gerekmemelidir. İlgili tüm motorlar (yt-dlp.exe, ffmpeg.exe) uygulamanın içine gömülü (bundled) olarak gelmelidir.
* **Asenkron ve Non-Blocking:** İndirme veya kırpma işlemleri arayüzü asla dondurmamalıdır. Progress barlar (yüzde, hız, ETA) gerçek zamanlı akmalıdır.
* **Modülerlik:** Her özellik (Örn: Spotify Service, YouTube Service, Trimmer Service) izole modüller halinde yazılmalıdır.

## İlk Görev
Lütfen yukarıdaki mimariyi okuyup anladığını onayla. Onayladıktan sonra bana projenin **Klasör Yapısını (Folder Structure)** sun ve Backend ile Frontend arasındaki haberleşme (Event / Command) stratejisini detaylandır.