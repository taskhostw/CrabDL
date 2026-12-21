# CrabDL Rapor Toplayıcı Backend (Cloudflare Workers + D1 + GitHub + Telegram)

Bu servis, CrabDL masaüstü uygulamasından tek tıkla gönderilen anonim hata ve iyileştirme raporlarını toplar, Cloudflare D1 (SQLite) veritabanında saklar, özel GitHub deposunda etiketli Issue açar ve etkileşimli Telegram botu üzerinden anlık yönetim sağlar.

## Mimari Akış

1. Kullanıcı CrabDL içinde **Raporu gönder** düğmesine tıklar (PII temizliği istemcide yapılır; gövde ECDH P-256 + HKDF-SHA256 + AES-256-GCM ile uçtan uca şifrelenir ve gömülü WebPKI kök sertifikalarıyla, sistem proxy'sini atlayarak doğrudan HTTPS üzerinden iletilir).
2. `POST /v1/reports` IP bazlı hız sınırını (10 dakikada en fazla 6 rapor) denetler, en fazla 96 KB gövdeyi okur, `REPORT_ENC_PRIVATE_KEY` ile zarfı çözer, şema doğrulaması ve ikinci katman PII filtresi uygular ve D1 tablosuna kaydeder. Public yanıt yalnızca `{ ok: true, report_id }` döner.
3. `GITHUB_TOKEN` tanımlıysa hedef GitHub deposunda etiketli (`crabdl-report`, `cat:*`, `sev:*`) ve katlanabilir ham JSON içeren bir Issue oluşturur.
4. `TELEGRAM_BOT_TOKEN` ve `TELEGRAM_CHAT_ID` tanımlıysa yönetici sohbetine özet kart ve satır içi aksiyon düğmeleri (`JSON İndir`, `İnceleniyor`, `Çözüldü`, `Reddet`, `GitHub Issue`) gönderir.
5. Telegram'dan durum değiştirildiğinde hem D1 kaydı hem bağlı GitHub Issue otomatik olarak güncellenir veya kapatılır.

## Uç Noktalar

| Metot | Yol | Erişim | Açıklama |
|---|---|---|---|
| `GET` | `/health` | Açık | Minimal ayakta kalma yanıtı (`{"ok":true}`) |
| `POST` | `/v1/reports` | Açık (hız, cooldown, tekrar ve günlük kota korumalı, şifreli) | CrabDL masaüstü uygulaması şifreli rapor alımı |
| `POST` | `/v1/reports/status` | Açık (şifreli + rapor başına 256 bit `tracking_token`) | Kullanıcının yalnızca kendi raporlarının canlı durum ve geliştirici notu sorgusu |
| `POST` | `/telegram/webhook` | `X-Telegram-Bot-Api-Secret-Token` | Telegram bot komutları ve satır içi düğmeler |
| `GET` | `/v1/admin/stats` | Bearer `ADMIN_TOKEN` | Sürüm, kategori, durum istatistikleri ve entegrasyon durumu |
| `GET` | `/v1/admin/reports` | Bearer `ADMIN_TOKEN` | Filtreli liste (`status`, `category`, `severity`, `version`, `q`) |
| `GET` | `/v1/admin/reports/:id/json` | Bearer `ADMIN_TOKEN` | Ham `.json` paketini indir |
| `PATCH` | `/v1/admin/reports/:id` | Bearer `ADMIN_TOKEN` | Durum güncelle (D1 + GitHub + Telegram senkron) |
| `POST` | `/v1/admin/telegram/setup` | Bearer `ADMIN_TOKEN` | Telegram webhook ve `/` komut menüsünü otomatik kaydeder |

## Gizli Anahtarlar (Cloudflare Worker Secrets)

Hiçbir anahtar koda veya `wrangler.jsonc` dosyasına yazılmaz. Cloudflare Dashboard (`Workers & Pages -> crabdl-reports -> Settings -> Variables and Secrets`) veya Wrangler ile eklenir:

- `REPORT_ENC_PRIVATE_KEY`: İstemciden gelen ECDH (P-256) + AES-256-GCM şifreli rapor zarflarını çözen PKCS#8 özel anahtarı.
- `GITHUB_TOKEN`: Yalnızca `taskhostw/CrabDL-reports` deposunda **Issues: Read and write** yetkisine sahip Fine-Grained Personal Access Token.
- `TELEGRAM_BOT_TOKEN`: `@BotFather` üzerinden oluşturulan bot belirteci.
- `TELEGRAM_CHAT_ID`: Yalnızca yöneticinin Telegram sohbet veya özel grup kimliği (başka kullanıcıların mesajları yoksayılır).
- `TELEGRAM_WEBHOOK_SECRET`: Webhook başlık doğrulaması için 32 baytlık rastgele anahtar.
- `ADMIN_TOKEN`: `/v1/admin/*` uç noktaları için Bearer anahtarı.

## Telegram Bot Komutları

- `/stats`: Genel özet, açık/çözülen sayıları ve sürüm dağılımı
- `/open`: Açık raporlar (sayfalı, tek tıkla detay ve `.json` indirme)
- `/list [new|triaging|resolved|wontfix|all]`: Duruma göre filtreli liste
- `/report <CRABDL-ID>`: Tek raporun tam özet kartı
- `/json <CRABDL-ID>`: Raporun ham `.json` dosyasını belge olarak indir
- `/search <kelime>`: Başlık, açıklama, sürüm veya hata günlüğünde arama
- `/triage <CRABDL-ID> [not]`: İncelemeye alındı olarak işaretle ve isteğe bağlı kullanıcı notu yaz
- `/note <CRABDL-ID> <not>`: Raporun durum notunu güncelle (kullanıcı uygulamada görür)
- `/resolve <CRABDL-ID> [not]`: Çözüldü işaretle ve GitHub Issue'yu kapat
- `/wontfix <CRABDL-ID> [not]`: Kapat/reddet ve isteğe bağlı not bırak
- `/reopen <CRABDL-ID>`: Raporu ve GitHub Issue'yu yeniden aç
- `/help`: Komut rehberi
