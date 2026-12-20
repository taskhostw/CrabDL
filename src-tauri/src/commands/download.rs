use crate::core::binaries::{hidden_command, hidden_std_command, resolve_binary, resolve_ffmpeg_location};
use crate::core::cookies;
use crate::core::errors::{classify_error, ApiError};
use crate::core::naming::{self, NamingInput};
use crate::core::sanitizer::sanitize_output_template;
use crate::core::spotify::{
    fetch_spotify_playlist, parse_spotify_url, resolve_best_youtube_url,
};
use crate::core::ytdlp::{
    build_download_args_with, classify_subtitle_failure, extract_size_hints, next_subtitle_step,
    note_subtitle_rate_limit, parse_destination_line, parse_final_path_line, parse_ytdlp_json,
    should_analyze_as_playlist, subtitle_cooldown_remaining, DownloadRequest, PlaylistInfo,
    ProgressTracker, SubtitleFailure, SubtitlePolicy,
};
use crate::state::AppState;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{command, AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, BufReader};
use tokio::process::Child;
use tokio::sync::oneshot;

// ========================
// Playlist / Tekil Medya Analizi
// ========================

/// Çerez kullanımı açıksa ve dosya varsa yt-dlp'ye verilecek çalıştırmaya özel kopya.
fn cookie_copy_for(state: &AppState, run_id: &str) -> Option<PathBuf> {
    let enabled = state.settings.lock().ok()?.use_browser_cookies;
    if !enabled {
        return None;
    }
    cookies::prepare_run_copy(&state.app_data_dir()?, run_id)
}

/// Tek bir videonun gerçek format boyutlarını yoklar. Playlist analizi hızlı (`--flat-playlist`)
/// olduğu için boyut içermez. Arayüz bu yoklamayla tahmini kalibre eder.
#[command]
pub async fn probe_size_hints(
    url: String,
    state: tauri::State<'_, AppState>,
) -> Result<Option<crate::core::ytdlp::SizeHints>, String> {
    let url = url.trim().to_string();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Ok(None);
    }
    let proxy_url = state
        .settings
        .lock()
        .map(|s| s.proxy_url.clone())
        .unwrap_or_default();

    let mut args: Vec<String> = vec![
        "-J".into(),
        "--no-playlist".into(),
        "--no-warnings".into(),
        "--encoding".into(),
        "utf-8".into(),
    ];
    if !proxy_url.trim().is_empty() {
        args.push("--proxy".into());
        args.push(proxy_url.trim().to_string());
    }
    let cookie_copy = cookie_copy_for(&state, "probe");
    if let Some(copy) = &cookie_copy {
        args.push("--cookies".into());
        args.push(copy.to_string_lossy().to_string());
    }
    args.push(url);

    let ytdlp = resolve_binary("yt-dlp");
    let run = tokio::time::timeout(
        Duration::from_secs(45),
        hidden_command(&ytdlp.path)
            .args(&args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .output(),
    )
    .await;
    if let Some(copy) = &cookie_copy {
        cookies::remove_run_copy(copy);
    }
    let Ok(Ok(output)) = run else {
        return Ok(None);
    };
    if !output.status.success() {
        return Ok(None);
    }
    let json: serde_json::Value = match serde_json::from_slice(&output.stdout) {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    let duration = json.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);
    Ok(extract_size_hints(&json, duration))
}

#[command]
pub async fn analyze_playlist(
    url: String,
    state: tauri::State<'_, AppState>,
) -> Result<PlaylistInfo, ApiError> {
    let trimmed = url.trim().to_string();
    if trimmed.is_empty() {
        return Err(ApiError::new("invalid_url", "Boş bağlantı"));
    }
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err(ApiError::new("invalid_url", trimmed));
    }

    let proxy_url = {
        state
            .settings
            .lock()
            .map(|s| s.proxy_url.clone())
            .unwrap_or_default()
    };

    // 1. Spotify URL'si ise yerleşik Spotify embed metadata ayrıştırıcısını kullan
    if parse_spotify_url(&trimmed).is_some() {
        return fetch_spotify_playlist(&trimmed, &proxy_url)
            .await
            .map_err(|e| ApiError::new("spotify", e));
    }

    // 2. YouTube / YouTube Music (veya yt-dlp destekli diğer URL'ler)
    // `watch?v=...&list=RDAMVM...` sonsuz radyo linklerinde `--no-playlist` zorunlu, yoksa yt-dlp kilitlenir.
    let is_playlist = should_analyze_as_playlist(&trimmed);

    let mut yt_args: Vec<String> = vec![
        "-J".to_string(),
        "--no-warnings".to_string(),
        "--encoding".to_string(),
        "utf-8".to_string(),
    ];
    if is_playlist {
        yt_args.push("--flat-playlist".to_string());
        yt_args.push("--ignore-errors".to_string());
    } else {
        yt_args.push("--no-playlist".to_string());
    }
    if !proxy_url.trim().is_empty() {
        yt_args.push("--proxy".to_string());
        yt_args.push(proxy_url.trim().to_string());
    }
    let cookie_copy = cookie_copy_for(&state, "analyze");
    if let Some(copy) = &cookie_copy {
        yt_args.push("--cookies".to_string());
        yt_args.push(copy.to_string_lossy().to_string());
    }
    yt_args.push(trimmed.clone());

    let ytdlp = resolve_binary("yt-dlp");

    let output = hidden_command(&ytdlp.path)
        .args(&yt_args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await;
    if let Some(copy) = &cookie_copy {
        cookies::remove_run_copy(copy);
    }
    let output = output.map_err(|e| {
        // Ayrıntıda dosya yolu olabilir, gösterimden önce arayüz tarafında sadece kod kullanılır.
        ApiError::new("engine_missing", format!("yt-dlp çalıştırılamadı: {}", e))
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(ApiError::from_ytdlp(&stderr));
    }

    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| ApiError::new("parse", format!("Çıktı okunamadı: {}", e)))?;

    parse_ytdlp_json(&json, &trimmed, "youtube").map_err(|e| ApiError::new("empty", e))
}

// ========================
// İndirme İşlemleri
// ========================

/// Kullanıcı şablonunu (veya eski `filename_template` değerini) yt-dlp `-o` değerine çevirir.
/// Şablon alanları Rust tarafında çözülür, böylece yol güvenliği ve benzersizlik tek yerde kalır.
fn resolve_output_template(request: &DownloadRequest, working_dir: &Path) -> String {
    if request.naming_template.trim().is_empty() {
        return sanitize_output_template(&request.filename_template, &request.video_title);
    }

    let dir = working_dir.to_string_lossy().to_string();
    let input = NamingInput {
        title: &request.video_title,
        format_type: &request.format_type,
        quality: &request.quality,
        ctx: &request.naming,
    };
    let rendered = naming::render_name(&request.naming_template, &input, &dir);
    let tag = naming::quality_label(&request.format_type, &request.quality);
    let unique = naming::reserve_unique(
        &dir,
        &rendered.relative,
        &request.video_id,
        &request.naming.media_id,
        &tag,
    );
    naming::ytdlp_output_template(&unique)
}

/// Bir satırı bayt olarak okuyup kayıplı UTF-8'e çevirir. `lines()` geçersiz UTF-8'de hata verip
/// döngüyü bitirir, okuyucu düşünce boru kapanır ve yt-dlp "Errno 22" ile ölür.
async fn read_lossy_line<R: AsyncBufRead + Unpin>(reader: &mut R, buf: &mut Vec<u8>) -> Option<String> {
    buf.clear();
    match reader.read_until(b'\n', buf).await {
        Ok(0) | Err(_) => None,
        Ok(_) => {
            while matches!(buf.last(), Some(b'\n') | Some(b'\r')) {
                buf.pop();
            }
            Some(String::from_utf8_lossy(buf).into_owned())
        }
    }
}

struct Attempt {
    child: Child,
    final_path: Arc<Mutex<Option<PathBuf>>>,
    err_lines: Arc<Mutex<Vec<String>>>,
}

/// yt-dlp sürecini başlatır ve stdout/stderr okuyucularını bağlar.
fn spawn_attempt(
    app: &AppHandle,
    ytdlp_path: &Path,
    args: &[String],
    working_dir: &Path,
    task_id: &str,
    dest_paths: Arc<Mutex<Vec<PathBuf>>>,
) -> Result<Attempt, String> {
    let mut child = hidden_command(ytdlp_path)
        .args(args)
        .current_dir(working_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("yt-dlp başlatılamadı ({}): {}", ytdlp_path.display(), e))?;

    let stdout = child.stdout.take().ok_or("stdout alınamadı")?;
    let stderr = child.stderr.take().ok_or("stderr alınamadı")?;

    let final_path: Arc<Mutex<Option<PathBuf>>> = Arc::new(Mutex::new(None));
    let err_lines: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));

    // Stderr okuma görevi
    let err_lines_clone = err_lines.clone();
    tokio::spawn(async move {
        let mut reader = BufReader::new(stderr);
        let mut buf = Vec::new();
        while let Some(line) = read_lossy_line(&mut reader, &mut buf).await {
            if let Ok(mut lock) = err_lines_clone.lock() {
                if line.to_lowercase().contains("error") {
                    lock.push(line);
                }
            }
        }
    });

    // Stdout (progress + hedef dosya yolları + nihai çıktı yolu) okuma görevi
    let app_handle = app.clone();
    let vid = task_id.to_string();
    let working_dir_stdout = working_dir.to_path_buf();
    let final_path_clone = final_path.clone();

    tokio::spawn(async move {
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        let mut tracker = ProgressTracker::new();

        while let Some(line) = read_lossy_line(&mut reader, &mut buf).await {
            if tracker.feed_expected(&line) {
                continue;
            }

            if let Some(captured_final) = parse_final_path_line(&line) {
                let p = PathBuf::from(&captured_final);
                let abs = if p.is_absolute() {
                    p
                } else {
                    working_dir_stdout.join(p)
                };
                if let Ok(mut lock) = final_path_clone.lock() {
                    *lock = Some(abs);
                }
                continue;
            }

            if let Some(dest) = parse_destination_line(&line) {
                let p = PathBuf::from(&dest);
                let abs = if p.is_absolute() {
                    p
                } else {
                    working_dir_stdout.join(p)
                };
                if let Ok(mut lock) = dest_paths.lock() {
                    if !lock.contains(&abs) {
                        lock.push(abs);
                    }
                }
                continue;
            }

            if let Some(payload) = tracker.feed(&line, &vid) {
                {
                    let state = app_handle.state::<AppState>();
                    if let Ok(mut snaps) = state.task_snapshots.lock() {
                        if let Some(s) = snaps.iter_mut().find(|t| t.id == vid) {
                            if s.status == "downloading" {
                                s.percent = payload.percent;
                                s.speed = payload.speed.clone();
                                s.eta = payload.eta.clone();
                            }
                        }
                    };
                }
                let _ = app_handle.emit("download-progress", &payload);
            }
        }
    });

    Ok(Attempt {
        child,
        final_path,
        err_lines,
    })
}

/// Süreci sonlandırır. İptalde yarım dosyaları da temizler.
async fn stop_child(
    child: &mut Child,
    is_cancel: bool,
    dest_paths: &Arc<Mutex<Vec<PathBuf>>>,
    cleanup_hint: &Path,
) {
    #[cfg(windows)]
    {
        if let Some(id) = child.id() {
            let _ = hidden_std_command("taskkill")
                .args(["/F", "/T", "/PID", &id.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .output();
        }
    }

    let _ = child.kill().await;
    let _ = child.wait().await;
    finish_stop(is_cancel, dest_paths, cleanup_hint).await;
}

async fn finish_stop(
    is_cancel: bool,
    dest_paths: &Arc<Mutex<Vec<PathBuf>>>,
    cleanup_hint: &Path,
) {
    if !is_cancel {
        return;
    }
    // İşletim sisteminin dosya kilitlerini bırakması için kısa bekleme
    tokio::time::sleep(Duration::from_millis(600)).await;

    let mut paths_to_delete: Vec<PathBuf> = dest_paths
        .lock()
        .ok()
        .map(|p| p.clone())
        .unwrap_or_default();
    // `--print` sessiz modu "Destination" satırlarını gizler. Şablondan türetilen ön eki
    // (`Ad.`) kullanarak yarım `.part`/`.ytdl` dosyaları yine bulunur.
    if paths_to_delete.is_empty() {
        paths_to_delete.push(cleanup_hint.to_path_buf());
    }

    for abs_dest in paths_to_delete {
        cleanup_download_artifacts(&abs_dest).await;
    }
}

/// Belirtilen süre boyunca bekler. Bu sırada duraklat/iptal gelirse `Some(is_cancel)` döner.
async fn wait_or_stop(rx: &mut oneshot::Receiver<bool>, dur: Duration) -> Option<bool> {
    tokio::select! {
        _ = tokio::time::sleep(dur) => None,
        r = &mut *rx => Some(r.unwrap_or(false)),
    }
}

/// `Klasör/Ad.%(ext)s` şablonundan, iptalde temizlenecek dosyaların ortak önekini (`.../Ad.`) üretir.
fn cleanup_prefix(working_dir: &Path, template: &str) -> PathBuf {
    let stem = template.replace(".%(ext)s", ".").replace("%%", "%");
    working_dir.join(stem)
}

enum Outcome {
    Exited(std::io::Result<std::process::ExitStatus>),
    Stopped(bool),
}

struct SuperviseCtx {
    app: AppHandle,
    request: DownloadRequest,
    ytdlp_path: PathBuf,
    ffmpeg_loc: Option<PathBuf>,
    working_dir: PathBuf,
    task_id: String,
}

fn emit_error(app: &AppHandle, task_id: &str, message: &str) {
    app.state::<AppState>()
        .record_log("error", "download", message);
    let class = classify_error(message);
    let _ = app.emit(
        "download-error",
        serde_json::json!({
            "videoId": task_id,
            "error": message,
            "code": class.code,
            "retryable": class.retryable,
            "needsCookies": class.needs_cookies,
        }),
    );
}

/// İndirmeyi başından sonuna yönetir: yt-dlp'yi çalıştırır, altyazı kaynaklı HTTP 429 gibi
/// hatalarda kademeli geri çekilir (aynı strateji, yalnızca elle altyazı, altyazısız) ve
/// duraklat/iptal isteklerini her aşamada dinler.
async fn supervise(ctx: SuperviseCtx, mut rx: oneshot::Receiver<bool>) {
    let SuperviseCtx {
        app,
        mut request,
        ytdlp_path,
        ffmpeg_loc,
        working_dir,
        task_id,
    } = ctx;

    // Spotify parçasını indirmeye başlamadan önce 2 geçişli akıllı süre/-Topic eşleştiricisiyle çöz
    let needs_spotify_match = request.video_url.starts_with("ytsearch")
        || parse_spotify_url(&request.video_url).is_some();
    if needs_spotify_match {
        let sp_artist = if !request.naming.channel.trim().is_empty() {
            request.naming.channel.clone()
        } else {
            String::new()
        };
        let sp_title = request.video_title.clone();
        let sp_dur = request.naming.duration;
        let cookie_opt = if request.cookies_file.trim().is_empty() {
            None
        } else {
            Some(Path::new(request.cookies_file.as_str()))
        };

        let matched = tokio::select! {
            res = resolve_best_youtube_url(
                &ytdlp_path,
                &sp_artist,
                &sp_title,
                sp_dur as f64,
                &request.proxy_url,
                cookie_opt,
            ) => res,
            r = &mut rx => {
                let is_cancel = r.unwrap_or(false);
                if is_cancel {
                    naming::release_reservation(&task_id);
                }
                remove_active(&app, &task_id);
                return;
            }
        };

        if let Some(best_url) = matched {
            request.video_url = best_url;
        } else if parse_spotify_url(&request.video_url).is_some() {
            // Doğrudan Spotify track URL'si gelmişse ama akıllı arama boş döndüyse ytsearch1 yedeğine düş
            request.video_url = crate::core::spotify::build_yt_search_query(&sp_artist, &sp_title);
        }
    }

    let dest_paths: Arc<Mutex<Vec<PathBuf>>> = Arc::new(Mutex::new(Vec::new()));
    let cleanup_hint = cleanup_prefix(&working_dir, &request.filename_template);
    let subtitles_wanted = request.download_subtitles && request.format_type == "video";
    let mut policy = SubtitlePolicy::Full;
    let mut rate_limit_hits: u32 = 0;
    let mut warning: Option<&'static str> = None;

    // Başka bir görev altyazı sınırına takıldıysa aynı sunucuya hemen tekrar vurma.
    if subtitles_wanted {
        let remaining = subtitle_cooldown_remaining();
        if remaining > Duration::from_secs(90) {
            policy = SubtitlePolicy::Off;
            warning = Some("subtitles_skipped");
        } else if !remaining.is_zero() {
            if let Some(is_cancel) = wait_or_stop(&mut rx, remaining).await {
                finish_stop(is_cancel, &dest_paths, &cleanup_hint).await;
                if is_cancel {
                    naming::release_reservation(&task_id);
                }
                remove_active(&app, &task_id);
                return;
            }
        }
    }

    loop {
        let args = build_download_args_with(&request, ffmpeg_loc.as_deref(), policy);
        let mut attempt = match spawn_attempt(
            &app,
            &ytdlp_path,
            &args,
            &working_dir,
            &task_id,
            dest_paths.clone(),
        ) {
            Ok(a) => a,
            Err(e) => {
                naming::release_reservation(&task_id);
                emit_error(&app, &task_id, &e);
                break;
            }
        };

        let outcome = tokio::select! {
            r = attempt.child.wait() => Outcome::Exited(r),
            r = &mut rx => Outcome::Stopped(r.unwrap_or(false)),
        };

        match outcome {
            Outcome::Stopped(is_cancel) => {
                stop_child(&mut attempt.child, is_cancel, &dest_paths, &cleanup_hint).await;
                if is_cancel {
                    naming::release_reservation(&task_id);
                }
                break;
            }
            Outcome::Exited(Ok(status)) if status.success() => {
                // Nihai dosya yolunu belirle (FINAL_PATH > son dest_path > working_dir)
                let resolved_file = attempt
                    .final_path
                    .lock()
                    .ok()
                    .and_then(|g| g.clone())
                    .or_else(|| dest_paths.lock().ok().and_then(|g| g.last().cloned()))
                    .unwrap_or_else(|| working_dir.clone());

                if let Some(code) = warning {
                    app.state::<AppState>().record_log(
                        "warn",
                        "download",
                        &format!("Altyazı tam alınamadı ({}), video indirildi.", code),
                    );
                }
                let _ = app.emit(
                    "download-complete",
                    serde_json::json!({
                        "videoId": task_id,
                        "filePath": resolved_file.to_string_lossy(),
                        "warning": warning,
                    }),
                );
                break;
            }
            Outcome::Exited(Ok(_)) => {
                let errors: Vec<String> = attempt
                    .err_lines
                    .lock()
                    .ok()
                    .map(|l| l.clone())
                    .unwrap_or_default();
                let joined = errors.join(" | ");

                if subtitles_wanted {
                    if let Some(kind) = classify_subtitle_failure(&joined) {
                        if kind == SubtitleFailure::RateLimited {
                            rate_limit_hits += 1;
                            note_subtitle_rate_limit(Duration::from_secs(60));
                        }
                        if let Some((next, wait_secs)) =
                            next_subtitle_step(policy, rate_limit_hits, kind)
                        {
                            app.state::<AppState>().record_log(
                                "warn",
                                "download",
                                &format!(
                                    "Altyazı hatası, strateji {:?} -> {:?}, {} sn bekleniyor: {}",
                                    policy, next, wait_secs, joined
                                ),
                            );
                            if next != policy {
                                warning = Some(match next {
                                    SubtitlePolicy::Off => "subtitles_skipped",
                                    _ => "subtitles_manual_only",
                                });
                            }
                            if next == SubtitlePolicy::Off && kind == SubtitleFailure::RateLimited
                            {
                                note_subtitle_rate_limit(Duration::from_secs(300));
                            }
                            policy = next;
                            if wait_secs > 0 {
                                if let Some(is_cancel) =
                                    wait_or_stop(&mut rx, Duration::from_secs(wait_secs)).await
                                {
                                    finish_stop(is_cancel, &dest_paths, &cleanup_hint).await;
                                    if is_cancel {
                                        naming::release_reservation(&task_id);
                                    }
                                    break;
                                }
                            }
                            continue;
                        }
                    }
                }

                naming::release_reservation(&task_id);
                let message = if joined.is_empty() {
                    "İndirme başarısız oldu".to_string()
                } else {
                    joined
                };
                emit_error(&app, &task_id, &message);
                break;
            }
            Outcome::Exited(Err(e)) => {
                naming::release_reservation(&task_id);
                emit_error(&app, &task_id, &format!("Process hatası: {}", e));
                break;
            }
        }
    }

    remove_active(&app, &task_id);
}

fn remove_active(app: &AppHandle, task_id: &str) {
    let state = app.state::<AppState>();
    if let Ok(mut active) = state.active_downloads.lock() {
        active.remove(task_id);
    };
}

#[command]
pub async fn start_download(app: AppHandle, mut request: DownloadRequest) -> Result<(), String> {
    let task_id = request.video_id.clone();

    let working_dir = if request.output_dir.trim().is_empty() {
        dirs::download_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("."))
    } else {
        PathBuf::from(&request.output_dir)
    };

    if let Err(e) = std::fs::create_dir_all(&working_dir) {
        return Err(format!("Klasör oluşturulamadı ({}): {}", working_dir.display(), e));
    }

    request.filename_template = resolve_output_template(&request, &working_dir);
    request.naming_template = String::new();

    let ytdlp = resolve_binary("yt-dlp");
    let ffmpeg_loc = resolve_ffmpeg_location();

    // İptal / duraklatma kanalı oluştur ve state'e kaydet
    let (tx, rx) = oneshot::channel::<bool>();
    {
        let state = app.state::<AppState>();
        let mut active = state
            .active_downloads
            .lock()
            .map_err(|e| format!("State lock hatası: {}", e))?;
        // Aynı task_id ile eski bir süreç kalmışsa önce temizle
        if let Some(old_tx) = active.insert(task_id.clone(), tx) {
            let _ = old_tx.send(false);
        }
    }

    // Çerez kullanımı açıksa bu indirmeye özel bir kopya ver, bitince sil.
    let cookie_copy = cookie_copy_for(&app.state::<AppState>(), &task_id);
    request.cookies_file = cookie_copy
        .as_ref()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let guard_app = app.clone();
    let guard_id = task_id.clone();
    let job = tokio::spawn(async move {
        supervise(
            SuperviseCtx {
                app,
                request,
                ytdlp_path: ytdlp.path,
                ffmpeg_loc,
                working_dir,
                task_id,
            },
            rx,
        )
        .await;
        if let Some(copy) = cookie_copy {
            cookies::remove_run_copy(&copy);
        }
    });

    // Beklenmeyen bir panik, görevi sonsuza kadar "indiriliyor" bırakmasın.
    tokio::spawn(async move {
        if let Err(join_err) = job.await {
            if join_err.is_panic() {
                remove_active(&guard_app, &guard_id);
                emit_error(
                    &guard_app,
                    &guard_id,
                    "İndirme görevi beklenmedik şekilde durdu (dahili hata).",
                );
            }
        }
    });

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn lossy_reader_survives_invalid_utf8_and_keeps_reading() {
        // cp1254'te "Ü" 0xDC bayttır ve geçerli UTF-8 değildir.
        let data: &[u8] = b"download: 1.0%@@@x\xDCy\r\nFINAL_PATH:a\xDDb\nlast";
        let mut reader = BufReader::new(data);
        let mut buf = Vec::new();
        let first = read_lossy_line(&mut reader, &mut buf).await.unwrap();
        assert!(first.starts_with("download: 1.0%@@@x") && first.ends_with('y'));
        let second = read_lossy_line(&mut reader, &mut buf).await.unwrap();
        assert!(second.starts_with("FINAL_PATH:a") && second.ends_with('b'));
        assert_eq!(read_lossy_line(&mut reader, &mut buf).await.unwrap(), "last");
        assert!(read_lossy_line(&mut reader, &mut buf).await.is_none());
    }

    #[test]
    fn derives_cleanup_prefix_from_output_template() {
        let p = cleanup_prefix(Path::new("C:/Dl"), "Liste/007 - 100%% Saf.%(ext)s");
        assert_eq!(p, Path::new("C:/Dl").join("Liste/007 - 100% Saf."));
        assert_eq!(p.file_name().unwrap().to_string_lossy(), "007 - 100% Saf.");
    }
}

/// İptal edilen bir indirmeye ait yarım kalmış dosyaları güvenli biçimde temizler.
async fn cleanup_download_artifacts(abs_dest: &PathBuf) {
    let base_str = abs_dest.to_string_lossy();
    let candidates = [
        abs_dest.clone(),
        PathBuf::from(format!("{}.part", base_str)),
        PathBuf::from(format!("{}.ytdl", base_str)),
        PathBuf::from(format!("{}.temp", base_str)),
    ];

    for path in &candidates {
        let _ = tokio::fs::remove_file(path).await;
    }

    // Aynı klasörde `<dosya_adı>.part-Frag*` veya `<stem>.f*.part` kalıntılarını da temizle
    if let (Some(parent), Some(fname)) = (abs_dest.parent(), abs_dest.file_name()) {
        let fname_str = fname.to_string_lossy();
        if let Ok(mut rd) = tokio::fs::read_dir(parent).await {
            while let Ok(Some(entry)) = rd.next_entry().await {
                let entry_name = entry.file_name().to_string_lossy().to_string();
                if entry_name.starts_with(&*fname_str)
                    && (entry_name.ends_with(".part")
                        || entry_name.contains(".part-Frag")
                        || entry_name.ends_with(".ytdl"))
                {
                    let _ = tokio::fs::remove_file(entry.path()).await;
                }
            }
        }
    }
}

#[command]
pub async fn cancel_download(
    video_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let mut active = state
        .active_downloads
        .lock()
        .map_err(|e| format!("State lock hatası: {}", e))?;
    if let Some(target_sender) = active.remove(&video_id) {
        let _ = target_sender.send(true); // true = İptal (Kill + Temizlik)
    }
    Ok(())
}

#[command]
pub async fn pause_download(
    video_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let mut active = state
        .active_downloads
        .lock()
        .map_err(|e| format!("State lock hatası: {}", e))?;
    if let Some(target_sender) = active.remove(&video_id) {
        let _ = target_sender.send(false); // false = Duraklat (Kill, .part korunur)
    }
    Ok(())
}
