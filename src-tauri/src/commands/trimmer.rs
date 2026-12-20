use crate::core::binaries::{hidden_command, hidden_std_command, resolve_binary};
use crate::state::AppState;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tauri::{command, AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::oneshot;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaProbeInfo {
    pub path: String,
    pub filename: String,
    pub duration: f64,
    pub size_bytes: u64,
    pub has_video: bool,
    pub has_audio: bool,
    pub extension: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrimRequest {
    pub job_id: String,
    pub input_path: String,
    pub output_path: String,
    pub start_time: f64,
    pub end_time: f64,
    pub output_format: String, // "copy" | "mp4" | "mkv" | "webm" | "mp3" | "m4a" | "wav" | "gif"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrimProgressPayload {
    pub job_id: String,
    pub percent: f64,
    pub current_time: f64,
    pub status: String,
}

/// FFmpeg stderr çıktısından `Duration: HH:MM:SS.xx` ve akış tiplerini ayrıştırır.
pub fn parse_ffmpeg_probe_output(stderr: &str) -> (f64, bool, bool) {
    let dur_re = Regex::new(r"Duration:\s*(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?").ok();
    let duration = dur_re
        .and_then(|re| re.captures(stderr))
        .map(|caps| {
            let h: f64 = caps.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0.0);
            let m: f64 = caps.get(2).and_then(|m| m.as_str().parse().ok()).unwrap_or(0.0);
            let s: f64 = caps.get(3).and_then(|m| m.as_str().parse().ok()).unwrap_or(0.0);
            let frac_str = caps.get(4).map(|m| m.as_str()).unwrap_or("0");
            let frac: f64 = format!("0.{}", frac_str).parse().unwrap_or(0.0);
            h * 3600.0 + m * 60.0 + s + frac
        })
        .unwrap_or(0.0);

    let has_video = stderr.contains("Video:") && !stderr.contains("Video: mjpeg")
        || stderr.lines().any(|l| l.contains("Video:") && !l.contains("attached pic"));
    let has_audio = stderr.contains("Audio:");

    (duration, has_video, has_audio)
}

/// FFmpeg `-progress pipe:1` çıktısından `out_time_us=<microseconds>` değerini ayrıştırır.
pub fn parse_ffmpeg_progress_line(line: &str, total_duration: f64, job_id: &str) -> Option<TrimProgressPayload> {
    if let Some(us_str) = line.trim().strip_prefix("out_time_us=") {
        if let Ok(us) = us_str.parse::<i64>() {
            if us < 0 {
                return None;
            }
            let current_time = (us as f64) / 1_000_000.0;
            let percent = if total_duration > 0.0 {
                (current_time / total_duration * 100.0).clamp(0.0, 99.5)
            } else {
                0.0
            };
            return Some(TrimProgressPayload {
                job_id: job_id.to_string(),
                percent,
                current_time,
                status: "trimming".to_string(),
            });
        }
    }
    None
}

/// FFmpeg kırpma argümanlarını saf fonksiyon olarak üretir (test edilebilir).
pub fn build_trim_args(request: &TrimRequest, final_output: &Path) -> Vec<String> {
    let duration = (request.end_time - request.start_time).max(0.1);
    let mut args = vec![
        "-y".to_string(),
        "-ss".to_string(),
        format!("{:.3}", request.start_time),
        "-i".to_string(),
        request.input_path.clone(),
        "-t".to_string(),
        format!("{:.3}", duration),
    ];

    match request.output_format.to_lowercase().as_str() {
        "copy" => {
            args.extend(["-c".into(), "copy".into()]);
        }
        "mp3" => {
            args.extend([
                "-vn".into(),
                "-acodec".into(),
                "libmp3lame".into(),
                "-b:a".into(),
                "320k".into(),
            ]);
        }
        "m4a" => {
            args.extend([
                "-vn".into(),
                "-acodec".into(),
                "aac".into(),
                "-b:a".into(),
                "256k".into(),
            ]);
        }
        "wav" => {
            args.extend(["-vn".into(), "-acodec".into(), "pcm_s16le".into()]);
        }
        "gif" => {
            args.extend([
                "-vf".into(),
                "fps=15,scale=640:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse".into(),
                "-loop".into(),
                "0".into(),
            ]);
        }
        "webm" => {
            args.extend([
                "-c:v".into(),
                "libvpx-vp9".into(),
                "-crf".into(),
                "30".into(),
                "-b:v".into(),
                "0".into(),
                "-c:a".into(),
                "libopus".into(),
            ]);
        }
        "mkv" | "mp4" | _ => {
            args.extend([
                "-c:v".into(),
                "libx264".into(),
                "-preset".into(),
                "fast".into(),
                "-crf".into(),
                "20".into(),
                "-c:a".into(),
                "aac".into(),
                "-b:a".into(),
                "192k".into(),
            ]);
        }
    }

    args.extend([
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        final_output.to_string_lossy().to_string(),
    ]);

    args
}

/// Çıktı yolu boş verilmişse kaynak dosya adından `_trimmed.<ext>` üretir.
pub fn resolve_trim_output_path(request: &TrimRequest) -> PathBuf {
    if !request.output_path.trim().is_empty() {
        return PathBuf::from(&request.output_path);
    }

    let input = Path::new(&request.input_path);
    let parent = input.parent().unwrap_or_else(|| Path::new("."));
    let stem = input
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("trimmed");
    let ext = if request.output_format.eq_ignore_ascii_case("copy") {
        input
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("mp4")
            .to_string()
    } else {
        request.output_format.to_lowercase()
    };

    parent.join(format!("{}_trimmed.{}", stem, ext))
}

/// Yerel ses/video dosyasının süre, boyut ve akış bilgilerini okur.
#[command]
pub async fn probe_media(app: AppHandle, path: String) -> Result<MediaProbeInfo, String> {
    let input_path = PathBuf::from(&path);
    if !input_path.is_file() {
        return Err(format!("Dosya bulunamadı: {}", path));
    }

    // Önizleme oynatıcısı yalnızca kullanıcının seçtiği bu dosyayı `asset://` ile okuyabilir.
    app.asset_protocol_scope()
        .allow_file(&input_path)
        .map_err(|e| format!("Önizleme izni verilemedi: {}", e))?;

    let metadata = std::fs::metadata(&input_path)
        .map_err(|e| format!("Dosya bilgisi okunamadı: {}", e))?;

    let ffmpeg = resolve_binary("ffmpeg");
    let output = hidden_command(&ffmpeg.path)
        .args(["-hide_banner", "-i", &path])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("FFmpeg çalıştırılamadı ({}): {}", ffmpeg.path.display(), e))?;

    // FFmpeg -i çıktı dosyası olmadan non-zero döner ama stderr'de tüm metadata bulunur
    let stderr = String::from_utf8_lossy(&output.stderr);
    let (duration, has_video, has_audio) = parse_ffmpeg_probe_output(&stderr);

    if duration <= 0.0 {
        return Err("Dosya süresi okunamadı. Geçerli bir ses veya video dosyası seçin.".to_string());
    }

    let filename = input_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("media")
        .to_string();
    let extension = input_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    Ok(MediaProbeInfo {
        path,
        filename,
        duration,
        size_bytes: metadata.len(),
        has_video,
        has_audio,
        extension,
    })
}

/// Medya dosyasını FFmpeg ile asenkron kırpar ve canlı `trim-progress` event'i yayınlar.
#[command]
pub async fn trim_media(app: AppHandle, request: TrimRequest) -> Result<String, String> {
    if !Path::new(&request.input_path).is_file() {
        return Err(format!("Kaynak dosya bulunamadı: {}", request.input_path));
    }
    if request.start_time < 0.0 || request.end_time <= request.start_time {
        return Err("Bitiş süresi başlangıç süresinden büyük olmalıdır.".to_string());
    }

    let final_output = resolve_trim_output_path(&request);
    if let Some(parent) = final_output.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Çıktı klasörü oluşturulamadı: {}", e))?;
    }

    let total_duration = request.end_time - request.start_time;
    let args = build_trim_args(&request, &final_output);
    let ffmpeg = resolve_binary("ffmpeg");

    let mut child = hidden_command(&ffmpeg.path)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("FFmpeg başlatılamadı ({}): {}", ffmpeg.path.display(), e))?;

    let stdout = child.stdout.take().ok_or("FFmpeg stdout alınamadı")?;
    let stderr = child.stderr.take().ok_or("FFmpeg stderr alınamadı")?;

    let err_tail = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let err_tail_clone = err_tail.clone();
    tokio::spawn(async move {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Ok(mut lock) = err_tail_clone.lock() {
                if lock.len() > 20 {
                    lock.remove(0);
                }
                lock.push(line);
            }
        }
    });

    let app_progress = app.clone();
    let job_id_progress = request.job_id.clone();
    tokio::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Some(payload) = parse_ffmpeg_progress_line(&line, total_duration, &job_id_progress) {
                let _ = app_progress.emit("trim-progress", &payload);
            }
        }
    });

    let (tx, rx) = oneshot::channel::<()>();
    {
        let state = app.state::<AppState>();
        let mut trims = state
            .active_trims
            .lock()
            .map_err(|e| format!("State lock hatası: {}", e))?;
        trims.insert(request.job_id.clone(), tx);
    }

    let output_str = final_output.to_string_lossy().to_string();
    let app_complete = app.clone();
    let job_id = request.job_id.clone();
    let output_clone = final_output.clone();

    tokio::spawn(async move {
        tokio::select! {
            result = child.wait() => {
                match result {
                    Ok(status) if status.success() => {
                        let _ = app_complete.emit("trim-progress", TrimProgressPayload {
                            job_id: job_id.clone(),
                            percent: 100.0,
                            current_time: total_duration,
                            status: "completed".to_string(),
                        });
                        let _ = app_complete.emit("trim-complete", serde_json::json!({
                            "jobId": job_id,
                            "outputPath": output_clone.to_string_lossy()
                        }));
                    }
                    Ok(_) => {
                        let msg = err_tail
                            .lock()
                            .ok()
                            .and_then(|l| l.last().cloned())
                            .unwrap_or_else(|| "FFmpeg kırpma işlemi başarısız oldu".to_string());
                        app_complete
                            .state::<AppState>()
                            .record_log("error", "trimmer", &msg);
                        let _ = app_complete.emit("trim-error", serde_json::json!({
                            "jobId": job_id,
                            "error": msg
                        }));
                    }
                    Err(e) => {
                        let _ = app_complete.emit("trim-error", serde_json::json!({
                            "jobId": job_id,
                            "error": format!("FFmpeg süreç hatası: {}", e)
                        }));
                    }
                }
            }
            _ = rx => {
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
                let _ = tokio::fs::remove_file(&output_clone).await;
                let _ = app_complete.emit("trim-error", serde_json::json!({
                    "jobId": job_id,
                    "error": "Kırpma işlemi iptal edildi"
                }));
            }
        }

        let state = app_complete.state::<AppState>();
        if let Ok(mut trims) = state.active_trims.lock() {
            trims.remove(&job_id);
        };
    });

    Ok(output_str)
}

#[command]
pub async fn cancel_trim(
    job_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let mut trims = state
        .active_trims
        .lock()
        .map_err(|e| format!("State lock hatası: {}", e))?;
    if let Some(tx) = trims.remove(&job_id) {
        let _ = tx.send(());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ffmpeg_duration_and_streams() {
        let sample = r#"
Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'demo.mp4':
  Duration: 00:03:45.50, start: 0.000000, bitrate: 1500 kb/s
  Stream #0:0[0x1](und): Video: h264 (High), yuv420p, 1920x1080
  Stream #0:1[0x2](eng): Audio: aac (LC), 48000 Hz, stereo
"#;
        let (dur, has_v, has_a) = parse_ffmpeg_probe_output(sample);
        assert!((dur - 225.5).abs() < 0.01);
        assert!(has_v);
        assert!(has_a);
    }

    #[test]
    fn parses_ffmpeg_progress_out_time_us() {
        let p = parse_ffmpeg_progress_line("out_time_us=15000000", 30.0, "job1").unwrap();
        assert!((p.percent - 50.0).abs() < 0.1);
        assert!((p.current_time - 15.0).abs() < 0.01);
    }

    #[test]
    fn builds_gif_and_copy_trim_args() {
        let req_gif = TrimRequest {
            job_id: "j1".into(),
            input_path: "C:\\in.mp4".into(),
            output_path: "".into(),
            start_time: 10.0,
            end_time: 15.5,
            output_format: "gif".into(),
        };
        let out = resolve_trim_output_path(&req_gif);
        assert!(out.to_string_lossy().ends_with("in_trimmed.gif"));

        let args = build_trim_args(&req_gif, &out);
        assert!(args.contains(&"-vf".to_string()));
        assert!(args.iter().any(|a| a.contains("palettegen")));

        let req_copy = TrimRequest {
            output_format: "copy".into(),
            ..req_gif
        };
        let out_copy = resolve_trim_output_path(&req_copy);
        assert!(out_copy.to_string_lossy().ends_with("in_trimmed.mp4"));
        let copy_args = build_trim_args(&req_copy, &out_copy);
        assert!(copy_args.contains(&"copy".to_string()));
    }
}
