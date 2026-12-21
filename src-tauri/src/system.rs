//! Pencere yaşam döngüsü, sistem tepsisi, Windows ile başlatma ve RAM tasarrufu.
//!
//! Tepsiye küçülen uygulama köprüyü, pano izlemeyi ve indirmeleri Rust tarafında sürdürür.
//! RAM tasarrufu açıkken ve kuyruk boşken WebView2 penceresi tamamen yok edilir, gerektiğinde
//! (tepsi tıklaması, eklenti isteği) yeniden oluşturulur.

use crate::state::{AppState, BridgeTaskSnapshot};
use serde::Serialize;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{command, AppHandle, Emitter, Manager, State, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt;

pub const MAIN_LABEL: &str = "main";
pub const AUTOSTART_ARG: &str = "--autostart";
/// Gizli pencerenin bellekten kaldırılması için boşta beklenecek süre.
const RAM_SAVER_IDLE: Duration = Duration::from_secs(20);
const RAM_SAVER_BUSY_RECHECK: Duration = Duration::from_secs(15);
const MAX_PENDING_UI_EVENTS: usize = 100;

/// WebView2'nin yerel masaüstü uygulamasında kullanılmayan arka plan Edge servislerini kapatır.
/// Donanım hızlandırmaya dokunulmaz, böylece arayüz akıcılığı (60 FPS) korunur.
#[cfg(target_os = "windows")]
const WEBVIEW2_LEAN_ARGS: &str = "--disable-background-networking --disable-component-update --disable-default-apps --disable-sync --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Windows'ta kullanılmayan çalışma kümesi sayfalarını işletim sistemine geri bırakır.
/// Yalnızca pencere gizlenip boşaltıldığında veya penceresiz tepsi açılışında çağrılır.
#[cfg(target_os = "windows")]
pub fn trim_process_working_set() {
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn SetProcessWorkingSetSize(
            h_process: isize,
            dw_minimum_working_set_size: usize,
            dw_maximum_working_set_size: usize,
        ) -> i32;
    }
    unsafe {
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn trim_process_working_set() {}

/// Windows ile başlatma sırasında mı açıldık?
pub fn launched_by_autostart() -> bool {
    std::env::args().any(|a| a == AUTOSTART_ARG)
}

/// Kuyrukta tamamlanmamış, bekleyen, duraklatılmış veya hatalı iş yoksa `true`. Bu işler yalnızca
/// arayüz belleğinde tutulduğu için pencere yok edilince kaybolurlardı.
pub fn queue_is_idle(tasks: &[BridgeTaskSnapshot]) -> bool {
    tasks
        .iter()
        .all(|t| t.status == "completed" || t.status == "cancelled")
}

fn read_idle(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    let tasks_idle = state
        .task_snapshots
        .lock()
        .map(|t| queue_is_idle(&t))
        .unwrap_or(false);
    let downloads_idle = state
        .active_downloads
        .lock()
        .map(|a| a.is_empty())
        .unwrap_or(false);
    let trims_idle = state
        .active_trims
        .lock()
        .map(|a| a.is_empty())
        .unwrap_or(false);
    tasks_idle && downloads_idle && trims_idle
}

fn settings_flags(app: &AppHandle) -> (bool, bool) {
    let state = app.state::<AppState>();
    state
        .settings
        .lock()
        .map(|s| (s.close_to_tray || s.minimize_to_tray, s.ram_saver))
        .unwrap_or((false, false))
}

/// Ana pencereyi oluşturur (yoksa). `visible=false` ile arka planda, kullanıcıya göstermeden.
pub fn ensure_main_window(app: &AppHandle, visible: bool) -> Result<(), String> {
    if app.get_webview_window(MAIN_LABEL).is_some() {
        return Ok(());
    }
    let cfg = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN_LABEL)
        .cloned()
        .ok_or_else(|| "Pencere yapılandırması bulunamadı".to_string())?;
    let state = app.state::<AppState>();
    state.frontend_ready.store(false, Ordering::SeqCst);
    let mut builder = WebviewWindowBuilder::from_config(app, &cfg)
        .map_err(|e| format!("Pencere hazırlanamadı: {}", e))?
        .visible(visible);
    #[cfg(target_os = "windows")]
    {
        builder = builder.additional_browser_args(WEBVIEW2_LEAN_ARGS);
    }
    builder
        .build()
        .map_err(|e| format!("Pencere oluşturulamadı: {}", e))?;
    if !visible {
        if let Ok(mut h) = state.hidden_since.lock() {
            *h = Some(Instant::now());
        }
        state.ram_saver_notify.notify_one();
    }
    Ok(())
}

/// Pencereyi gösterir ve öne getirir. Yok edilmişse yeniden oluşturur.
pub fn show_main_window(app: &AppHandle) {
    if let Err(e) = ensure_main_window(app, true) {
        app.state::<AppState>().record_log("error", "window", &e);
        return;
    }
    if let Some(win) = app.get_webview_window(MAIN_LABEL) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
    let state = app.state::<AppState>();
    if let Ok(mut h) = state.hidden_since.lock() {
        *h = None;
    }
    state.ram_saver_notify.notify_one();
}

/// Pencereyi tepsiye gizler (RAM tasarrufu için olay tabanlı sayaç başlar).
pub fn hide_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(MAIN_LABEL) {
        let _ = win.hide();
    }
    let state = app.state::<AppState>();
    if let Ok(mut h) = state.hidden_since.lock() {
        *h = Some(Instant::now());
    }
    state.ram_saver_notify.notify_one();
}

/// Arayüze olay iletir. Arayüz hazır değilse (pencere yok veya yeni açılıyor) kuyruğa alır,
/// gerekirse görünmeyen bir pencere oluşturur ve `frontend_ready` gelince teslim eder.
pub fn deliver_ui_event<S: Serialize>(app: &AppHandle, name: &str, payload: &S, create_if_missing: bool) {
    let state = app.state::<AppState>();
    let ready = state.frontend_ready.load(Ordering::SeqCst)
        && app.get_webview_window(MAIN_LABEL).is_some();
    if ready {
        let _ = app.emit(name, payload);
        return;
    }
    let Ok(value) = serde_json::to_value(payload) else {
        return;
    };
    if app.get_webview_window(MAIN_LABEL).is_none() && !create_if_missing {
        return;
    }
    if let Ok(mut q) = state.pending_ui_events.lock() {
        if q.len() >= MAX_PENDING_UI_EVENTS {
            q.remove(0);
        }
        q.push((name.to_string(), value));
    }
    if let Err(e) = ensure_main_window(app, false) {
        state.record_log("error", "window", &e);
    }
}

/// Arayüz tüm olay dinleyicilerini kurduğunda çağrılır, bekleyen olayları teslim eder.
#[command]
pub async fn frontend_ready(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.frontend_ready.store(true, Ordering::SeqCst);
    let pending = state
        .pending_ui_events
        .lock()
        .map(|mut q| std::mem::take(&mut *q))
        .unwrap_or_default();
    for (name, payload) in pending {
        let _ = app.emit(&name, payload);
    }
    Ok(())
}

/// Tepsi tooltip'ini canlı indirme sayısıyla günceller.
pub fn update_tray_tooltip(app: &AppHandle, tasks: &[BridgeTaskSnapshot]) {
    let Some(tray) = app.tray_by_id("main") else {
        return;
    };
    let active = tasks
        .iter()
        .filter(|t| t.status == "downloading" || t.status == "queued")
        .count();
    let lang_tr = app
        .state::<AppState>()
        .settings
        .lock()
        .map(|s| s.language != "en")
        .unwrap_or(true);
    // Her ilerleme tikinde sistem tepsisini yeniden boyamamak için yalnızca sayı değişince güncelle.
    static LAST_ACTIVE: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(usize::MAX);
    if LAST_ACTIVE.swap(active, Ordering::Relaxed) == active {
        return;
    }
    let text = match (active, lang_tr) {
        (0, _) => "CrabDL".to_string(),
        (n, true) => format!("CrabDL: {} indirme sürüyor", n),
        (n, false) => format!("CrabDL: {} downloading", n),
    };
    let _ = tray.set_tooltip(Some(text));
}

/// Çıkıştan önce aktif indirmeleri duraklatır, `.part` dosyaları korunur ve sonra devam eder.
pub fn pause_all_active(app: &AppHandle) {
    let state = app.state::<AppState>();
    let senders: Vec<_> = state
        .active_downloads
        .lock()
        .map(|mut m| m.drain().map(|(_, tx)| tx).collect())
        .unwrap_or_default();
    for tx in senders {
        let _ = tx.send(false);
    }
}

pub fn setup_tray(app: &AppHandle) -> Result<(), String> {
    let lang_tr = app
        .state::<AppState>()
        .settings
        .lock()
        .map(|s| s.language != "en")
        .unwrap_or(true);
    let (open_label, quit_label) = if lang_tr {
        ("Pencereyi aç", "Çıkış")
    } else {
        ("Open window", "Quit")
    };
    let open = MenuItem::with_id(app, "tray_open", open_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let quit = MenuItem::with_id(app, "tray_quit", quit_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let menu = Menu::with_items(app, &[&open, &quit]).map_err(|e| e.to_string())?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("CrabDL")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_open" => show_main_window(app),
            "tray_quit" => {
                pause_all_active(app);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app).map_err(|e| e.to_string())?;
    Ok(())
}

/// Boşta ve gizliyken pencereyi bellekten kaldırır (olay tabanlı RAM tasarrufu).
/// Pencere görünürken veya yok edilmişken uyur ve sıfır CPU tüketir.
pub fn spawn_ram_saver(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let notify = app.state::<AppState>().ram_saver_notify.clone();

        loop {
            let (tray_enabled, ram_saver) = settings_flags(&app);
            let win_opt = app.get_webview_window(MAIN_LABEL);
            let is_hidden = win_opt
                .as_ref()
                .map(|w| !w.is_visible().unwrap_or(true))
                .unwrap_or(false);

            if !(tray_enabled && ram_saver) || !is_hidden {
                if let Ok(mut h) = app.state::<AppState>().hidden_since.lock() {
                    *h = None;
                }
                notify.notified().await;
                continue;
            }

            if !read_idle(&app) {
                // İndirme/kuyruk aktifken pencereyi koru; iş bitince tam bekleme süresi tanı.
                if let Ok(mut h) = app.state::<AppState>().hidden_since.lock() {
                    *h = Some(Instant::now());
                }
                tokio::select! {
                    _ = tokio::time::sleep(RAM_SAVER_BUSY_RECHECK) => {}
                    _ = notify.notified() => {}
                }
                continue;
            }

            let remaining = {
                let state = app.state::<AppState>();
                let since = state
                    .hidden_since
                    .lock()
                    .ok()
                    .map(|mut h| *h.get_or_insert_with(Instant::now))
                    .unwrap_or_else(Instant::now);
                RAM_SAVER_IDLE.saturating_sub(since.elapsed())
            };

            if !remaining.is_zero() {
                tokio::select! {
                    _ = tokio::time::sleep(remaining) => {}
                    _ = notify.notified() => {
                        continue;
                    }
                }
            }

            // Bekleme sonrası son kez kontrol et: ayar açık mı, pencere hâlâ gizli mi ve kuyruk boş mu?
            let (tray_still, ram_still) = settings_flags(&app);
            let Some(win) = app.get_webview_window(MAIN_LABEL) else {
                continue;
            };
            if !(tray_still && ram_still) || win.is_visible().unwrap_or(true) || !read_idle(&app) {
                continue;
            }

            let state = app.state::<AppState>();
            state.frontend_ready.store(false, Ordering::SeqCst);
            let _ = win.destroy();
            if let Ok(mut h) = state.hidden_since.lock() {
                *h = None;
            }
            // WebView2 ayrıldıktan hemen sonra çalışma kümesini kırp
            tokio::time::sleep(Duration::from_millis(500)).await;
            trim_process_working_set();
        }
    });
}

/// Windows ile başlatma kaydını ayarla eşitler. Hata olursa günlüğe yazar, uygulamayı durdurmaz.
pub fn sync_autostart(app: &AppHandle, enabled: bool) {
    let manager = app.autolaunch();
    let current = manager.is_enabled().unwrap_or(false);
    let result = match (enabled, current) {
        (true, false) => manager.enable(),
        (false, true) => manager.disable(),
        _ => Ok(()),
    };
    if let Err(e) = result {
        app.state::<AppState>().record_log(
            "error",
            "autostart",
            &format!("Windows ile başlatma ayarlanamadı: {}", e),
        );
    }
}

/// Kayıt defterindeki gerçek durum (ayarlar ekranı doğrulaması için).
#[command]
pub async fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|e| format!("Başlangıç durumu okunamadı: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn task(status: &str) -> BridgeTaskSnapshot {
        BridgeTaskSnapshot {
            id: "x".into(),
            title: "x".into(),
            status: status.into(),
            percent: 0.0,
            speed: String::new(),
            eta: String::new(),
            format_type: "video".into(),
            quality: "1080".into(),
            ext: "mp4".into(),
            output_path: String::new(),
            error_message: None,
        }
    }

    #[test]
    fn queue_is_idle_only_when_nothing_would_be_lost() {
        assert!(queue_is_idle(&[]));
        assert!(queue_is_idle(&[task("completed"), task("cancelled")]));
        for busy in ["downloading", "queued", "paused", "error"] {
            assert!(!queue_is_idle(&[task("completed"), task(busy)]), "{busy}");
        }
    }

    #[test]
    fn working_set_trim_is_safe_and_lean_args_keep_gpu_enabled() {
        trim_process_working_set();
        #[cfg(target_os = "windows")]
        {
            assert!(WEBVIEW2_LEAN_ARGS.contains("--disable-background-networking"));
            assert!(!WEBVIEW2_LEAN_ARGS.contains("--disable-gpu"));
        }
    }
}
