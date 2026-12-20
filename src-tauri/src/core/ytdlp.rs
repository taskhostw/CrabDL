use crate::core::naming::NamingContext;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const FINAL_PATH_PREFIX: &str = "FINAL_PATH:";
pub const EXPECT_PREFIX: &str = "EXPECT:";

/// Alanlar: yüzde, hız, kalan süre, inen bayt, toplam bayt, tahmini toplam bayt, dosya adı, hız (bayt/sn).
pub const PROGRESS_TEMPLATE: &str = "download:%(progress._percent_str)s@@@%(progress._speed_str)s@@@%(progress._eta_str)s@@@%(progress.downloaded_bytes)s@@@%(progress.total_bytes)s@@@%(progress.total_bytes_estimate)s@@@%(progress.filename)s@@@%(progress.speed)s";
const EXPECT_PRINT: &str = "before_dl:EXPECT:%(requested_formats.0.filesize,requested_formats.0.filesize_approx)s|%(requested_formats.1.filesize,requested_formats.1.filesize_approx)s|%(requested_formats.2.filesize,requested_formats.2.filesize_approx)s";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoInfo {
    pub id: String,
    pub title: String,
    pub thumbnail: String,
    pub duration: f64,
    pub channel: String,
    pub url: String,
    pub max_resolution: u32,
    /// Gerçek format boyutları (yalnızca tek video analizinde ve boyut yoklamasında dolu).
    #[serde(default)]
    pub size_hints: Option<SizeHints>,
}

/// Bir çözünürlük için yt-dlp'nin seçeceği video akışının bayt boyutu.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HeightBytes {
    pub height: u32,
    pub bytes: u64,
}

/// Boyut tahmini için gerçek format verisi. Kodek farkı yüzünden aynı videonun 1080p boyutu
/// 4 kata kadar değişir, bu yüzden tahmin mümkünse buradan yapılır.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct SizeHints {
    pub video: Vec<HeightBytes>,
    pub audio_bytes: u64,
}

fn codec_rank(vcodec: &str) -> u8 {
    let v = vcodec.to_lowercase();
    if v.starts_with("av01") {
        5
    } else if v.starts_with("vp9.2") || v.starts_with("vp09.02") {
        4
    } else if v.starts_with("vp9") || v.starts_with("vp09") {
        3
    } else if v.starts_with("hev") || v.starts_with("hvc") || v.starts_with("h265") {
        2
    } else if v.starts_with("avc") || v.starts_with("h264") {
        1
    } else {
        0
    }
}

fn format_bytes(f: &serde_json::Value, duration: f64) -> u64 {
    let direct = f
        .get("filesize")
        .and_then(|v| v.as_u64())
        .or_else(|| f.get("filesize_approx").and_then(|v| v.as_u64()))
        .or_else(|| {
            f.get("filesize_approx")
                .and_then(|v| v.as_f64())
                .map(|v| v as u64)
        });
    if let Some(b) = direct.filter(|b| *b > 0) {
        return b;
    }
    let tbr = f.get("tbr").and_then(|v| v.as_f64()).unwrap_or(0.0);
    if tbr > 0.0 && duration > 0.0 {
        (tbr * 1000.0 / 8.0 * duration) as u64
    } else {
        0
    }
}

/// `formats` listesinden, yt-dlp'nin varsayılan sıralamasına yakın (fps, kodek, bit hızı)
/// seçimle her çözünürlük için video akışı boyutunu ve en iyi ses akışı boyutunu çıkarır.
pub fn extract_size_hints(entry: &serde_json::Value, duration: f64) -> Option<SizeHints> {
    let formats = entry.get("formats")?.as_array()?;
    let none = |v: Option<&serde_json::Value>| {
        v.and_then(|x| x.as_str()).map(|s| s == "none").unwrap_or(true)
    };

    let mut best_by_height: std::collections::BTreeMap<u32, (f64, u8, f64, u64)> =
        std::collections::BTreeMap::new();
    let mut best_audio: Option<(u8, f64, u64)> = None;

    for f in formats {
        let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
        let video_only = vcodec != "none" && none(f.get("acodec"));
        let audio_only = vcodec == "none"
            && f.get("acodec").and_then(|v| v.as_str()).map(|a| a != "none").unwrap_or(false);
        let bytes = format_bytes(f, duration);
        if bytes == 0 {
            continue;
        }
        if video_only {
            let Some(h) = f.get("height").and_then(|v| v.as_u64()).filter(|h| *h > 0) else {
                continue;
            };
            let fps = f.get("fps").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let rank = codec_rank(vcodec);
            let tbr = f.get("tbr").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let cand = (fps, rank, tbr, bytes);
            let slot = best_by_height.entry(h as u32).or_insert(cand);
            if (cand.0, cand.1, cand.2) > (slot.0, slot.1, slot.2) {
                *slot = cand;
            }
        } else if audio_only {
            // Dolby/DRC varyantlarını ve depo (storyboard) akışlarını elemek için bit hızına bak.
            let abr = f.get("abr").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let is_drc = f
                .get("format_id")
                .and_then(|v| v.as_str())
                .map(|id| id.contains("drc"))
                .unwrap_or(false);
            if abr <= 0.0 || is_drc {
                continue;
            }
            let rank = f
                .get("acodec")
                .and_then(|v| v.as_str())
                .map(|a| if a.starts_with("opus") { 2 } else { 1 })
                .unwrap_or(0);
            let cand = (rank, abr, bytes);
            if best_audio.map(|b| (cand.0, cand.1) > (b.0, b.1)).unwrap_or(true) {
                best_audio = Some(cand);
            }
        }
    }

    if best_by_height.is_empty() && best_audio.is_none() {
        return None;
    }
    Some(SizeHints {
        video: best_by_height
            .into_iter()
            .map(|(height, v)| HeightBytes { height, bytes: v.3 })
            .collect(),
        audio_bytes: best_audio.map(|a| a.2).unwrap_or(0),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaylistInfo {
    pub id: String,
    pub title: String,
    pub thumbnail: String,
    pub channel: String,
    pub url: String,
    pub video_count: u32,
    pub videos: Vec<VideoInfo>,
    pub source: String,
    /// Gizli, silinmiş veya hesabı kapatılmış olduğu için listelenmeyen video sayısı.
    #[serde(default)]
    pub skipped_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadRequest {
    pub video_url: String,
    pub video_id: String,
    pub video_title: String,
    pub output_dir: String,
    pub format_type: String, // "video" | "audio"
    pub quality: String,     // "best", "4320", "2160", "1080", "720", "480", "360" | "0", "320K", ...
    pub ext: String,         // "mp4", "mkv", "webm", "mp3", "m4a", "wav"
    pub filename_template: String,
    #[serde(default)]
    pub sponsorblock_enabled: bool,
    #[serde(default)]
    pub sponsorblock_categories: Vec<String>,
    #[serde(default = "default_true")]
    pub embed_metadata: bool,
    #[serde(default = "default_true")]
    pub embed_thumbnail: bool,
    #[serde(default)]
    pub rate_limit: String,
    #[serde(default)]
    pub proxy_url: String,
    #[serde(default)]
    pub download_subtitles: bool,
    #[serde(default)]
    pub subtitle_langs: String,
    /// Kullanıcı adlandırma şablonu (`{index} - {title}`). Boşsa eski `filename_template` kullanılır.
    #[serde(default)]
    pub naming_template: String,
    #[serde(default)]
    pub naming: NamingContext,
    /// Çerez dosyası (Netscape). Arayüzden gelen değer yok sayılır, `start_download` doldurur.
    #[serde(default)]
    pub cookies_file: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgressPayload {
    pub video_id: String,
    pub percent: f64,
    pub speed: String,
    pub eta: String,
    pub status: String,
}

/// YouTube / YouTube Music `list=` kimliğinin gerçek oynatma listesi/albüm mü
/// yoksa sonsuz otomatik radyo karışımı mı (`RDAMVM...`, `RDEM...`, `RDMM`) olduğunu ayırır.
pub fn is_auto_mix_list_id(list_id: &str) -> bool {
    let trimmed = list_id.trim();
    if trimmed.is_empty() {
        return false;
    }
    // `RDCLAK...` (YouTube Music küratörlü liste) ve `RDTMAK...` gerçek sınırlı listelerdir.
    if trimmed.starts_with("RDCLAK") || trimmed.starts_with("RDTMAK") {
        return false;
    }
    trimmed.starts_with("RDAMVM")
        || trimmed.starts_with("RDEM")
        || trimmed == "RDMM"
        || trimmed.starts_with("RD")
}

/// Bir URL'nin `analyze_playlist` içinde `--flat-playlist` ile liste olarak mı yoksa
/// `--no-playlist` ile tek parça olarak mı çözümleneceğini belirler.
pub fn should_analyze_as_playlist(raw_url: &str) -> bool {
    let trimmed = raw_url.trim();
    if trimmed.contains("/playlist") || trimmed.contains("/browse/MPREb_") || trimmed.contains("/browse/VL") {
        return true;
    }
    if let Ok(parsed) = url::Url::parse(trimmed) {
        let has_video = parsed
            .query_pairs()
            .any(|(k, v)| k == "v" && !v.trim().is_empty());
        if let Some((_, list_val)) = parsed.query_pairs().find(|(k, _)| k == "list") {
            if is_auto_mix_list_id(&list_val) && has_video {
                return false;
            }
            return !list_val.trim().is_empty();
        }
    }
    trimmed.contains("list=")
}

/// yt-dlp `-f` format argümanını oluşturur.
pub fn build_format_arg(format_type: &str, quality: &str, _ext: &str) -> String {
    if format_type == "audio" {
        "bestaudio/best".to_string()
    } else {
        match quality {
            "best" => "bestvideo+bestaudio/best".to_string(),
            "4320" => "bestvideo[height<=4320]+bestaudio/best[height<=4320]".to_string(),
            "2160" => "bestvideo[height<=2160]+bestaudio/best[height<=2160]".to_string(),
            "1080" => "bestvideo[height<=1080]+bestaudio/best[height<=1080]".to_string(),
            "720" => "bestvideo[height<=720]+bestaudio/best[height<=720]".to_string(),
            "480" => "bestvideo[height<=480]+bestaudio/best[height<=480]".to_string(),
            "360" => "bestvideo[height<=360]+bestaudio/best[height<=360]".to_string(),
            _ => "bestvideo+bestaudio/best".to_string(),
        }
    }
}

/// Altyazı indirme stratejisi. 429 gibi hatalarda sırayla daha hafif olana düşülür.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SubtitlePolicy {
    /// Elle yüklenmiş + otomatik altyazılar, videoya gömülür.
    Full,
    /// Yalnızca elle yüklenmiş altyazılar (otomatik çeviri uç noktasına istek atmaz).
    ManualOnly,
    /// Altyazısız.
    Off,
}

/// yt-dlp komut argümanlarını saf fonksiyon olarak üretir (test edilebilir).
#[cfg_attr(not(test), allow(dead_code))]
pub fn build_download_args(request: &DownloadRequest, ffmpeg_location: Option<&Path>) -> Vec<String> {
    build_download_args_with(request, ffmpeg_location, SubtitlePolicy::Full)
}

pub fn build_download_args_with(
    request: &DownloadRequest,
    ffmpeg_location: Option<&Path>,
    subtitle_policy: SubtitlePolicy,
) -> Vec<String> {
    let format_arg = build_format_arg(&request.format_type, &request.quality, &request.ext);

    let mut args: Vec<String> = vec![
        request.video_url.clone(),
        "-f".to_string(),
        format_arg,
        "-o".to_string(),
        request.filename_template.clone(),
        "--continue".to_string(),
        "--no-playlist".to_string(),
        "--no-warnings".to_string(),
        "--no-color".to_string(),
        // Windows'ta borulu çıktı ANSI kod sayfasıyla (cp1254) gelir: "Ü" 0xDC olur ve UTF-8
        // okuyucuyu bozar. UTF-8'i zorla.
        "--encoding".to_string(),
        "utf-8".to_string(),
        "--newline".to_string(),
        // `--print` yt-dlp'yi sessiz moda alır ve ilerleme satırlarını kapatır. `--progress`
        // olmadan arayüz sonsuza dek %0'da kalır.
        "--progress".to_string(),
        "--no-mtime".to_string(),
        "--progress-template".to_string(),
        PROGRESS_TEMPLATE.to_string(),
        // Birleştirilecek akışların (video + ses) beklenen boyutları: genel ilerleme için.
        "--print".to_string(),
        EXPECT_PRINT.to_string(),
        "--print".to_string(),
        format!("after_move:{}%(filepath)s", FINAL_PATH_PREFIX),
    ];

    if let Some(ffmpeg_path) = ffmpeg_location {
        args.push("--ffmpeg-location".to_string());
        args.push(ffmpeg_path.to_string_lossy().to_string());
    }

    if request.format_type == "audio" {
        args.push("--extract-audio".to_string());
        args.push("--audio-format".to_string());
        args.push(request.ext.clone());
        args.push("--audio-quality".to_string());
        args.push(request.quality.clone());
    } else {
        args.push("--merge-output-format".to_string());
        args.push(request.ext.clone());
    }

    // SponsorBlock
    if request.sponsorblock_enabled {
        let categories = if request.sponsorblock_categories.is_empty() {
            "sponsor,selfpromo,interaction".to_string()
        } else {
            request.sponsorblock_categories.join(",")
        };
        args.push("--sponsorblock-remove".to_string());
        args.push(categories);
    }

    // Metadata gömme
    if request.embed_metadata {
        args.push("--embed-metadata".to_string());
    }

    // Kapak fotoğrafı gömme (WAV ve WebM konteynerleri desteklemez)
    let supports_thumb = matches!(
        request.ext.to_lowercase().as_str(),
        "mp4" | "mkv" | "mp3" | "m4a"
    );
    if request.embed_thumbnail && supports_thumb {
        args.push("--embed-thumbnail".to_string());
    }

    // Hız limiti (--limit-rate, ör. 5M veya 500K)
    if !request.rate_limit.trim().is_empty() {
        args.push("--limit-rate".to_string());
        args.push(request.rate_limit.trim().to_string());
    }

    // Proxy desteği (HTTP/HTTPS/SOCKS5)
    if !request.cookies_file.trim().is_empty() {
        args.push("--cookies".to_string());
        args.push(request.cookies_file.trim().to_string());
    }
    if !request.proxy_url.trim().is_empty() {
        args.push("--proxy".to_string());
        args.push(request.proxy_url.trim().to_string());
    }

    // Altyazı indirme ve gömme (yalnızca video formatlarında)
    if request.download_subtitles
        && request.format_type == "video"
        && subtitle_policy != SubtitlePolicy::Off
    {
        args.push("--write-subs".to_string());
        if subtitle_policy == SubtitlePolicy::Full {
            args.push("--write-auto-subs".to_string());
        }
        args.push("--sub-langs".to_string());
        args.push(normalize_sub_langs(&request.subtitle_langs));
        // Her altyazı isteği arasında bekle: YouTube zaman damgalı altyazı uç noktası hızlı
        // art arda isteklerde HTTP 429 döndürür.
        args.push("--sleep-subtitles".to_string());
        args.push("2".to_string());
        let supports_embed_subs = matches!(
            request.ext.to_lowercase().as_str(),
            "mp4" | "mkv" | "webm"
        );
        if supports_embed_subs {
            args.push("--embed-subs".to_string());
        }
    }

    args
}

/// Kullanıcının dil listesini güvenli ve istek sayısını sınırlayan biçime getirir.
/// `all` gibi tüm dilleri isteyen girdiler 429 hatasının en yaygın sebebi olduğundan atılır.
pub fn normalize_sub_langs(raw: &str) -> String {
    let mut langs: Vec<String> = Vec::new();
    for part in raw.split(',') {
        let p = part.trim();
        if p.is_empty() || p.eq_ignore_ascii_case("all") || p == ".*" || p == "*" {
            continue;
        }
        let valid = p
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '*'));
        if !valid || langs.iter().any(|l| l.eq_ignore_ascii_case(p)) {
            continue;
        }
        langs.push(p.to_string());
        if langs.len() >= 5 {
            break;
        }
    }
    if langs.is_empty() {
        "tr,en".to_string()
    } else {
        langs.join(",")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SubtitleFailure {
    RateLimited,
    Other,
}

/// yt-dlp hata metninin altyazı kaynaklı olup olmadığını sınıflandırır.
pub fn classify_subtitle_failure(error_text: &str) -> Option<SubtitleFailure> {
    let lower = error_text.to_lowercase();
    if !lower.contains("subtitle") && !lower.contains("timedtext") {
        return None;
    }
    if lower.contains("429") || lower.contains("too many requests") {
        Some(SubtitleFailure::RateLimited)
    } else {
        Some(SubtitleFailure::Other)
    }
}

/// Altyazı hatasından sonra bir sonraki adım: (yeni strateji, saniye cinsinden bekleme).
/// `None` = daha fazla düşülecek strateji yok.
pub fn next_subtitle_step(
    policy: SubtitlePolicy,
    rate_limit_hits: u32,
    failure: SubtitleFailure,
) -> Option<(SubtitlePolicy, u64)> {
    match (policy, failure) {
        (SubtitlePolicy::Full, SubtitleFailure::RateLimited) if rate_limit_hits <= 1 => {
            Some((SubtitlePolicy::Full, 8))
        }
        (SubtitlePolicy::Full, SubtitleFailure::RateLimited) => {
            Some((SubtitlePolicy::ManualOnly, 15))
        }
        (SubtitlePolicy::Full, SubtitleFailure::Other) => Some((SubtitlePolicy::ManualOnly, 0)),
        (SubtitlePolicy::ManualOnly, _) => Some((SubtitlePolicy::Off, 0)),
        (SubtitlePolicy::Off, _) => None,
    }
}

/// Uygulama genelinde ortak altyazı soğuma süresi. Bir görev 429 alırsa aynı anda çalışan
/// diğer görevler de altyazı isteğinden önce bekler, böylece sınır büyümez.
static SUBTITLE_COOLDOWN: Mutex<Option<Instant>> = Mutex::new(None);

pub fn note_subtitle_rate_limit(cooldown: Duration) {
    if let Ok(mut guard) = SUBTITLE_COOLDOWN.lock() {
        let until = Instant::now() + cooldown;
        match *guard {
            Some(current) if current > until => {}
            _ => *guard = Some(until),
        }
    }
}

pub fn subtitle_cooldown_remaining() -> Duration {
    SUBTITLE_COOLDOWN
        .lock()
        .ok()
        .and_then(|g| *g)
        .map(|until| until.saturating_duration_since(Instant::now()))
        .unwrap_or(Duration::ZERO)
}

/// yt-dlp stdout progress satırını ayrıştırır.
pub fn parse_progress_line(line: &str, video_id: &str) -> Option<ProgressPayload> {
    if !line.starts_with("download:") && !line.contains("@@@") {
        return None;
    }

    let clean = line.trim_start_matches("download:");
    let parts: Vec<&str> = clean.split("@@@").collect();
    if parts.len() < 3 {
        return None;
    }

    let raw_percent = parts[0].trim().trim_end_matches('%').trim();
    let percent = if raw_percent.is_empty()
        || raw_percent.eq_ignore_ascii_case("NA")
        || raw_percent.contains("Unknown")
    {
        0.0
    } else {
        raw_percent.parse::<f64>().unwrap_or(0.0).clamp(0.0, 100.0)
    };

    let speed = clean_metric(parts[1]);
    let eta = clean_metric(parts[2]);

    Some(ProgressPayload {
        video_id: video_id.to_string(),
        percent,
        speed,
        eta,
        status: "downloading".to_string(),
    })
}

fn parse_number(raw: &str) -> Option<f64> {
    let t = raw.trim();
    if t.is_empty() || t.eq_ignore_ascii_case("NA") || t.eq_ignore_ascii_case("None") {
        return None;
    }
    t.parse::<f64>().ok().filter(|v| v.is_finite() && *v >= 0.0)
}

fn format_eta(secs: f64) -> String {
    let total = secs.max(0.0).round() as u64;
    let (h, m, s) = (total / 3600, (total % 3600) / 60, total % 60);
    if h > 0 {
        format!("{:02}:{:02}:{:02}", h, m, s)
    } else {
        format!("{:02}:{:02}", m, s)
    }
}

#[derive(Debug, Clone)]
struct StreamProgress {
    name: String,
    /// 0.0 - 1.0
    fraction: f64,
    downloaded: f64,
    total: Option<f64>,
}

/// Video ve ses akışları ayrı indirilir ve her biri %0'dan %100'e gider. Bu izleyici akışları
/// birleştirip tek, geri gitmeyen bir genel yüzde üretir.
#[derive(Debug, Default)]
pub struct ProgressTracker {
    expected: Vec<Option<f64>>,
    streams: Vec<StreamProgress>,
    last_percent: f64,
}

impl ProgressTracker {
    pub fn new() -> Self {
        Self::default()
    }

    /// `EXPECT:<boyut>|<boyut>|<boyut>` satırını işler. İşlendiyse `true` döner.
    pub fn feed_expected(&mut self, line: &str) -> bool {
        let Some(rest) = line.trim().strip_prefix(EXPECT_PREFIX) else {
            return false;
        };
        let mut sizes: Vec<Option<f64>> = rest.split('|').map(parse_number).collect();
        while matches!(sizes.last(), Some(None)) {
            sizes.pop();
        }
        self.expected = sizes;
        true
    }

    fn stream_count(&self) -> usize {
        self.expected.len().max(self.streams.len()).max(1)
    }

    fn overall_percent(&self) -> f64 {
        let n = self.stream_count();
        let mut total = 0.0;
        let mut done = 0.0;
        let mut all_known = true;
        let mut fraction_sum = 0.0;

        for i in 0..n {
            let seen = self.streams.get(i);
            let size = seen
                .and_then(|s| s.total)
                .or_else(|| self.expected.get(i).copied().flatten());
            fraction_sum += seen.map(|s| s.fraction).unwrap_or(0.0);
            match size {
                Some(t) if t > 0.0 => {
                    total += t;
                    done += seen.map(|s| s.downloaded.min(t)).unwrap_or(0.0);
                }
                _ => all_known = false,
            }
        }

        if all_known && total > 0.0 {
            done / total * 100.0
        } else {
            fraction_sum / n as f64 * 100.0
        }
    }

    fn remaining_bytes(&self) -> Option<f64> {
        let n = self.stream_count();
        let mut remaining = 0.0;
        for i in 0..n {
            let seen = self.streams.get(i);
            let size = seen
                .and_then(|s| s.total)
                .or_else(|| self.expected.get(i).copied().flatten())?;
            remaining += (size - seen.map(|s| s.downloaded.min(size)).unwrap_or(0.0)).max(0.0);
        }
        Some(remaining)
    }

    /// Bir yt-dlp ilerleme satırını işler ve arayüze gidecek birleşik değeri döndürür.
    pub fn feed(&mut self, line: &str, video_id: &str) -> Option<ProgressPayload> {
        let base = parse_progress_line(line, video_id)?;
        let clean = line.trim().trim_start_matches("download:");
        let parts: Vec<&str> = clean.split("@@@").collect();
        if parts.len() < 7 {
            return Some(base);
        }

        let downloaded = parse_number(parts[3]).unwrap_or(0.0);
        let total = parse_number(parts[4])
            .or_else(|| parse_number(parts[5]))
            .filter(|t| *t > 0.0);
        let name = parts[6].trim().to_string();
        let speed_bps = parts.get(7).and_then(|p| parse_number(p));
        let fraction = match total {
            Some(t) => (downloaded / t).clamp(0.0, 1.0),
            None => (base.percent / 100.0).clamp(0.0, 1.0),
        };

        match self.streams.iter().position(|s| s.name == name) {
            Some(i) => {
                let s = &mut self.streams[i];
                s.fraction = fraction.max(s.fraction);
                s.downloaded = downloaded.max(s.downloaded);
                s.total = total.or(s.total);
            }
            None => {
                // Yeni akış başladı: öncekiler tamamlanmış sayılır.
                for prev in self.streams.iter_mut() {
                    prev.fraction = 1.0;
                    if let Some(t) = prev.total {
                        prev.downloaded = t;
                    }
                }
                self.streams.push(StreamProgress {
                    name,
                    fraction,
                    downloaded,
                    total,
                });
            }
        }

        // Birleştirme ve kapak gömme aşaması için %100'ü tamamlanma olayına bırak.
        let percent = self.overall_percent().clamp(0.0, 99.0).max(self.last_percent);
        self.last_percent = percent;

        let eta = match (self.remaining_bytes(), speed_bps) {
            (Some(rem), Some(speed)) if speed > 1.0 => format_eta(rem / speed),
            _ => base.eta.clone(),
        };

        Some(ProgressPayload {
            video_id: video_id.to_string(),
            percent,
            speed: base.speed,
            eta,
            status: "downloading".to_string(),
        })
    }
}

fn clean_metric(val: &str) -> String {
    let trimmed = val.trim();
    if trimmed.eq_ignore_ascii_case("NA") || trimmed.eq_ignore_ascii_case("Unknown") {
        String::new()
    } else {
        trimmed.to_string()
    }
}

/// `[download] Destination: <path>` satırını yakalar.
pub fn parse_destination_line(line: &str) -> Option<String> {
    if let Some(rest) = line.strip_prefix("[download] Destination: ") {
        let trimmed = rest.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(idx) = line.find("[Merger] Merging formats into \"") {
        let rest = &line[idx + "[Merger] Merging formats into \"".len()..];
        if let Some(end) = rest.rfind('"') {
            return Some(rest[..end].to_string());
        }
    }
    None
}

/// `--print after_move:FINAL_PATH:%(filepath)s` satırını yakalar.
pub fn parse_final_path_line(line: &str) -> Option<String> {
    line.trim()
        .strip_prefix(FINAL_PATH_PREFIX)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// yt-dlp `-J` JSON çıktısını `PlaylistInfo` modeline dönüştürür.
pub fn parse_ytdlp_json(
    json: &serde_json::Value,
    original_url: &str,
    source: &str,
) -> Result<PlaylistInfo, String> {
    let result_type = json
        .get("_type")
        .and_then(|v| v.as_str())
        .unwrap_or("video");

    if result_type == "playlist" {
        let entries = json
            .get("entries")
            .and_then(|v| v.as_array())
            .ok_or("Playlist entries bulunamadı")?;

        let mut skipped_count: u32 = 0;
        let videos: Vec<VideoInfo> = entries
            .iter()
            .filter_map(|entry| {
                let id = entry.get("id")?.as_str()?.to_string();
                let raw_title = entry.get("title").and_then(|v| v.as_str()).unwrap_or("");
                let duration_known = entry
                    .get("duration")
                    .and_then(|v| v.as_f64())
                    .map(|d| d > 0.0)
                    .unwrap_or(false);

                // Gizli/silinmiş/hesabı kapatılmış videolar: başlıksız ve süresiz gelirler.
                // Listeye alınırsa kuyrukta yalnızca hata verirler.
                if raw_title == "[Private video]"
                    || raw_title == "[Deleted video]"
                    || (raw_title.trim().is_empty() && !duration_known)
                {
                    skipped_count += 1;
                    return None;
                }
                let title = if raw_title.trim().is_empty() {
                    "Bilinmeyen".to_string()
                } else {
                    raw_title.to_string()
                };

                let thumbnail = extract_best_thumbnail(entry, &id);
                let duration = entry
                    .get("duration")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                let channel = entry
                    .get("channel")
                    .or_else(|| entry.get("uploader"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Bilinmeyen")
                    .to_string();
                let url = entry
                    .get("url")
                    .and_then(|v| v.as_str())
                    .map(|u| {
                        if u.starts_with("http") {
                            u.to_string()
                        } else {
                            format!("https://www.youtube.com/watch?v={}", id)
                        }
                    })
                    .unwrap_or_else(|| format!("https://www.youtube.com/watch?v={}", id));

                let max_resolution = extract_max_resolution(entry);
                let size_hints = extract_size_hints(entry, duration);

                Some(VideoInfo {
                    id,
                    title,
                    thumbnail,
                    duration,
                    channel,
                    url,
                    max_resolution,
                    size_hints,
                })
            })
            .collect();

        if videos.is_empty() {
            return Err("Playlist içinde erişilebilir video bulunamadı.".to_string());
        }

        let playlist_title = json
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Playlist")
            .to_string();
        let playlist_id = json
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let channel = json
            .get("channel")
            .or_else(|| json.get("uploader"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let thumbnail = json
            .get("thumbnails")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.last())
            .and_then(|v| v.get("url"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| videos.first().map(|v| v.thumbnail.clone()).unwrap_or_default());

        Ok(PlaylistInfo {
            id: playlist_id,
            title: playlist_title,
            thumbnail,
            channel,
            url: original_url.to_string(),
            video_count: videos.len() as u32,
            videos,
            source: source.to_string(),
            skipped_count,
        })
    } else {
        let id = json
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let title = json
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Bilinmeyen")
            .to_string();
        let thumbnail = extract_best_thumbnail(json, &id);
        let duration = json.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let channel = json
            .get("channel")
            .or_else(|| json.get("uploader"))
            .and_then(|v| v.as_str())
            .unwrap_or("Bilinmeyen")
            .to_string();
        let max_resolution = extract_max_resolution(json);

        let video = VideoInfo {
            id: id.clone(),
            title: title.clone(),
            thumbnail: thumbnail.clone(),
            duration,
            channel: channel.clone(),
            url: original_url.to_string(),
            max_resolution,
            size_hints: extract_size_hints(json, duration),
        };

        Ok(PlaylistInfo {
            id,
            title,
            thumbnail,
            channel,
            url: original_url.to_string(),
            video_count: 1,
            videos: vec![video],
            source: source.to_string(),
            skipped_count: 0,
        })
    }
}

fn extract_best_thumbnail(entry: &serde_json::Value, id: &str) -> String {
    if let Some(url) = entry
        .get("thumbnails")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.last())
        .and_then(|v| v.get("url"))
        .and_then(|v| v.as_str())
    {
        return url.to_string();
    }
    if let Some(url) = entry.get("thumbnail").and_then(|v| v.as_str()) {
        return url.to_string();
    }
    if !id.is_empty() && id.len() == 11 {
        return format!("https://i.ytimg.com/vi/{}/hqdefault.jpg", id);
    }
    String::new()
}

fn extract_max_resolution(entry: &serde_json::Value) -> u32 {
    entry
        .get("formats")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|f| f.get("height").and_then(|h| h.as_u64()))
                .max()
                .unwrap_or(0)
        })
        .unwrap_or(0) as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn sample_request(format_type: &str, ext: &str, sponsorblock: bool) -> DownloadRequest {
        DownloadRequest {
            video_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ".into(),
            video_id: "dQw4w9WgXcQ_video_1080_mp4".into(),
            video_title: "Test Video".into(),
            output_dir: "C:\\Downloads".into(),
            format_type: format_type.into(),
            quality: if format_type == "audio" {
                "320K".into()
            } else {
                "1080".into()
            },
            ext: ext.into(),
            filename_template: "Test Video.%(ext)s".into(),
            sponsorblock_enabled: sponsorblock,
            sponsorblock_categories: vec!["sponsor".into(), "intro".into()],
            embed_metadata: true,
            embed_thumbnail: true,
            rate_limit: String::new(),
            proxy_url: String::new(),
            cookies_file: String::new(),
            download_subtitles: false,
            subtitle_langs: "tr,en".into(),
            naming_template: String::new(),
            naming: NamingContext::default(),
        }
    }

    fn line(pct: &str, done: u64, total: u64, name: &str, speed: u64) -> String {
        format!(
            "download:{}@@@ 1.00MiB/s@@@00:10@@@{}@@@{}@@@NA@@@{}@@@{}",
            pct, done, total, name, speed
        )
    }

    #[test]
    fn merges_video_and_audio_streams_into_one_monotonic_percent() {
        let mut t = ProgressTracker::new();
        assert!(t.feed_expected("EXPECT:900|100|NA"));

        let mut seen: Vec<f64> = Vec::new();
        for (d, name) in [(0u64, "v.f399.mp4"), (450, "v.f399.mp4"), (900, "v.f399.mp4")] {
            let p = t.feed(&line("x%", d, 900, name, 1_000_000), "id").unwrap();
            seen.push(p.percent);
        }
        // Ses akışı başlayınca yüzde sıfırlanmamalı.
        for (d, name) in [(0u64, "v.f140.m4a"), (50, "v.f140.m4a"), (100, "v.f140.m4a")] {
            let p = t.feed(&line("x%", d, 100, name, 1_000_000), "id").unwrap();
            seen.push(p.percent);
        }

        assert!(seen.windows(2).all(|w| w[1] >= w[0]), "geri gitti: {:?}", seen);
        assert!((seen[1] - 45.0).abs() < 0.01, "{:?}", seen);
        assert!((seen[2] - 90.0).abs() < 0.01, "{:?}", seen);
        assert!(seen[3] >= 90.0, "{:?}", seen);
        assert!(*seen.last().unwrap() <= 99.0);
    }

    #[test]
    fn overall_eta_covers_remaining_streams() {
        let mut t = ProgressTracker::new();
        t.feed_expected("EXPECT:900|100");
        let p = t.feed(&line("50%", 450, 900, "v.f399.mp4", 100), "id").unwrap();
        // Kalan 450 + 100 bayt, hız 100 B/sn: 5.5 sn, 6 olarak yuvarlanır.
        assert_eq!(p.eta, "00:06");
    }

    #[test]
    fn falls_back_to_equal_weights_without_sizes() {
        let mut t = ProgressTracker::new();
        t.feed_expected("EXPECT:NA|NA|NA");
        let l1 = "download: 50.0%@@@ 1MiB/s@@@00:10@@@NA@@@NA@@@NA@@@a.f1.mp4@@@NA";
        let p1 = t.feed(l1, "id").unwrap();
        assert!((p1.percent - 50.0).abs() < 0.01);
        let l2 = "download: 20.0%@@@ 1MiB/s@@@00:10@@@NA@@@NA@@@NA@@@a.f2.m4a@@@NA";
        let p2 = t.feed(l2, "id").unwrap();
        // (1.0 + 0.2) / 2 = 60 %
        assert!((p2.percent - 60.0).abs() < 0.01, "{}", p2.percent);
    }

    #[test]
    fn single_stream_and_legacy_lines_still_work() {
        let mut t = ProgressTracker::new();
        t.feed_expected("EXPECT:NA|NA|NA");
        let p = t.feed(&line("40%", 400, 1000, "a.mp3", 500), "id").unwrap();
        assert!((p.percent - 40.0).abs() < 0.01);
        // Eski biçimli satır (3 alan) doğrudan geçer.
        let legacy = t.feed("download: 45.2%@@@ 4.12MiB/s@@@00:12", "id").unwrap();
        assert!((legacy.percent - 45.2).abs() < 0.01);
        assert!(t.feed("[download] Destination: x", "id").is_none());
        assert!(!t.feed_expected("FINAL_PATH:abc"));
    }

    #[test]
    fn forces_utf8_output_for_non_ascii_titles() {
        let args = build_download_args(&sample_request("video", "mp4", false), None);
        let pos = args.iter().position(|a| a == "--encoding").unwrap();
        assert_eq!(args[pos + 1], "utf-8");
    }

    #[test]
    fn keeps_progress_output_enabled_despite_print_quiet_mode() {
        let args = build_download_args(&sample_request("video", "mp4", false), None);
        let print_pos = args.iter().position(|a| a == "--print").unwrap();
        assert!(print_pos > 0);
        assert!(args.contains(&"--progress".to_string()));
        assert!(args.contains(&"--newline".to_string()));
    }

    #[test]
    fn subtitle_policy_controls_auto_subs_and_sleep() {
        let mut req = sample_request("video", "mp4", false);
        req.download_subtitles = true;
        req.subtitle_langs = "tr, en ,all, tr".into();

        let full = build_download_args_with(&req, None, SubtitlePolicy::Full);
        assert!(full.contains(&"--write-auto-subs".to_string()));
        assert!(full.contains(&"--sleep-subtitles".to_string()));
        let pos = full.iter().position(|a| a == "--sub-langs").unwrap();
        assert_eq!(full[pos + 1], "tr,en");

        let manual = build_download_args_with(&req, None, SubtitlePolicy::ManualOnly);
        assert!(manual.contains(&"--write-subs".to_string()));
        assert!(!manual.contains(&"--write-auto-subs".to_string()));

        let off = build_download_args_with(&req, None, SubtitlePolicy::Off);
        assert!(!off.contains(&"--write-subs".to_string()));
        assert!(!off.contains(&"--embed-subs".to_string()));
        assert!(!off.contains(&"--sub-langs".to_string()));
    }

    #[test]
    fn normalizes_subtitle_languages() {
        assert_eq!(normalize_sub_langs("tr,en"), "tr,en");
        assert_eq!(normalize_sub_langs(" all "), "tr,en");
        assert_eq!(normalize_sub_langs(""), "tr,en");
        assert_eq!(normalize_sub_langs("en;rm -rf,de"), "de");
        assert_eq!(normalize_sub_langs("en.*,pt-BR,EN.*"), "en.*,pt-BR");
        assert_eq!(normalize_sub_langs("a,b,c,d,e,f,g"), "a,b,c,d,e");
    }

    #[test]
    fn classifies_subtitle_rate_limit_errors() {
        let rl = "ERROR: Unable to download video subtitles for 'tr': HTTP Error 429: Too Many Requests";
        assert_eq!(classify_subtitle_failure(rl), Some(SubtitleFailure::RateLimited));
        let other = "ERROR: Unable to download video subtitles for 'en': HTTP Error 404: Not Found";
        assert_eq!(classify_subtitle_failure(other), Some(SubtitleFailure::Other));
        // Altyazıyla ilgisi olmayan 429 (ör. video) altyazı sorunu sayılmaz.
        assert_eq!(
            classify_subtitle_failure("ERROR: HTTP Error 429: Too Many Requests"),
            None
        );
        assert_eq!(classify_subtitle_failure("ERROR: Video unavailable"), None);
    }

    #[test]
    fn subtitle_fallback_ladder_ends_without_subtitles() {
        use SubtitleFailure::*;
        use SubtitlePolicy::*;
        assert_eq!(next_subtitle_step(Full, 1, RateLimited), Some((Full, 8)));
        assert_eq!(next_subtitle_step(Full, 2, RateLimited), Some((ManualOnly, 15)));
        assert_eq!(next_subtitle_step(Full, 0, Other), Some((ManualOnly, 0)));
        assert_eq!(next_subtitle_step(ManualOnly, 3, RateLimited), Some((Off, 0)));
        assert_eq!(next_subtitle_step(Off, 4, RateLimited), None);
    }

    #[test]
    fn subtitle_cooldown_tracks_longest_deadline() {
        note_subtitle_rate_limit(Duration::from_secs(30));
        note_subtitle_rate_limit(Duration::from_secs(5));
        let remaining = subtitle_cooldown_remaining();
        assert!(remaining > Duration::from_secs(20) && remaining <= Duration::from_secs(30));
    }

    #[test]
    fn builds_rate_limit_proxy_and_subtitle_args() {
        let mut req = sample_request("video", "mkv", false);
        req.rate_limit = "5M".into();
        req.proxy_url = "http://127.0.0.1:7890".into();
        req.download_subtitles = true;
        req.subtitle_langs = "tr,en".into();

        let args = build_download_args(&req, None);
        assert!(args.contains(&"--limit-rate".to_string()));
        assert!(args.contains(&"5M".to_string()));
        assert!(args.contains(&"--proxy".to_string()));
        assert!(args.contains(&"http://127.0.0.1:7890".to_string()));
        assert!(args.contains(&"--write-subs".to_string()));
        assert!(args.contains(&"--embed-subs".to_string()));

        // Ses formatında altyazı gömülmemeli
        let mut audio_req = sample_request("audio", "mp3", false);
        audio_req.download_subtitles = true;
        let audio_args = build_download_args(&audio_req, None);
        assert!(!audio_args.contains(&"--embed-subs".to_string()));
    }

    #[test]
    fn builds_video_args_with_sponsorblock_and_ffmpeg() {
        let req = sample_request("video", "mp4", true);
        let ffmpeg = PathBuf::from("C:\\app\\ffmpeg.exe");
        let args = build_download_args(&req, Some(&ffmpeg));

        assert!(args.contains(&"--continue".to_string()));
        assert!(args.contains(&"--no-playlist".to_string()));
        assert!(args.contains(&"--ffmpeg-location".to_string()));
        assert!(args.contains(&"--sponsorblock-remove".to_string()));
        assert!(args.contains(&"sponsor,intro".to_string()));
        assert!(args.contains(&"--embed-metadata".to_string()));
        assert!(args.contains(&"--embed-thumbnail".to_string()));
        assert!(args.contains(&"--merge-output-format".to_string()));
    }

    #[test]
    fn skips_embed_thumbnail_for_wav_audio() {
        let req = sample_request("audio", "wav", false);
        let args = build_download_args(&req, None);

        assert!(args.contains(&"--extract-audio".to_string()));
        assert!(args.contains(&"--audio-format".to_string()));
        assert!(args.contains(&"wav".to_string()));
        assert!(!args.contains(&"--embed-thumbnail".to_string()));
        assert!(!args.contains(&"--sponsorblock-remove".to_string()));
    }

    #[test]
    fn parses_progress_lines_safely() {
        let p = parse_progress_line("download: 45.2%@@@ 4.12MiB/s@@@00:12", "vid1").unwrap();
        assert!((p.percent - 45.2).abs() < 0.001);
        assert_eq!(p.speed, "4.12MiB/s");
        assert_eq!(p.eta, "00:12");

        let na = parse_progress_line("download: NA@@@ NA@@@ Unknown", "vid1").unwrap();
        assert_eq!(na.percent, 0.0);
        assert_eq!(na.speed, "");
        assert_eq!(na.eta, "");

        assert!(parse_progress_line("[download] Destination: foo.mp4", "vid1").is_none());
    }

    #[test]
    fn parses_final_path_and_destination() {
        assert_eq!(
            parse_final_path_line("FINAL_PATH:C:\\Downloads\\Video.mp4"),
            Some("C:\\Downloads\\Video.mp4".to_string())
        );
        assert_eq!(
            parse_destination_line("[download] Destination: Video.f137.mp4"),
            Some("Video.f137.mp4".to_string())
        );
        assert_eq!(
            parse_destination_line("[Merger] Merging formats into \"Video.mp4\""),
            Some("Video.mp4".to_string())
        );
    }

    #[test]
    fn skips_private_and_deleted_entries_in_playlist() {
        let json = serde_json::json!({
            "_type": "playlist",
            "id": "PL123",
            "title": "My List",
            "entries": [
                { "id": "vid1", "title": "Good Video", "duration": 120.0, "channel": "Ch1" },
                { "id": "vid2", "title": "[Private video]", "duration": 0.0 },
                { "id": "vid3", "title": "[Deleted video]", "duration": 0.0 }
            ]
        });

        let parsed = parse_ytdlp_json(&json, "https://youtube.com/playlist?list=PL123", "youtube")
            .expect("should parse");
        assert_eq!(parsed.video_count, 1);
        assert_eq!(parsed.videos[0].id, "vid1");
    }

    #[test]
    fn size_hints_follow_ytdlp_ordering_and_skip_noise() {
        let json = serde_json::json!({
            "formats": [
                { "format_id": "137", "vcodec": "avc1.640028", "acodec": "none", "height": 1080, "fps": 30, "filesize": 40_000_000u64 },
                { "format_id": "399", "vcodec": "av01.0.08M.08", "acodec": "none", "height": 1080, "fps": 30, "filesize": 14_000_000u64 },
                { "format_id": "299", "vcodec": "avc1.64002a", "acodec": "none", "height": 1080, "fps": 60, "filesize": 60_000_000u64 },
                { "format_id": "18", "vcodec": "avc1.42001E", "acodec": "mp4a.40.2", "height": 360, "filesize": 9_000_000u64 },
                { "format_id": "398", "vcodec": "av01.0.05M.08", "acodec": "none", "height": 720, "fps": 30, "tbr": 800.0 },
                { "format_id": "140", "vcodec": "none", "acodec": "mp4a.40.2", "abr": 129.5, "filesize": 3_000_000u64 },
                { "format_id": "251", "vcodec": "none", "acodec": "opus", "abr": 130.0, "filesize": 2_900_000u64 },
                { "format_id": "251-drc", "vcodec": "none", "acodec": "opus", "abr": 135.0, "filesize": 9_999_999u64 },
                { "format_id": "sb0", "vcodec": "none", "acodec": "none", "filesize": 1 }
            ]
        });
        let hints = extract_size_hints(&json, 100.0).unwrap();
        // 1080p: 60 fps avc1 yt-dlp sıralamasında 30 fps av01'den önce gelir (fps önce).
        assert_eq!(hints.video.iter().find(|h| h.height == 1080).unwrap().bytes, 60_000_000);
        // tbr'den türetilir: 800 kbps * 100 sn / 8 = 10 MB
        assert_eq!(hints.video.iter().find(|h| h.height == 720).unwrap().bytes, 10_000_000);
        // Birleşik (ses+video) 360p akış video listesine girmez.
        assert!(hints.video.iter().all(|h| h.height != 360));
        // Opus tercih edilir, DRC varyantı ve depo akışı yok sayılır.
        assert_eq!(hints.audio_bytes, 2_900_000);
        assert!(extract_size_hints(&serde_json::json!({}), 10.0).is_none());
    }

    #[test]
    fn unlisted_entries_are_counted_instead_of_queued() {
        let json = serde_json::json!({
            "_type": "playlist",
            "id": "PL1",
            "title": "Liste",
            "entries": [
                { "id": "ok1", "title": "Gerçek", "duration": 90.0 },
                { "id": "gone", "title": null, "duration": null },
                { "id": "priv", "title": "[Private video]" },
                { "id": "del", "title": "[Deleted video]" },
                { "id": "live", "title": "Süresi bilinmeyen ama başlıklı" }
            ]
        });
        let parsed = parse_ytdlp_json(&json, "https://youtube.com/playlist?list=PL1", "youtube").unwrap();
        assert_eq!(parsed.skipped_count, 3);
        assert_eq!(parsed.video_count, 2);
        assert_eq!(parsed.videos[1].id, "live");
    }

    #[test]
    fn cookie_file_is_passed_only_when_set() {
        let mut req = sample_request("video", "mp4", false);
        assert!(!build_download_args(&req, None).iter().any(|a| a == "--cookies"));
        req.cookies_file = "C:\\data\\cookies\\run-1.txt".into();
        let args = build_download_args(&req, None);
        let pos = args.iter().position(|a| a == "--cookies").unwrap();
        assert_eq!(args[pos + 1], "C:\\data\\cookies\\run-1.txt");
    }

    #[test]
    fn distinguishes_real_yt_music_playlists_from_infinite_radio_mixes() {
        assert!(is_auto_mix_list_id("RDAMVMWKCaISQphBI"));
        assert!(is_auto_mix_list_id("RDEM123456"));
        assert!(is_auto_mix_list_id("RDMM"));
        assert!(!is_auto_mix_list_id("OLAK5uy_lK9lIgdp8sdpxyFRYzDY-3OkuQlHpX0Oc"));
        assert!(!is_auto_mix_list_id("RDCLAK5uy_n9hGvSNdO2TpX8jJuiThvnfrfIi1qNRnY"));
        assert!(!is_auto_mix_list_id("PL123456"));

        assert!(!should_analyze_as_playlist(
            "https://music.youtube.com/watch?v=WKCaISQphBI&list=RDAMVMWKCaISQphBI"
        ));
        assert!(should_analyze_as_playlist(
            "https://music.youtube.com/playlist?list=OLAK5uy_lK9lIgdp8sdpxyFRYzDY-3OkuQlHpX0Oc"
        ));
        assert!(should_analyze_as_playlist(
            "https://music.youtube.com/playlist?list=RDCLAK5uy_n9hGvSNdO2TpX8jJuiThvnfrfIi1qNRnY"
        ));
        assert!(should_analyze_as_playlist(
            "https://music.youtube.com/browse/MPREb_VceAEe91Du9"
        ));
    }
}
