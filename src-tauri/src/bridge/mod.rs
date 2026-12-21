pub mod pairing;

use crate::clipboard::monitor::detect_url_type;
use crate::commands::settings::{open_in_explorer, persist_settings};
use crate::core::cookies::{self, BrowserCookie};
use pairing::{is_extension_origin, PairError, PairRequestInfo, PollOutcome};
use crate::state::{AppState, BridgeTaskSnapshot, Settings};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use tauri::{command, AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// Tarayıcı Eklentisi (Chrome / Edge / Brave / Firefox MV3) Güvenli Loopback Köprüsü v2.
///
/// - Yalnızca `127.0.0.1:<port>` üzerinde dinler (dış ağa kesinlikle kapalı).
/// - `GET /health` dışındaki tüm uçlar `X-Bridge-Token` başlığı ile doğrulanır.
/// - Tam çift yönlü kontrol:
///   - `GET  /health`           — canlılık, sürüm ve aktif görev sayısı
///   - `GET  /status`           — canlı kuyruk görevleri + ayar özeti
///   - `POST /analyze`          — URL'yi masaüstü uygulamasında aç ve analiz et
///   - `POST /download`         — odak çalmadan anında indir (format/kalite/SB/altyazı seçimiyle)
///   - `POST /download-batch`   — tarayıcı sepetindeki çoklu öğeyi toplu kuyruğa al
///   - `POST /task/pause|resume|cancel|retry|remove` — aktif görev kontrolü
///   - `POST /task/open`        — tamamlanan dosyayı dosya yöneticisinde aç
///   - `POST /focus`            — masaüstü penceresini öne getir
///   - `POST /pair/request`, `POST /pair/poll` — anahtarsız eşleştirme (yalnızca eklenti kaynağı,
///     kullanıcı onayı ve doğrulama kodu gerekir)
///   - `POST /cookies`, `GET /cookies/status`, `POST /cookies/clear` — YouTube çerezlerini yerel
///     olarak paylaş (gizli/yaşa kısıtlı videolar), hiçbir zaman ağa çıkmaz

pub const BRIDGE_PROTOCOL_VERSION: u32 = 3;
const MAX_REQUEST_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct BridgeUrlPayload {
    pub url: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeDownloadPayload {
    pub url: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub channel: Option<String>,
    #[serde(default)]
    pub thumbnail: Option<String>,
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default = "default_format_type")]
    pub format_type: String,
    #[serde(default = "default_quality")]
    pub quality: String,
    #[serde(default = "default_ext")]
    pub ext: String,
    #[serde(default)]
    pub sponsorblock_enabled: Option<bool>,
    #[serde(default)]
    pub download_subtitles: Option<bool>,
    #[serde(default)]
    pub focus: bool,
    #[serde(default)]
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeBatchItem {
    pub url: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub channel: Option<String>,
    #[serde(default)]
    pub thumbnail: Option<String>,
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeBatchPayload {
    pub items: Vec<BridgeBatchItem>,
    #[serde(default = "default_format_type")]
    pub format_type: String,
    #[serde(default = "default_quality")]
    pub quality: String,
    #[serde(default = "default_ext")]
    pub ext: String,
    #[serde(default)]
    pub subfolder: Option<String>,
    #[serde(default)]
    pub sponsorblock_enabled: Option<bool>,
    #[serde(default)]
    pub download_subtitles: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BridgeTaskActionPayload {
    pub action: String,
    pub task_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BridgeStatus {
    pub enabled: bool,
    pub port: u16,
    pub endpoint: String,
    pub token: String,
}

#[derive(Debug, Deserialize)]
struct AnalyzeBody {
    url: String,
}

#[derive(Debug, Deserialize)]
struct TaskIdBody {
    task_id: String,
}

#[derive(Debug, Deserialize)]
struct OpenPathBody {
    path: String,
}

fn default_format_type() -> String {
    "video".to_string()
}
fn default_quality() -> String {
    "1080".to_string()
}
fn default_ext() -> String {
    "mp4".to_string()
}

#[derive(Debug, PartialEq)]
pub struct ParsedHttpRequest {
    pub method: String,
    pub path: String,
    pub headers: HashMap<String, String>,
    pub body: String,
}

#[derive(Debug)]
pub enum BridgeSideEffect {
    Analyze(BridgeUrlPayload),
    Download(BridgeDownloadPayload),
    BatchDownload(BridgeBatchPayload),
    TaskAction(BridgeTaskActionPayload),
    OpenPath(String),
    FocusWindow,
}

/// Frontend `downloadStore` yapısal değişikliklerini köprü anlık görüntüsüyle senkronize eder.
#[command]
pub async fn sync_bridge_tasks(
    app: AppHandle,
    tasks: Vec<BridgeTaskSnapshot>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let is_idle = crate::system::queue_is_idle(&tasks);
    crate::system::update_tray_tooltip(&app, &tasks);
    {
        let mut guard = state
            .task_snapshots
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?;
        *guard = tasks;
    }
    // Pencere tepside gizliyken son görev bittiyse RAM tasarrufunu anında haberdar et.
    if is_idle
        && state
            .hidden_since
            .lock()
            .ok()
            .and_then(|h| *h)
            .is_some()
    {
        state.ram_saver_notify.notify_one();
    }
    Ok(())
}

/// Ham HTTP/1.1 isteğini ayrıştırır (unit test edilebilir).
pub fn parse_http_request(raw: &str) -> Option<ParsedHttpRequest> {
    let (head, body) = raw
        .split_once("\r\n\r\n")
        .or_else(|| raw.split_once("\n\n"))?;
    let mut lines = head.lines();
    let request_line = lines.next()?.trim();
    let mut req_parts = request_line.split_whitespace();
    let method = req_parts.next()?.to_uppercase();
    let full_path = req_parts.next()?;
    let path = full_path.split('?').next().unwrap_or(full_path).to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_lowercase(), v.trim().to_string());
        }
    }

    Some(ParsedHttpRequest {
        method,
        path,
        headers,
        body: body.trim().to_string(),
    })
}

/// Content-Length değerine göre tam HTTP isteğini TCP akışından güvenli biçimde okur.
async fn read_full_http_request(socket: &mut TcpStream) -> Option<String> {
    let mut buf: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let mut expected_total: Option<usize> = None;

    loop {
        let read_res = tokio::time::timeout(Duration::from_secs(2), socket.read(&mut chunk)).await;
        let Ok(Ok(n)) = read_res else {
            break;
        };
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);
        if buf.len() > MAX_REQUEST_BYTES {
            return None;
        }

        if expected_total.is_none() {
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                let header_end = pos + 4;
                let header_str = String::from_utf8_lossy(&buf[..header_end]);
                let content_len = header_str
                    .lines()
                    .find_map(|line| {
                        let (k, v) = line.split_once(':')?;
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            v.trim().parse::<usize>().ok()
                        } else {
                            None
                        }
                    })
                    .unwrap_or(0);
                expected_total = Some(header_end + content_len);
            }
        }

        if let Some(total) = expected_total {
            if buf.len() >= total {
                break;
            }
        }
    }

    if buf.is_empty() {
        return None;
    }
    Some(String::from_utf8_lossy(&buf).to_string())
}

fn is_authorized(req: &ParsedHttpRequest, expected_token: &str) -> bool {
    let provided = req
        .headers
        .get("x-bridge-token")
        .map(|s| s.as_str())
        .unwrap_or("");
    !expected_token.is_empty() && !provided.is_empty() && provided == expected_token
}

/// Gelen HTTP isteğini işler; saf fonksiyon olduğu için kapsamlı birim testleri yazılabilir.
pub fn handle_bridge_request(
    req: &ParsedHttpRequest,
    expected_token: &str,
    app_version: &str,
    tasks: &[BridgeTaskSnapshot],
    settings: &Settings,
) -> (&'static str, String, Option<BridgeSideEffect>) {
    if req.method == "OPTIONS" {
        return ("204 No Content", String::new(), None);
    }

    // 1. Public health ping (sadece sürüm + aktif görev sayısı)
    if req.method == "GET" && req.path == "/health" {
        let active_count = tasks
            .iter()
            .filter(|t| t.status == "downloading" || t.status == "queued")
            .count();
        let body = serde_json::json!({
            "app": "crabdl",
            "version": app_version,
            "bridge_version": BRIDGE_PROTOCOL_VERSION,
            "status": "ok",
            "active_downloads": active_count
        })
        .to_string();
        return ("200 OK", body, None);
    }

    // Bundan sonraki tüm endpoint'ler X-Bridge-Token zorunludur
    if !is_authorized(req, expected_token) {
        return (
            "401 Unauthorized",
            r#"{"error":"Invalid or missing X-Bridge-Token"}"#.to_string(),
            None,
        );
    }

    // 2. Canlı görev & ayar özeti
    if req.method == "GET" && req.path == "/status" {
        let body = serde_json::json!({
            "version": app_version,
            "bridge_version": BRIDGE_PROTOCOL_VERSION,
            "tasks": tasks,
            "settings": {
                "download_dir": settings.download_dir,
                "concurrent_downloads": settings.concurrent_downloads,
                "sponsorblock_default": settings.sponsorblock_default,
                "download_subtitles": settings.download_subtitles,
                "default_video_format": settings.default_video_format,
                "default_audio_format": settings.default_audio_format,
                "default_resolution": settings.default_resolution,
                "default_audio_quality": settings.default_audio_quality,
                "language": settings.language,
                "theme": settings.theme
            }
        })
        .to_string();
        return ("200 OK", body, None);
    }

    // 3. Masaüstünde analiz et (pencereyi öne getirir)
    if req.method == "POST" && req.path == "/analyze" {
        let Ok(payload) = serde_json::from_str::<AnalyzeBody>(&req.body) else {
            return (
                "400 Bad Request",
                r#"{"error":"Invalid JSON body, expected { url }"}"#.to_string(),
                None,
            );
        };
        let url = payload.url.trim().to_string();
        let Some(source) = detect_url_type(&url) else {
            return (
                "400 Bad Request",
                r#"{"error":"Unsupported media URL"}"#.to_string(),
                None,
            );
        };
        let event = BridgeUrlPayload {
            url,
            source: source.to_string(),
        };
        return (
            "200 OK",
            serde_json::json!({ "accepted": true, "source": source }).to_string(),
            Some(BridgeSideEffect::Analyze(event)),
        );
    }

    // 4. Anında tekli indirme (odak çalmadan arka planda kuyruğa al)
    if req.method == "POST" && req.path == "/download" {
        let Ok(mut payload) = serde_json::from_str::<BridgeDownloadPayload>(&req.body) else {
            return (
                "400 Bad Request",
                r#"{"error":"Invalid JSON body for /download"}"#.to_string(),
                None,
            );
        };
        payload.url = payload.url.trim().to_string();
        let Some(source) = detect_url_type(&payload.url) else {
            return (
                "400 Bad Request",
                r#"{"error":"Unsupported media URL"}"#.to_string(),
                None,
            );
        };
        payload.source = source.to_string();
        return (
            "200 OK",
            serde_json::json!({
                "accepted": true,
                "source": source,
                "format_type": payload.format_type,
                "quality": payload.quality,
                "ext": payload.ext
            })
            .to_string(),
            Some(BridgeSideEffect::Download(payload)),
        );
    }

    // 5. Sepetten toplu indirme
    if req.method == "POST" && req.path == "/download-batch" {
        let Ok(mut payload) = serde_json::from_str::<BridgeBatchPayload>(&req.body) else {
            return (
                "400 Bad Request",
                r#"{"error":"Invalid JSON body for /download-batch"}"#.to_string(),
                None,
            );
        };

        let mut valid_items = Vec::new();
        for mut item in payload.items.drain(..) {
            item.url = item.url.trim().to_string();
            if let Some(source) = detect_url_type(&item.url) {
                item.source = source.to_string();
                valid_items.push(item);
            }
        }

        if valid_items.is_empty() {
            return (
                "400 Bad Request",
                r#"{"error":"No valid YouTube or Spotify URLs in batch"}"#.to_string(),
                None,
            );
        }

        let count = valid_items.len();
        payload.items = valid_items;
        return (
            "200 OK",
            serde_json::json!({ "accepted": true, "count": count }).to_string(),
            Some(BridgeSideEffect::BatchDownload(payload)),
        );
    }

    // 6. Görev kontrol uçları (pause / resume / cancel / retry / remove)
    if req.method == "POST" && req.path.starts_with("/task/") {
        let sub = req.path.trim_start_matches("/task/");
        if sub == "open" {
            let Ok(body) = serde_json::from_str::<OpenPathBody>(&req.body) else {
                return (
                    "400 Bad Request",
                    r#"{"error":"Expected { path }"}"#.to_string(),
                    None,
                );
            };
            let trimmed = body.path.trim().to_string();
            if trimmed.is_empty() {
                return (
                    "400 Bad Request",
                    r#"{"error":"Path cannot be empty"}"#.to_string(),
                    None,
                );
            }
            return (
                "200 OK",
                r#"{"ok":true}"#.to_string(),
                Some(BridgeSideEffect::OpenPath(trimmed)),
            );
        }

        if matches!(sub, "pause" | "resume" | "cancel" | "retry" | "remove") {
            let Ok(body) = serde_json::from_str::<TaskIdBody>(&req.body) else {
                return (
                    "400 Bad Request",
                    r#"{"error":"Expected { task_id }"}"#.to_string(),
                    None,
                );
            };
            if body.task_id.trim().is_empty() {
                return (
                    "400 Bad Request",
                    r#"{"error":"task_id cannot be empty"}"#.to_string(),
                    None,
                );
            }
            return (
                "200 OK",
                serde_json::json!({ "ok": true, "action": sub, "task_id": body.task_id }).to_string(),
                Some(BridgeSideEffect::TaskAction(BridgeTaskActionPayload {
                    action: sub.to_string(),
                    task_id: body.task_id,
                })),
            );
        }
    }

    // 7. Pencereyi öne getir
    if req.method == "POST" && req.path == "/focus" {
        return (
            "200 OK",
            r#"{"ok":true}"#.to_string(),
            Some(BridgeSideEffect::FocusWindow),
        );
    }

    (
        "404 Not Found",
        r#"{"error":"Endpoint not found"}"#.to_string(),
        None,
    )
}

fn header<'a>(req: &'a ParsedHttpRequest, name: &str) -> Option<&'a str> {
    req.headers.get(name).map(|s| s.as_str())
}

#[derive(Deserialize, Default)]
struct PairRequestBody {
    #[serde(default)]
    browser: String,
}

#[derive(Deserialize)]
struct PairPollBody {
    request_id: String,
}

#[derive(Deserialize)]
struct CookiesBody {
    #[serde(default)]
    cookies: Vec<BrowserCookie>,
}

fn cookie_status_json(app: &AppHandle) -> serde_json::Value {
    let state = app.state::<AppState>();
    let enabled = state
        .settings
        .lock()
        .map(|s| s.use_browser_cookies)
        .unwrap_or(false);
    let st = state
        .app_data_dir()
        .map(|d| cookies::status(&d))
        .unwrap_or_default();
    serde_json::json!({
        "enabled": enabled,
        "present": st.present,
        "count": st.count,
        "signed_in": st.signed_in,
        "updated_at": st.updated_at,
    })
}

fn set_use_cookies(app: &AppHandle, value: bool) {
    let state = app.state::<AppState>();
    let current = state.settings.lock().map(|s| s.clone()).ok();
    if let Some(mut s) = current {
        if s.use_browser_cookies != value {
            s.use_browser_cookies = value;
            let _ = persist_settings(&state, s);
        }
    }
}

/// Durum gerektiren köprü uçları (eşleştirme ve çerez). `None` dönerse saf işleyiciye düşülür.
fn handle_stateful_request(
    app: &AppHandle,
    req: &ParsedHttpRequest,
) -> Option<(&'static str, String)> {
    let state = app.state::<AppState>();

    match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/pair/request") | ("POST", "/pair/poll") => {
            let origin = header(req, "origin").unwrap_or("");
            if !is_extension_origin(origin) {
                return Some((
                    "403 Forbidden",
                    r#"{"error":"Pairing is only available to the browser extension"}"#.to_string(),
                ));
            }
            let now = std::time::Instant::now();

            if req.path == "/pair/request" {
                let body: PairRequestBody = serde_json::from_str(&req.body).unwrap_or_default();
                let created = match state.pairing.lock() {
                    Ok(mut reg) => reg.create(&body.browser, origin, now),
                    Err(_) => {
                        return Some((
                            "500 Internal Server Error",
                            r#"{"error":"lock"}"#.to_string(),
                        ))
                    }
                };
                return Some(match created {
                    Ok(info) => {
                        // Onay penceresini kullanıcı görmeli: pencereyi aç, olayı hazır olunca ilet.
                        crate::system::deliver_ui_event(app, "bridge-pair-request", &info, true);
                        focus_main_window(app);
                        (
                            "200 OK",
                            serde_json::json!({
                                "request_id": info.request_id,
                                "code": info.code,
                                "expires_in": pairing::PAIR_TTL.as_secs()
                            })
                            .to_string(),
                        )
                    }
                    Err(PairError::RateLimited) => (
                        "429 Too Many Requests",
                        r#"{"error":"Too many pairing requests"}"#.to_string(),
                    ),
                });
            }

            let Ok(body) = serde_json::from_str::<PairPollBody>(&req.body) else {
                return Some((
                    "400 Bad Request",
                    r#"{"error":"request_id is required"}"#.to_string(),
                ));
            };
            let outcome = state
                .pairing
                .lock()
                .map(|mut reg| reg.poll(&body.request_id, origin, now))
                .unwrap_or(PollOutcome::Expired);
            let json = match outcome {
                PollOutcome::Pending => serde_json::json!({ "status": "pending" }),
                PollOutcome::Denied => serde_json::json!({ "status": "denied" }),
                PollOutcome::Expired => serde_json::json!({ "status": "expired" }),
                PollOutcome::Approved => {
                    let (token, port) = state
                        .settings
                        .lock()
                        .map(|s| (s.bridge_token.clone(), s.bridge_port))
                        .unwrap_or_default();
                    let _ = app.emit("bridge-paired", serde_json::json!({}));
                    serde_json::json!({ "status": "approved", "token": token, "port": port })
                }
            };
            Some(("200 OK", json.to_string()))
        }

        ("POST", "/cookies") | ("GET", "/cookies/status") | ("POST", "/cookies/clear") => {
            let token = state
                .settings
                .lock()
                .map(|s| s.bridge_token.clone())
                .unwrap_or_default();
            if !is_authorized(req, &token) {
                return Some((
                    "401 Unauthorized",
                    r#"{"error":"Invalid or missing X-Bridge-Token"}"#.to_string(),
                ));
            }
            let Some(app_data) = state.app_data_dir() else {
                return Some((
                    "500 Internal Server Error",
                    r#"{"error":"app data dir unavailable"}"#.to_string(),
                ));
            };

            match req.path.as_str() {
                "/cookies/status" => Some(("200 OK", cookie_status_json(app).to_string())),
                "/cookies/clear" => {
                    if let Err(e) = cookies::clear(&app_data) {
                        return Some((
                            "500 Internal Server Error",
                            serde_json::json!({ "error": e }).to_string(),
                        ));
                    }
                    set_use_cookies(app, false);
                    let status = cookie_status_json(app);
                    let _ = app.emit("cookies-updated", &status);
                    Some(("200 OK", status.to_string()))
                }
                _ => {
                    let Ok(body) = serde_json::from_str::<CookiesBody>(&req.body) else {
                        return Some((
                            "400 Bad Request",
                            r#"{"error":"Malformed cookie payload"}"#.to_string(),
                        ));
                    };
                    let (text, written) = cookies::to_netscape(&body.cookies);
                    if written == 0 {
                        return Some((
                            "422 Unprocessable Entity",
                            r#"{"error":"no_youtube_cookies"}"#.to_string(),
                        ));
                    }
                    let first_share = !cookies::cookie_file(&app_data).is_file();
                    if let Err(e) = cookies::store(&app_data, &text) {
                        return Some((
                            "500 Internal Server Error",
                            serde_json::json!({ "error": e }).to_string(),
                        ));
                    }
                    // İlk paylaşımda kullanıcı eklentide bilerek onay verdi: indirmelerde kullanılsın.
                    // Sonraki otomatik yenilemeler, kullanıcının uygulamada kapattığı ayarı ezmez.
                    if first_share {
                        set_use_cookies(app, true);
                    }
                    let status = cookie_status_json(app);
                    let _ = app.emit("cookies-updated", &status);
                    Some(("200 OK", status.to_string()))
                }
            }
        }
        _ => None,
    }
}

/// Uygulamada bekleyen (henüz karar verilmemiş) eşleştirme istekleri.
#[command]
pub async fn bridge_pair_pending(
    state: State<'_, AppState>,
) -> Result<Vec<PairRequestInfo>, String> {
    let mut reg = state
        .pairing
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;
    Ok(reg.pending(std::time::Instant::now()))
}

/// Kullanıcının eşleştirme kararı. `false`: istek bulunamadı veya süresi doldu.
#[command]
pub async fn bridge_pair_decide(
    request_id: String,
    approve: bool,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let mut reg = state
        .pairing
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;
    Ok(reg.decide(&request_id, approve, std::time::Instant::now()))
}

/// Yalnızca eklenti kaynağına CORS izni verilir. Web siteleri yanıtı okuyamaz.
fn format_http_response(status: &str, body: &str, origin: Option<&str>) -> String {
    let cors_origin = origin
        .filter(|o| is_extension_origin(o))
        .map(|o| format!("Access-Control-Allow-Origin: {}\r\nVary: Origin\r\n", o))
        .unwrap_or_default();
    format!(
        "HTTP/1.1 {}\r\n\
         Content-Type: application/json; charset=utf-8\r\n\
         Content-Length: {}\r\n\
         {}\
         Access-Control-Allow-Private-Network: true\r\n\
         Access-Control-Allow-Headers: Content-Type, X-Bridge-Token\r\n\
         Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
         Connection: close\r\n\r\n{}",
        status,
        body.len(),
        cors_origin,
        body
    )
}

fn focus_main_window(app: &AppHandle) {
    crate::system::show_main_window(app);
}

/// Arka planda tarayıcı köprüsü sunucusunu yönetir (olay tabanlı, boşta sıfır uyanma).
pub fn spawn_bridge_server(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let notify = app.state::<AppState>().bridge_notify.clone();
        let mut active_listener: Option<(u16, TcpListener)> = None;

        loop {
            let (enabled, port) = {
                let state = app.state::<AppState>();
                let cfg = match state.settings.lock() {
                    Ok(s) => (s.bridge_enabled, s.bridge_port),
                    Err(_) => (false, 47821),
                };
                cfg
            };

            if !enabled {
                active_listener = None;
                notify.notified().await;
                continue;
            }

            let needs_bind = match &active_listener {
                Some((bound_port, _)) => *bound_port != port,
                None => true,
            };

            if needs_bind {
                active_listener = None;
                let addr = format!("127.0.0.1:{}", port);
                match TcpListener::bind(&addr).await {
                    Ok(listener) => active_listener = Some((port, listener)),
                    Err(e) => {
                        eprintln!("Bridge port {} bağlanamadı: {}", port, e);
                        tokio::select! {
                            _ = tokio::time::sleep(Duration::from_secs(3)) => {}
                            _ = notify.notified() => {}
                        }
                        continue;
                    }
                }
            }

            if let Some((_, ref listener)) = active_listener {
                tokio::select! {
                    accepted = listener.accept() => {
                        if let Ok((mut socket, _)) = accepted {
                            let app_clone = app.clone();
                            tokio::spawn(async move {
                                let Some(raw) = read_full_http_request(&mut socket).await else {
                                    return;
                                };

                                let (settings_snap, tasks_snap) = {
                                    let state = app_clone.state::<AppState>();
                                    let s = state
                                        .settings
                                        .lock()
                                        .map(|g| g.clone())
                                        .unwrap_or_default();
                                    let t = state
                                        .task_snapshots
                                        .lock()
                                        .map(|g| g.clone())
                                        .unwrap_or_default();
                                    (s, t)
                                };

                                let parsed = parse_http_request(&raw);
                                let origin = parsed
                                    .as_ref()
                                    .and_then(|r| r.headers.get("origin").cloned());

                                let stateful = parsed
                                    .as_ref()
                                    .filter(|r| r.method != "OPTIONS")
                                    .and_then(|r| handle_stateful_request(&app_clone, r));

                                let (status, body, effect) = if let Some((st, b)) = stateful {
                                    (st, b, None)
                                } else {
                                    match parsed {
                                        Some(req) => handle_bridge_request(
                                            &req,
                                            &settings_snap.bridge_token,
                                            env!("CARGO_PKG_VERSION"),
                                            &tasks_snap,
                                            &settings_snap,
                                        ),
                                        None => (
                                            "400 Bad Request",
                                            r#"{"error":"Malformed HTTP request"}"#.to_string(),
                                            None,
                                        ),
                                    }
                                };

                                if let Some(side_effect) = effect {
                                    match side_effect {
                                        BridgeSideEffect::Analyze(payload) => {
                                            crate::system::deliver_ui_event(&app_clone, "bridge-url-received", &payload, true);
                                            focus_main_window(&app_clone);
                                        }
                                        BridgeSideEffect::Download(payload) => {
                                            let should_focus = payload.focus;
                                            // Pencere RAM tasarrufu için kapalıysa görünmeden yeniden oluşturulur.
                                            crate::system::deliver_ui_event(&app_clone, "bridge-download-request", &payload, true);
                                            if should_focus {
                                                focus_main_window(&app_clone);
                                            }
                                        }
                                        BridgeSideEffect::BatchDownload(payload) => {
                                            crate::system::deliver_ui_event(&app_clone, "bridge-batch-request", &payload, true);
                                        }
                                        BridgeSideEffect::TaskAction(payload) => {
                                            // Kuyruk yalnızca arayüzde yaşar, pencere yoksa uygulanacak görev de yoktur.
                                            crate::system::deliver_ui_event(&app_clone, "bridge-task-action", &payload, false);
                                        }
                                        BridgeSideEffect::OpenPath(path) => {
                                            let _ = open_in_explorer(path).await;
                                        }
                                        BridgeSideEffect::FocusWindow => {
                                            focus_main_window(&app_clone);
                                        }
                                    }
                                }

                                let resp = format_http_response(status, &body, origin.as_deref());
                                let _ = socket.write_all(resp.as_bytes()).await;
                                let _ = socket.shutdown().await;
                            });
                        }
                    }
                    _ = notify.notified() => {
                        // Ayar değişti: port veya açık/kapalı durumunu anında yeniden uygula.
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_tasks() -> Vec<BridgeTaskSnapshot> {
        vec![BridgeTaskSnapshot {
            id: "vid1_video_1080_mp4".into(),
            title: "Demo Video".into(),
            status: "downloading".into(),
            percent: 45.0,
            speed: "4.2MiB/s".into(),
            eta: "00:15".into(),
            format_type: "video".into(),
            quality: "1080".into(),
            ext: "mp4".into(),
            output_path: String::new(),
            error_message: None,
        }]
    }

    #[test]
    fn health_endpoint_succeeds_without_token_and_counts_active() {
        let raw = "GET /health HTTP/1.1\r\nHost: 127.0.0.1:47821\r\n\r\n";
        let req = parse_http_request(raw).unwrap();
        let (status, body, effect) = handle_bridge_request(
            &req,
            "secret_token_123",
            "0.3.0",
            &sample_tasks(),
            &Settings::default(),
        );
        assert_eq!(status, "200 OK");
        assert!(body.contains("\"active_downloads\":1"));
        assert!(body.contains("\"bridge_version\":3"));
        assert!(effect.is_none());
    }

    #[test]
    fn status_requires_token_and_returns_live_tasks() {
        let no_tok = parse_http_request("GET /status HTTP/1.1\r\n\r\n").unwrap();
        let (s1, _, _) = handle_bridge_request(&no_tok, "tok", "0.3.0", &sample_tasks(), &Settings::default());
        assert_eq!(s1, "401 Unauthorized");

        let ok = parse_http_request("GET /status HTTP/1.1\r\nX-Bridge-Token: tok\r\n\r\n").unwrap();
        let (s2, body, _) = handle_bridge_request(&ok, "tok", "0.3.0", &sample_tasks(), &Settings::default());
        assert_eq!(s2, "200 OK");
        assert!(body.contains("Demo Video"));
        assert!(body.contains("4.2MiB/s"));
    }

    #[test]
    fn download_and_batch_endpoints_validate_urls_and_produce_effects() {
        let dl_raw = "POST /download HTTP/1.1\r\nX-Bridge-Token: tok\r\n\r\n{\"url\":\"https://www.youtube.com/watch?v=dQw4w9WgXcQ\",\"format_type\":\"audio\",\"quality\":\"320K\",\"ext\":\"mp3\"}";
        let dl_req = parse_http_request(dl_raw).unwrap();
        let (status, body, effect) =
            handle_bridge_request(&dl_req, "tok", "0.3.0", &[], &Settings::default());
        assert_eq!(status, "200 OK");
        assert!(body.contains("\"source\":\"youtube\""));
        assert!(matches!(effect, Some(BridgeSideEffect::Download(_))));

        let batch_raw = "POST /download-batch HTTP/1.1\r\nX-Bridge-Token: tok\r\n\r\n{\"items\":[{\"url\":\"https://youtu.be/aaa\"},{\"url\":\"https://evil.invalid/x\"},{\"url\":\"https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT\"}],\"format_type\":\"audio\",\"quality\":\"320K\",\"ext\":\"mp3\"}";
        let batch_req = parse_http_request(batch_raw).unwrap();
        let (b_status, b_body, b_effect) =
            handle_bridge_request(&batch_req, "tok", "0.3.0", &[], &Settings::default());
        assert_eq!(b_status, "200 OK");
        assert!(b_body.contains("\"count\":2"));
        assert!(matches!(b_effect, Some(BridgeSideEffect::BatchDownload(_))));
    }

    #[test]
    fn task_action_endpoint_dispatches_pause_resume_cancel() {
        let raw = "POST /task/pause HTTP/1.1\r\nX-Bridge-Token: tok\r\n\r\n{\"task_id\":\"vid1\"}";
        let req = parse_http_request(raw).unwrap();
        let (status, _, effect) =
            handle_bridge_request(&req, "tok", "0.3.0", &[], &Settings::default());
        assert_eq!(status, "200 OK");
        match effect {
            Some(BridgeSideEffect::TaskAction(a)) => {
                assert_eq!(a.action, "pause");
                assert_eq!(a.task_id, "vid1");
            }
            _ => panic!("expected TaskAction"),
        }
    }

    #[test]
    fn cors_is_granted_to_extensions_only() {
        let ext = format_http_response("200 OK", "{}", Some("chrome-extension://abcdefgh"));
        assert!(ext.contains("Access-Control-Allow-Origin: chrome-extension://abcdefgh"));
        let page = format_http_response("200 OK", "{}", Some("https://evil.example"));
        assert!(!page.contains("Access-Control-Allow-Origin"));
        let none = format_http_response("200 OK", "{}", None);
        assert!(!none.contains("Access-Control-Allow-Origin"));
    }
}
