import type { SettingsTab, ViewType } from "@/store/appStore";

export type FaqCategoryId =
  | "getting_started"
  | "downloads"
  | "extension"
  | "cookies"
  | "tools_system"
  | "privacy_troubleshoot";

export interface FaqActionLink {
  kind: "view" | "settings_tab";
  view?: ViewType;
  settingsTab?: SettingsTab;
  label: { tr: string; en: string };
}

export interface FaqItem {
  id: string;
  category: FaqCategoryId;
  question: { tr: string; en: string };
  answer: { tr: string; en: string };
  tags: string[];
  action?: FaqActionLink;
}

export interface FaqCategoryMeta {
  id: FaqCategoryId;
  label: { tr: string; en: string };
  shortLabel: { tr: string; en: string };
  accentClass: string;
  badgeClass: string;
}

export const FAQ_CATEGORIES: FaqCategoryMeta[] = [
  {
    id: "getting_started",
    label: { tr: "Başlangıç ve Kurulum", en: "Getting Started & Setup" },
    shortLabel: { tr: "Başlangıç", en: "Setup" },
    accentClass: "text-sky-600 dark:text-sky-400",
    badgeClass: "border-sky-500/30 bg-sky-500/12 text-sky-600 dark:text-sky-400",
  },
  {
    id: "downloads",
    label: { tr: "İndirme, Kalite ve Spotify", en: "Downloads, Quality & Spotify" },
    shortLabel: { tr: "İndirme", en: "Downloads" },
    accentClass: "text-primary",
    badgeClass: "border-primary/30 bg-primary/12 text-primary",
  },
  {
    id: "extension",
    label: { tr: "Tarayıcı Eklentisi ve Köprü", en: "Browser Extension & Bridge" },
    shortLabel: { tr: "Eklenti", en: "Extension" },
    accentClass: "text-violet-600 dark:text-violet-400",
    badgeClass: "border-violet-500/30 bg-violet-500/12 text-violet-600 dark:text-violet-400",
  },
  {
    id: "cookies",
    label: { tr: "Gizli Videolar ve Çerezler", en: "Private Videos & Cookies" },
    shortLabel: { tr: "Çerezler", en: "Cookies" },
    accentClass: "text-amber-600 dark:text-amber-400",
    badgeClass: "border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400",
  },
  {
    id: "tools_system",
    label: { tr: "Adlandırma, Kırpıcı ve Sistem", en: "Naming, Trimmer & System" },
    shortLabel: { tr: "Araçlar ve Sistem", en: "Tools & System" },
    accentClass: "text-emerald-600 dark:text-emerald-400",
    badgeClass: "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  },
  {
    id: "privacy_troubleshoot",
    label: { tr: "Gizlilik, Raporlama ve Sorun Giderme", en: "Privacy, Reports & Troubleshooting" },
    shortLabel: { tr: "Sorun Giderme", en: "Troubleshooting" },
    accentClass: "text-rose-600 dark:text-rose-400",
    badgeClass: "border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-400",
  },
];

export const FAQ_ITEMS: FaqItem[] = [
  // ========================
  // 1. Başlangıç ve Kurulum
  // ========================
  {
    id: "what-is-crabdl",
    category: "getting_started",
    question: {
      tr: "CrabDL nedir ve hangi platformları destekler?",
      en: "What is CrabDL and which platforms does it support?",
    },
    answer: {
      tr: "CrabDL; YouTube (tekil video, Shorts, oynatma listesi), YouTube Music (şarkı, albüm, çalma listesi) ve Spotify (parça, albüm, herkese açık listeler ve tarayıcı eklentisiyle Beğenilen Şarkılar) içeriklerini yüksek hızda indirebilen yerel bir masaüstü uygulamasıdır. Ek olarak dahili medya kırpıcı (video/ses kesme ve GIF dışa aktarma), kalıcı indirme geçmişi, esnek dosya adlandırma şablonları ve Chrome/Edge/Brave/Opera/Firefox uyumlu tarayıcı eklentisi sunar.",
      en: "CrabDL is a native desktop media downloader supporting YouTube (videos, Shorts, playlists), YouTube Music (tracks, albums, playlists), and Spotify (tracks, albums, public playlists, plus Liked Songs via the browser extension). It also includes a built-in media trimmer (lossless cut, format conversion, GIF export), persistent download history, flexible filename templates, and a companion extension for Chrome, Edge, Brave, Opera, and Firefox.",
    },
    tags: ["youtube", "spotify", "yt music", "shorts", "platform", "destek"],
  },
  {
    id: "zero-dependency-engines",
    category: "getting_started",
    question: {
      tr: "Bilgisayarımda yt-dlp veya FFmpeg kurulu olması gerekir mi?",
      en: "Do I need to install yt-dlp or FFmpeg separately on my computer?",
    },
    answer: {
      tr: "Hayır. CrabDL kurulum paketi resmi yt-dlp ve FFmpeg motorlarını doğrudan gömülü olarak içerir ve sıfır kurulumla çalışır. Herhangi bir nedenle motor dosyaları eksik veya bozuk görünürse, üstteki uyarı şeridinden ya da Ayarlar > Motor ve Sistem sekmesinden tek tıkla resmi kaynaklardan SHA-256 doğrulamalı otomatik kurulum ve onarım yapabilirsiniz.",
      en: "No. The CrabDL installer bundles official yt-dlp and FFmpeg binaries out of the box so it works immediately on a fresh PC. If an engine binary is ever missing or damaged, you can click one button in the top health banner or under Settings > Engine & System to download and verify official builds with SHA-256 automatically.",
    },
    tags: ["yt-dlp", "ffmpeg", "kurulum", "setup", "motor", "onar"],
    action: {
      kind: "settings_tab",
      settingsTab: "system",
      label: { tr: "Motor ve Sistem ayarlarına git", en: "Open Engine & System settings" },
    },
  },
  {
    id: "windows-smartscreen",
    category: "getting_started",
    question: {
      tr: "Windows kurulumunda SmartScreen uyarısı görürsem ne yapmalıyım?",
      en: "What should I do if Windows SmartScreen shows a warning during setup?",
    },
    answer: {
      tr: "Ticari kod imzalama sertifikası bulunmayan bağımsız uygulamalarda Windows SmartScreen ilk sürümlerde uyarı gösterebilir. CrabDL kurulum paketleri doğrudan GitHub Actions üzerinde kaynak koddan derlenir ve gömülü motorlar resmi SHA-256 özetleriyle doğrulanır. Uyarı penceresinde 'Ek bilgi' ardından 'Yine de çalıştır' seçerek kurulumu tamamlayabilir, isterseniz dosya bütünlüğünü sürüm sayfasındaki SHA256SUMS.txt ile kendiniz kontrol edebilirsiniz.",
      en: "Windows SmartScreen may display an unrecognized app notice for independent apps that do not carry a commercial code-signing certificate. CrabDL installers are built directly from source on GitHub Actions, and bundled binaries are verified against official SHA-256 checksums. Click 'More info' and then 'Run anyway' to proceed, and optionally verify the installer against SHA256SUMS.txt on the release page.",
    },
    tags: ["smartscreen", "windows", "guvenlik", "kurulum", "sha256", "virus"],
  },
  {
    id: "how-updates-work",
    category: "getting_started",
    question: {
      tr: "CrabDL uygulaması ve indirme motoru nasıl güncellenir?",
      en: "How do CrabDL and the download engine stay up to date?",
    },
    answer: {
      tr: "CrabDL iki katmanlı bir güncelleme sistemine sahiptir: 1) İndirme motoru (yt-dlp) açılışta arka planda sessizce kendini günceller veya Ayarlar > Motor ve Sistem altından tek tıkla yenilenebilir; böylece YouTube değişikliklerinde uygulama güncellemesi beklemeniz gerekmez. FFmpeg ise büyük boyutlu ve kararlı bir bileşen olduğundan yeni CrabDL sürümleriyle birlikte güncellenir ya da 'Motorları onar veya yeniden kur' düğmesiyle resmi kaynaktan yenilenebilir. 2) Yeni bir CrabDL sürümü çıktığında üstte güncelleme şeridi görünür; indirme yalnızca HTTPS üzerinden yapılır ve SHA-256 doğrulamasından geçmeden kurulum açılmaz. Mevcut ayarlarınız ve geçmişiniz korunur.",
      en: "CrabDL uses a two-layer update architecture: 1) The download engine (yt-dlp) auto-updates silently on launch or on demand under Settings > Engine & System, keeping downloads working whenever sites change. FFmpeg is bundled with app updates and can also be refreshed anytime via 'Repair or reinstall engines' with SHA-256 verification. 2) When a new CrabDL app version is available, a banner appears at the top; installers download strictly over HTTPS and must pass 64-hex SHA-256 verification. Upgrading preserves your settings and download history automatically.",
    },
    tags: ["guncelleme", "update", "yt-dlp", "yama", "patch", "sha256"],
    action: {
      kind: "settings_tab",
      settingsTab: "system",
      label: { tr: "Güncelleme ayarlarına git", en: "Open Update settings" },
    },
  },

  // ========================
  // 2. İndirme, Kalite ve Spotify
  // ========================
  {
    id: "spotify-how-it-works",
    category: "downloads",
    question: {
      tr: "Spotify indirmeleri nasıl çalışır? Spotify API anahtarı gerekir mi?",
      en: "How do Spotify downloads work? Do I need a Spotify API key?",
    },
    answer: {
      tr: "Herhangi bir Spotify API anahtarı veya geliştirici hesabı gerekmez. Parça, albüm veya herkese açık oynatma listesi bağlantısını yapıştırdığınızda CrabDL parça başlığı, sanatçı, süre ve kapak görselini çözer; ardından iki aşamalı akıllı eşleştirici ile resmi sanatçı ('- Topic' / orijinal sürüm) ve süre uyumuna göre en doğru yüksek kaliteli ses kaynağını bularak MP3/M4A/WAV olarak indirir, ID3 etiketlerini ve kapak fotoğrafını dosyaya gömer. Kendi 'Beğenilen Şarkılar' veya özel listeleriniz için tarayıcı eklentisini Spotify Web Player üzerinde kullanabilirsiniz.",
      en: "No Spotify API key or developer account is needed. When you paste a track, album, or public playlist link, CrabDL extracts track titles, artists, durations, and cover art, then uses a two-pass smart matcher (preferring official '- Topic' audio and exact duration matches over slowed/remixed uploads) to download clean MP3/M4A/WAV audio with embedded tags and cover art. For your personal Liked Songs or private playlists, use the browser extension directly on Spotify Web Player.",
    },
    tags: ["spotify", "api", "mp3", "m4a", "wav", "begenilen", "liked songs", "kapak"],
  },
  {
    id: "yt-music-playlist-isolation",
    category: "downloads",
    question: {
      tr: "YouTube Music'te liste indirirken önerilen şarkılar neden karışmıyor?",
      en: "Why does YouTube Music download only my open playlist without mixing recommendations?",
    },
    answer: {
      tr: "CrabDL, gerçek oynatma listesi ve albüm sayfaları ile sonsuz otomatik radyo karışımlarını (RDAMVM, RDEM, RDMM gibi) birbirinden ayırır. Tarayıcı eklentisi de yalnızca o an açık olan oynatma listesinin veya albümün DOM alanından parça toplar; sağdaki 'Sıradaki' kuyruğunu veya ana sayfa önerilerini listeye karıştırmaz. Bir şarkı çalarken ya da alt oynatıcıda beklerken (idle) mevcut parçayı tek tıkla indirebilirsiniz.",
      en: "CrabDL distinguishes real playlists and albums from infinite auto-generated radio mixes (such as RDAMVM, RDEM, RDMM). The browser extension strictly scopes collection to the active playlist or album container rather than scraping the up-next queue or homepage recommendations. You can also download the currently loaded track from the bottom player bar even while paused or idle.",
    },
    tags: ["youtube music", "yt music", "playlist", "radyo", "mix", "liste"],
  },
  {
    id: "pause-resume-cancel",
    category: "downloads",
    question: {
      tr: "Duraklat, Devam Ettir ve İptal arasında ne fark var? Yarım dosyalar temizlenir mi?",
      en: "How do Pause, Resume, and Cancel behave? Are partial files cleaned up?",
    },
    answer: {
      tr: "Duraklat seçildiğinde indirme süreci güvenle durdurulur ama indirilen kısım (.part dosyası) diskte saklanır; Devam Ettir dediğinizde yt-dlp kaldığı bayttan (--continue) indirmeyi sürdürür. İptal seçildiğinde ise işlem tamamen sonlandırılır ve yarım kalan .part, .ytdl ile geçici parça dosyaları klasörünüzden otomatik olarak temizlenir.",
      en: "Pausing stops the active process while preserving the downloaded .part file on disk so Resume picks up right where it left off (--continue). Cancelling terminates the process tree and automatically removes leftover .part, .ytdl, and temporary fragment files from your output folder.",
    },
    tags: ["duraklat", "pause", "resume", "iptal", "cancel", "part", "kuyruk"],
  },
  {
    id: "concurrency-speed-proxy",
    category: "downloads",
    question: {
      tr: "Aynı anda kaç indirme yapabilirim? Hız sınırı veya proxy tanımlayabilir miyim?",
      en: "How many concurrent downloads can run? Can I set a speed limit or proxy?",
    },
    answer: {
      tr: "Ayarlar > İndirme sekmesinden aynı anda çalışacak görev sayısını 1 ile 10 arasında belirleyebilirsiniz; bir indirme tamamlandığında sıradaki görev otomatik başlar. İnternet bant genişliğinizi korumak için Ayarlar > Tarayıcı ve Ağ sekmesindeki hız sınırı kaydırıcısını (Sınırsız ile 100 MB/sn arası) ve HTTP/HTTPS/SOCKS5 proxy adresini kullanabilirsiniz.",
      en: "You can configure 1 to 10 simultaneous downloads under Settings > Downloads; as soon as a task finishes, the next queued item starts automatically. Under Settings > Browser & Network, you can drag the speed limit slider (Unlimited up to 100 MB/s) and optionally set an HTTP/HTTPS/SOCKS5 proxy address.",
    },
    tags: ["eszamanli", "concurrent", "hiz siniri", "rate limit", "proxy", "socks5"],
    action: {
      kind: "settings_tab",
      settingsTab: "downloads",
      label: { tr: "İndirme ayarlarına git", en: "Open Download settings" },
    },
  },
  {
    id: "subtitle-429-resilience",
    category: "downloads",
    question: {
      tr: "Altyazı indirirken YouTube hız sınırı (HTTP 429) verirse videom yarıda kalır mı?",
      en: "Will my download fail if YouTube returns HTTP 429 while fetching subtitles?",
    },
    answer: {
      tr: "Hayır. CrabDL'de 429 dayanıklı kademeli altyazı koruması bulunur. Altyazı isteği sınırlandığında görev önce kısa bir bekleme sonrası tekrar dener; hâlâ sınır varsa yalnızca elle yüklenmiş altyazıları dener, en son aşamada ise videoyu altyazısız olarak güvenle tamamlar ve görev kartında bilgilendirme rozeti gösterir.",
      en: "No. CrabDL uses a 429-resilient subtitle fallback ladder. If subtitle requests get rate-limited, the task briefly backs off and retries, then falls back to manually authored subtitles only, and if still blocked completes the video cleanly without subtitles while displaying a helpful status note on the card.",
    },
    tags: ["altyazi", "subtitle", "429", "hata", "rate limit"],
  },

  // ========================
  // 3. Tarayıcı Eklentisi ve Köprü
  // ========================
  {
    id: "install-extension",
    category: "extension",
    question: {
      tr: "Tarayıcı eklentisini Chrome, Edge, Brave, Opera veya Firefox'a nasıl kurarım?",
      en: "How do I install the browser extension on Chrome, Edge, Brave, Opera, or Firefox?",
    },
    answer: {
      tr: "Tarayıcı eklentisi CrabDL kurulum paketinin içinde gömülü gelir. Ayarlar > Tarayıcı ve Ağ sekmesindeki 'Eklenti klasörünü aç' düğmesine tıkladığınızda dosyalar sabit kullanıcı klasörüne otomatik hazırlanıp açılır (CrabDL güncellendikçe bu klasör de otomatik yenilenir). Aynı karttan tarayıcınızın eklenti adresini (ör. chrome://extensions) tek tıkla kopyalayıp yeni sekmede Geliştirici Modu açıkken 'Paketlenmemiş öğe yükle' ile o klasörü seçmeniz yeterlidir. Firefox'ta about:debugging#/runtime/this-firefox sayfasından 'Geçici Eklenti Yükle' ile klasördeki manifest.json dosyasını seçebilirsiniz.",
      en: "The browser extension is bundled directly inside CrabDL. Open Settings > Browser & Network and click 'Open extension folder' to automatically sync and open the extension in a stable local folder (which auto-refreshes whenever CrabDL updates). Copy your browser's extensions page URL from the same card (such as chrome://extensions), enable Developer Mode, click 'Load unpacked', and select that folder. On Firefox, open about:debugging#/runtime/this-firefox, click 'Load Temporary Add-on', and choose manifest.json inside the folder.",
    },
    tags: ["eklenti", "extension", "chrome", "edge", "brave", "firefox", "kurulum"],
    action: {
      kind: "settings_tab",
      settingsTab: "bridge",
      label: { tr: "Eklenti kurulumuna git", en: "Open extension installer" },
    },
  },
  {
    id: "pair-extension",
    category: "extension",
    question: {
      tr: "Eklenti ile masaüstü uygulamasını nasıl bağlarım? Anahtar kopyalamam gerekir mi?",
      en: "How do I pair the extension with the desktop app? Do I need to copy a token?",
    },
    answer: {
      tr: "Hayır, anahtar kopyalamanız gerekmez. Masaüstü uygulaması açıkken eklentideki 'Uygulamaya bağlan' düğmesine tıklayın; CrabDL penceresinde 6 haneli doğrulama kodunu gösteren bir onay penceresi açılır. Kodu onayladığınızda bağlantı tek seferde kurulur. İletişim yalnızca bilgisayar içi yerel köprü (127.0.0.1) üzerinden yapılır ve web siteleri bu köprüye erişemez.",
      en: "No manual token copy is required. With CrabDL running, click 'Connect to app' inside the extension; a 6-digit confirmation dialog pops up in the desktop app. Approving it pairs them automatically. All communication stays strictly on your local machine (127.0.0.1) and regular websites are blocked from accessing the bridge.",
    },
    tags: ["eslestirme", "pair", "kopru", "bridge", "token", "baglanti", "127.0.0.1"],
    action: {
      kind: "settings_tab",
      settingsTab: "bridge",
      label: { tr: "Tarayıcı ve Ağ ayarlarına git", en: "Open Browser & Network settings" },
    },
  },
  {
    id: "extension-basket-shortcuts",
    category: "extension",
    question: {
      tr: "Eklentideki Sepet (Basket) özelliği, sağ tık menüsü ve kısayollar nasıl kullanılır?",
      en: "How do the extension Basket, right-click menu, and keyboard shortcuts work?",
    },
    answer: {
      tr: "YouTube, YouTube Music ve Spotify sekmelerinde gezerken video küçük resimlerinin üzerindeki '+' düğmesiyle, yüzen simge paneliyle ya da Alt+Shift+B kısayoluyla içerikleri Sepete ekleyebilirsiniz. Ardından eklenti penceresindeki Sepet sekmesinden tek bir biçim (ör. 1080p MP4 veya MP3 320K) ve isteğe bağlı klasör adı seçip tüm sepeti tek tıkla masaüstüne toplu indirebilirsiniz. Ayrıca Alt+Shift+D geçerli sayfayı anında indirir ve herhangi bir medya bağlantısına sağ tıklayıp doğrudan video veya ses indirebilirsiniz.",
      en: "While browsing YouTube, YouTube Music, or Spotify, add items to your Basket using thumbnail '+' buttons, the floating dock panel, or Alt+Shift+B. Then open the Basket tab in the extension popup to choose a format (such as 1080p MP4 or MP3 320K), set an optional subfolder name, and send the entire batch to CrabDL in one click. You can also press Alt+Shift+D to download the current page immediately or right-click any media link to download video or audio directly.",
    },
    tags: ["sepet", "basket", "kisayol", "shortcut", "sag tik", "toplu", "batch"],
  },
  {
    id: "extension-presets-and-dock",
    category: "extension",
    question: {
      tr: "Eklentide video ve ses için ayrı varsayılan kalite ayarlayabilir miyim?",
      en: "Can I set separate default video and audio quality presets in the extension?",
    },
    answer: {
      tr: "Evet. Hem masaüstü uygulamasında (Ayarlar > İndirme) hem tarayıcı eklentisinde (Ayarlar sekmesi) 'Varsayılan Video Kalitesi' ve 'Varsayılan Ses Kalitesi (Tüm Platformlar)' ayrı ayrı seçilebilir. Eklentide yaptığınız değişiklikler yüzen panele ve sağ tık menüsüne anında yansır. Yüzen CrabDL simgesini ekranın istediğiniz kenarına sürükleyebilir, açılır panelin konumuna göre otomatik yukarı veya aşağı açılmasından faydalanabilirsiniz.",
      en: "Yes. Both the desktop app (Settings > Downloads) and the browser extension (Settings tab) let you configure Default Video Quality and Default Audio Quality (all platforms) independently. Changes in the extension immediately sync to the floating dock and right-click menu. You can also drag the floating dock to any screen edge, and its panel dynamically flips above or below so it never clips off-screen.",
    },
    tags: ["kalite", "preset", "ses", "video", "dock", "yuzen", "panel"],
  },

  // ========================
  // 4. Gizli Videolar ve Çerezler
  // ========================
  {
    id: "private-age-restricted-videos",
    category: "cookies",
    question: {
      tr: "Yaşa kısıtlı, üyelere özel veya bana açık gizli YouTube videolarını nasıl indiririm?",
      en: "How can I download age-restricted, members-only, or private YouTube videos I have access to?",
    },
    answer: {
      tr: "Tarayıcı eklentisindeki Ayarlar sekmesinde 'YouTube çerezlerini paylaş' seçeneğini etkinleştirin ve tarayıcının istediği isteğe bağlı çerez iznini onaylayın. Eklenti yalnızca youtube.com oturum çerezlerinizi yerel köprü üzerinden masaüstü uygulamasına iletir ve her 30 dakikada bir tazeler. Bu sayede Chrome 127+ şifreleme engeline takılmadan kendi hesabınızın erişebildiği yaşa kısıtlı, üyelere özel ve gizli videoları sorunsuz indirebilirsiniz.",
      en: "Enable 'Share YouTube cookies' in the browser extension Settings tab and grant the optional cookies permission. The extension sends only your youtube.com session cookies over the local loopback bridge and refreshes them every 30 minutes. This works reliably even on Chrome 127+ where browser-database cookie reading fails, allowing you to download age-restricted, members-only, and private videos your account can watch.",
    },
    tags: ["cerez", "cookie", "gizli", "private", "yas kisiti", "uyelere ozel", "bot"],
    action: {
      kind: "settings_tab",
      settingsTab: "bridge",
      label: { tr: "Çerez durumunu görüntüle", en: "View Cookie status" },
    },
  },
  {
    id: "cookie-security",
    category: "cookies",
    question: {
      tr: "Paylaşılan tarayıcı çerezleri güvende mi? Dış sunucuya gönderilir mi?",
      en: "Are shared browser cookies safe? Are they ever sent to an external server?",
    },
    answer: {
      tr: "Çerezler hiçbir zaman internete, dış bir sunucuya, hata raporlarına veya uygulama günlüklerine gönderilmez. Yalnızca 127.0.0.1 yerel köprüden gelip bilgisayarınızdaki uygulama veri klasöründe saklanır, her indirme için geçici bir kopya olarak yt-dlp'ye verilir ve işlem bitince o kopya silinir. İstediğiniz zaman Ayarlar > Tarayıcı ve Ağ sekmesinden tek tıkla tüm paylaşılan çerezleri kalıcı olarak silebilirsiniz.",
      en: "Cookies are never transmitted over the internet, never logged, and never included in bug reports. They travel strictly over 127.0.0.1 into your local app data folder, are handed to yt-dlp via a per-download temporary copy that is deleted right after completion, and can be wiped at any time with one click under Settings > Browser & Network.",
    },
    tags: ["guvenlik", "gizlilik", "cookie", "cerez", "privacy"],
  },
  {
    id: "other-users-private-video",
    category: "cookies",
    question: {
      tr: "Hesabımın erişim izni olmayan başkasının gizli videosunu indirebilir miyim?",
      en: "Can I download someone else's private video that my account cannot access?",
    },
    answer: {
      tr: "Hayır. Çerez paylaşımı YouTube'un erişim denetimlerini aşmaz; yalnızca oturum açtığınız YouTube hesabının normalde izleyebildiği videoları indirmenizi sağlar. Erişim izniniz olmayan gizli veya silinmiş videolar oynatma listelerinde otomatik atlanır ve 'listelenmedi' bilgisiyle raporlanır.",
      en: "No. Cookie sharing does not bypass YouTube access controls; it only enables downloading videos that your signed-in YouTube account is already authorized to view. Inaccessible private or deleted entries in playlists are automatically skipped and counted.",
    },
    tags: ["gizli", "private", "yetki", "silinmis", "playlist"],
  },

  // ========================
  // 5. Adlandırma, Kırpıcı ve Sistem
  // ========================
  {
    id: "naming-templates",
    category: "tools_system",
    question: {
      tr: "Dosya adlandırma şablonları ({artist}, {track}, {index}) nasıl çalışır?",
      en: "How do custom filename templates ({artist}, {track}, {index}) work?",
    },
    answer: {
      tr: "Ayarlar > Adlandırma sekmesinde herhangi bir kod yazmadan görsel blokları (Sanatçı, Şarkı Adı, Sıra No, Kalite, Tarih vb.) tıklayıp birleştirerek, ayraç ve klasör gruplaması seçerek hem tekil indirmeler hem oynatma listeleri için canlı önizlemeyle dosya adlandırma düzeni oluşturabilirsiniz. İleri düzey kullanıcılar 'Gelişmiş Şablon Kodu' bölümünü açarak yedek alan (artist|channel) ve biçimlendirici (:upper, :ascii, :40) de kullanabilir. Boş alanların bıraktığı fazla tireler temizlenir ve çakışmalarda otomatik numara eklenir.",
      en: "Under Settings > File Naming, you can build single and playlist naming layouts without writing any code by combining visual blocks (Artist, Track, Track No, Quality, Date, and more), choosing a separator and folder grouping, and seeing an instant live preview. Power users can also expand 'Advanced Template Code' for fallback fields (artist|channel) and modifiers (:upper, :ascii, :40). Empty fields and dangling separators are cleaned automatically.",
    },
    tags: ["adlandirma", "naming", "sablon", "template", "artist", "track", "index"],
    action: {
      kind: "settings_tab",
      settingsTab: "naming",
      label: { tr: "Dosya Adlandırma ayarlarına git", en: "Open Naming settings" },
    },
  },
  {
    id: "media-trimmer",
    category: "tools_system",
    question: {
      tr: "Medya Kırpıcı (Trimmer) kalite kaybı yapar mı ve GIF oluşturabilir mi?",
      en: "Does the Media Trimmer lose quality, and can it export GIFs?",
    },
    answer: {
      tr: "Medya Kırpıcı'da 'Kayıpsız Kopyala' (copy) biçimini seçerseniz video yeniden kodlanmadan saniyeler içinde ve sıfır kalite kaybıyla kesilir. İsterseniz MP4, MKV, WebM, MP3, M4A, WAV dönüşümü yapabilir veya 2 geçişli renk paletiyle (palettegen) yüksek kaliteli GIF dışa aktarabilirsiniz. İndirilen herhangi bir videoyu Kuyruk veya Geçmiş ekranından tek tıkla doğrudan Kırpıcı'da açıp yerleşik oynatıcı üzerinden Başlangıç/Bitiş işaretleyebilirsiniz.",
      en: "Choosing 'Lossless Copy' in the Media Trimmer cuts your file in seconds with zero re-encoding and zero quality loss. You can also transcode to MP4, MKV, WebM, MP3, M4A, or WAV, or export sharp GIFs using FFmpeg palette generation. Any downloaded item can be sent straight to the Trimmer from the Queue or History view with one click, complete with live preview and Set IN/OUT markers.",
    },
    tags: ["kirpici", "trimmer", "gif", "kesme", "kayipsiz", "ffmpeg"],
    action: {
      kind: "view",
      view: "trimmer",
      label: { tr: "Medya Kırpıcıyı aç", en: "Open Media Trimmer" },
    },
  },
  {
    id: "tray-and-ram-saver",
    category: "tools_system",
    question: {
      tr: "Sistem tepsisi ve RAM tasarrufu modu ne işe yarar? İndirmelerim durur mu?",
      en: "How do the system tray and RAM saver work? Will active downloads stop?",
    },
    answer: {
      tr: "Ayarlar > Genel > Sistem ve Başlangıç bölümünden Windows ile başlama, küçültünce tepsiye gönderme ve kapatınca tepside çalışma seçeneklerini ayrı ayrı yönetebilirsiniz. Tepsideyken aktif indirmeler, pano izleyici ve tarayıcı eklentisi köprüsü kesintisiz sürer. RAM tasarrufu açıkken pencere gizliyse ve kuyruk tamamen boşsa 45 saniye sonra yalnızca arayüz bileşeni (WebView2, yaklaşık 150-300 MB) bellekten boşaltılır; bekleyen, indirilen veya duraklatılmış tek bir göreviniz bile varsa pencere asla kapatılmaz. Tepsi simgesine tıkladığınızda pencere anında geri yüklenir.",
      en: "Under Settings > General > System and Startup, you can independently control starting with Windows, minimizing to the system tray, and keeping the app in the tray when closed. Active downloads, clipboard monitoring, and the browser extension bridge continue uninterrupted in the tray. With RAM saver on, once the window is hidden and the queue is completely empty for 45 seconds, the WebView2 UI memory (~150-300 MB) is released; if any task is active, queued, paused, or failed, the window is never unloaded.",
    },
    tags: ["tepsi", "tray", "ram", "bellek", "baslangic", "autostart"],
    action: {
      kind: "settings_tab",
      settingsTab: "general",
      label: { tr: "Genel ve Sistem ayarlarına git", en: "Open General settings" },
    },
  },
  {
    id: "sponsorblock",
    category: "tools_system",
    question: {
      tr: "SponsorBlock nedir ve indirilen videolarda neleri temizler?",
      en: "What is SponsorBlock and what does it remove from downloaded videos?",
    },
    answer: {
      tr: "SponsorBlock, topluluk tarafından işaretlenen sponsor reklamları, öz tanıtım bölümleri ve 'abone ol / beğen' hatırlatmalarını indirilen video ve ses dosyalarından otomatik olarak kesip çıkarır. Varsayılan olarak açık gelmesini ve hangi kategorilerin atlanacağını Ayarlar > İndirme sekmesinden belirleyebilir, tekil indirmelerde de anlık açıp kapatabilirsiniz.",
      en: "SponsorBlock automatically trims community-marked sponsor segments, self-promotions, and interaction reminders out of downloaded video and audio files. You can configure whether it is enabled by default and pick specific categories under Settings > Downloads, or toggle it per download.",
    },
    tags: ["sponsorblock", "reklam", "sponsor", "kesme"],
    action: {
      kind: "settings_tab",
      settingsTab: "downloads",
      label: { tr: "SponsorBlock ayarlarına git", en: "Open SponsorBlock settings" },
    },
  },

  // ========================
  // 6. Gizlilik, Raporlama ve Sorun Giderme
  // ========================
  {
    id: "bug-report-privacy",
    category: "privacy_troubleshoot",
    question: {
      tr: "Hata bildirimi gönderirken kişisel verilerim veya dosyalarım paylaşılır mı?",
      en: "Is any personal data or file information shared when I submit a bug report?",
    },
    answer: {
      tr: "Hayır. Rapor göndermeden önce sağ panelde paylaşılacak anonim teknik bilgileri (uygulama sürümü, işletim sistemi, motor sürümleri ve son hata kayıtları) ham JSON olarak inceleyebilir, isterseniz tanılama ekini tamamen kapatabilirsiniz. Bilgisayar kullanıcı adınız, klasör yolları, e-posta adresleri, proxy kimlik bilgileri ve köprü anahtarları gönderim öncesinde otomatik maskelenir ve rapor uçtan uca şifrelenerek iletilir.",
      en: "No. Before submitting, you can inspect the exact technical snapshot (app version, OS/arch, engine versions, and recent error logs) as raw JSON in the right panel, or uncheck diagnostics entirely. Your OS username, folder paths, email addresses, proxy credentials, and bridge tokens are automatically scrubbed before sending, and the payload is end-to-end encrypted in transit.",
    },
    tags: ["gizlilik", "pii", "sifreleme", "hata bildirimi", "guvenlik", "privacy"],
    action: {
      kind: "view",
      view: "bugreport",
      label: { tr: "Hata Bildirimi ekranına git", en: "Open Report Issue" },
    },
  },
  {
    id: "bug-report-tracking",
    category: "privacy_troubleshoot",
    question: {
      tr: "Gönderdiğim hata raporunun durumunu ve geliştirici cevabını nasıl takip ederim?",
      en: "How can I track the status and developer reply of a report I sent?",
    },
    answer: {
      tr: "Hata Bildir ekranının üstündeki 'Gönderilen raporlarım' sekmesine geçtiğinizde yalnızca bu cihazdan gönderdiğiniz raporları görürsünüz. Sekme açıldığında veya 'Durumları yenile' düğmesine bastığınızda raporunuzun güncel aşaması (Alındı, İncelemeye alındı, Çözüldü veya Kapatıldı) ve geliştirici cevabı şifreli olarak güncellenir. Her rapor yalnızca gönderildiği cihazda saklanan benzersiz bir takip anahtarıyla sorgulandığı için başka hiç kimse sizin raporunuzu görüntüleyemez.",
      en: "Switch to the 'My reports' tab at the top of the Report Issue view to see every report sent from this device. Opening the tab or clicking 'Refresh statuses' fetches live status updates (Received, Under review, Resolved, or Closed) and any developer reply over an encrypted request. Each report is authenticated with a unique tracking key stored only on your machine, so nobody else can view your reports.",
    },
    tags: ["takip", "durum", "cevap", "rapor", "inceleme", "cozuldu"],
    action: {
      kind: "view",
      view: "bugreport",
      label: { tr: "Gönderilen raporlarıma git", en: "Go to Report Issue" },
    },
  },
  {
    id: "bug-report-cooldown",
    category: "privacy_troubleshoot",
    question: {
      tr: "Neden aynı raporu tekrar veya 10 dakika içinde üst üste gönderemiyorum?",
      en: "Why can I not resubmit the same report or send multiple reports within 10 minutes?",
    },
    answer: {
      tr: "Rapor hattını spam ve yanlışlıkla çift tıklamalardan korumak için aynı içerikli raporların 24 saat içinde yeniden gönderilmesi engellenir ve iki rapor arasında 10 dakikalık bekleme süresi uygulanır. Bu süre dolmadan önce gönderdiğiniz raporu 'Gönderilen raporlarım' sekmesinden inceleyebilir veya isterseniz yeni bir raporu yerel dosya (.md / .json) olarak kaydedebilirsiniz.",
      en: "To protect the reporting pipeline from accidental double submissions and spam, identical reports are deduplicated for 24 hours and a 10-minute cooldown applies between submissions. Meanwhile, you can inspect your existing report in the 'My reports' tab or export a report locally as a .md or .json file at any time.",
    },
    tags: ["cooldown", "bekleme", "limit", "tekrar", "spam", "10 dakika"],
  },
  {
    id: "youtube-errors-fix",
    category: "privacy_troubleshoot",
    question: {
      tr: "YouTube indirmeleri aniden hata vermeye başlarsa ilk ne yapmalıyım?",
      en: "What should I try first if YouTube downloads suddenly start failing?",
    },
    answer: {
      tr: "YouTube zaman zaman medya çıkarıcı yapısını güncellediği için eski yt-dlp sürümleri hata verebilir. İlk adım olarak Ayarlar > Motor ve Sistem sekmesinden 'yt-dlp Motorunu Güncelle' (gerekirse 'Motorları Onar veya Yeniden Kur') düğmesine basın. Bot doğrulaması veya yaş kısıtı uyarısı alıyorsanız tarayıcı eklentisinden YouTube çerez paylaşımını açmanız sorunu genellikle anında çözer. Sorun sürerse Hata Bildir ekranından anonim tanılama ile bize iletebilirsiniz.",
      en: "YouTube periodically updates its player internals, which can break older yt-dlp builds. First, open Settings > Engine & System and click 'Update yt-dlp Engine' (or 'Repair or reinstall engines'). If you see a bot-check or age-restriction error, enabling YouTube cookie sharing in the browser extension typically resolves it immediately. If the issue persists, send a report with anonymous diagnostics from the Report Issue view.",
    },
    tags: ["hata", "youtube", "calismiyor", "bot", "yt-dlp", "cozum", "sorun"],
    action: {
      kind: "settings_tab",
      settingsTab: "system",
      label: { tr: "Motoru şimdi güncelle", en: "Update engine now" },
    },
  },
];
