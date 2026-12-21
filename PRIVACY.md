# CrabDL Privacy Policy / Gizlilik Politikası

*Last updated / Son güncelleme: 2026-12-21*

---

## English

CrabDL (both the desktop application and its companion browser extension) is designed to run locally on your computer with minimal data collection.

### 1. Browser Extension Data Practices
- **Local-Only Bridge (`127.0.0.1`):** The CrabDL browser extension communicates solely with the CrabDL desktop application installed on your own computer over `http://127.0.0.1`. No browsing history, download list, or personal data is sent to any external server.
- **No Tracking, Ads, or Data Sales:** We do not collect analytics, track browsing activity, serve ads, or sell or transfer user data to third parties.
- **Public oEmbed Metadata:** When you add a link to your local download basket, the extension may query public oEmbed endpoints (`youtube.com/oembed` or `open.spotify.com/oembed`) solely to display the title and cover thumbnail in your local popup.
- **Optional YouTube Cookie Sharing (`cookies` permission):**
  - The `cookies` permission is strictly **optional** and disabled by default.
  - Only if you explicitly enable cookie sharing does the extension read your `youtube.com` session cookies and transfer them exclusively to your local CrabDL desktop application over `127.0.0.1` so downloads can access private, age-restricted, or members-only videos your own account is authorized to watch.
  - Shared cookies are stored only in your local user app data folder, passed to each download via a temporary copy that is deleted immediately on completion, never transmitted over the internet, never logged, and never included in bug reports. You can permanently delete them with one click inside CrabDL Settings.

### 2. Extension Permissions Explained
- `storage`: Stores your local format, quality, basket, and language preferences on your device.
- `contextMenus`: Adds right-click menu entries to send links or the active page to your local CrabDL desktop app.
- `activeTab`: Reads the active tab's URL and page metadata only when you interact with the extension popup or keyboard shortcut.
- `notifications`: Displays local status notifications when you trigger quick actions or basket transfers.
- `alarms`: Periodically checks local desktop bridge availability and refreshes optional local cookies while enabled.
- `cookies` (optional): Transfers your `youtube.com` cookies locally to your own desktop app only when explicitly opted in.

### 3. Desktop Application Bug Reports (Optional)
- Submitting a bug report or feature suggestion inside the desktop app is strictly opt-in.
- If you keep anonymous diagnostics enabled, only non-personal technical fields (app version, OS/architecture, engine versions, and recent scrubbed error logs) are sent. Usernames, local folder paths, proxy credentials, cookies, and bridge tokens are automatically scrubbed before encryption (ECDH P-256 + AES-256-GCM).

### 4. Contact
Questions or privacy requests can be sent via the in-app **Report Issue** screen or the repository issue tracker at `https://github.com/taskhostw/CrabDL`.

---

## Türkçe

CrabDL (hem masaüstü uygulaması hem de tarayıcı eklentisi) bilgisayarınızda yerel olarak çalışacak ve en az veri işleyecek şekilde tasarlanmıştır.

### 1. Tarayıcı Eklentisi Veri İşleme İlkeleri
- **Yalnızca Yerel Köprü (`127.0.0.1`):** CrabDL tarayıcı eklentisi yalnızca kendi bilgisayarınızda kurulu olan CrabDL masaüstü uygulamasıyla `http://127.0.0.1` üzerinden haberleşir. Gezinme geçmişiniz, indirme listeniz veya kişisel verileriniz hiçbir uzak sunucuya gönderilmez.
- **İzleme, Reklam ve Veri Satışı Yoktur:** Analitik takibi yapılmaz, reklam gösterilmez ve kullanıcı verileri üçüncü taraflara satılmaz veya aktarılmaz.
- **Herkese Açık oEmbed Meta Verisi:** Sepete bir bağlantı eklendiğinde, eklenti yalnızca başlık ve kapak görselini göstermek amacıyla herkese açık `youtube.com/oembed` veya `open.spotify.com/oembed` uçlarını sorgulayabilir.
- **İsteğe Bağlı YouTube Çerez Paylaşımı (`cookies` izni):**
  - `cookies` izni tamamen **isteğe bağlıdır** ve varsayılan olarak kapalıdır.
  - Yalnızca siz açıkça etkinleştirdiğinizde eklenti `youtube.com` oturum çerezlerinizi okuyup yalnızca `127.0.0.1` üzerinden kendi bilgisayarınızdaki CrabDL masaüstü uygulamasına iletir; böylece hesabınızın zaten izleyebildiği gizli, yaşa kısıtlı veya üyelere özel videolar indirilebilir.
  - Paylaşılan çerezler yalnızca bilgisayarınızdaki kullanıcı uygulama klasöründe tutulur, her indirmede geçici bir kopyayla kullanılıp işlem bitince silinir; asla internete gönderilmez, günlüğe yazılmaz ve hata raporlarına eklenmez. Ayarlar ekranından tek tıkla kalıcı olarak silebilirsiniz.

### 2. Eklenti İzinlerinin Açıklaması
- `storage`: Biçim, kalite, sepet ve dil tercihlerinizi yalnızca cihazınızda saklar.
- `contextMenus`: Sağ tık menüsünden bağlantıları veya açık sayfayı yerel CrabDL uygulamasına göndermek için kullanılır.
- `activeTab`: Yalnızca eklenti penceresini açtığınızda veya kısayola bastığınızda etkin sekmenin adresini ve medya bilgisini okur.
- `notifications`: Hızlı indirme veya sepet işlemlerinde yerel masaüstü bildirimleri gösterir.
- `alarms`: Yerel köprü durumunu periyodik olarak denetler ve etkinse isteğe bağlı çerezleri yerel uygulamada güncel tutar.
- `cookies` (isteğe bağlı): Yalnızca kullanıcı onayıyla `youtube.com` çerezlerini yerel masaüstü uygulamasına iletir.

### 3. Masaüstü Uygulaması Hata Bildirimleri (İsteğe Bağlı)
- Hata bildirimi veya öneri göndermek tamamen isteğe bağlıdır.
- Anonim tanılama açık bırakıldığında yalnızca kişisel olmayan teknik bilgiler (uygulama sürümü, işletim sistemi/mimari, motor sürümleri ve temizlenmiş son hata kayıtları) gönderilir. Kullanıcı adları, klasör yolları, proxy bilgileri, çerezler ve köprü anahtarları uçtan uca şifrelemeden (ECDH P-256 + AES-256-GCM) önce otomatik olarak temizlenir.

### 4. İletişim
Gizlilikle ilgili sorularınızı uygulama içi **Hata Bildir** ekranından veya `https://github.com/taskhostw/CrabDL` üzerinden iletebilirsiniz.
