mod bridge;
mod clipboard;
mod commands;
mod core;
mod state;
mod system;

use commands::history::load_history_from_disk;
use commands::settings::load_settings_from_disk;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Tek örnek: ikinci başlatma yeni süreç açmak yerine mevcut pencereyi öne getirir.
        // Bu eklenti ilk kayıt olmalıdır.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            system::show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![system::AUTOSTART_ARG]),
        ))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let app_data = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("AppData dizini bulunamadı: {}", e))
                .unwrap_or_default();

            // Panik izlerini kalıcı yaz, önceki oturumdan kalan varsa hata raporuna ekle
            let previous_crash = if app_data.as_os_str().is_empty() {
                None
            } else {
                core::diagnostics::install_panic_hook(app_data.clone());
                core::diagnostics::take_previous_crash(&app_data)
            };

            // Yönetilen yazılabilir motor dizinini (`%LOCALAPPDATA%/.../bin`) kaydet
            if !app_data.as_os_str().is_empty() {
                core::binaries::init_managed_bin_dir(app_data.join("bin"));
            }

            let settings_path = app_data.join("settings.json");
            let history_path = app_data.join("history.json");

            let settings = load_settings_from_disk(&settings_path);
            let history = load_history_from_disk(&history_path);
            let auto_update_ytdlp = settings.auto_update_ytdlp;
            let startup_proxy = settings.proxy_url.clone();

            let app_state = state::AppState {
                settings: std::sync::Mutex::new(settings),
                settings_path: std::sync::Mutex::new(settings_path),
                history: std::sync::Mutex::new(history),
                history_path: std::sync::Mutex::new(history_path),
                active_downloads: std::sync::Mutex::new(std::collections::HashMap::new()),
                active_trims: std::sync::Mutex::new(std::collections::HashMap::new()),
                task_snapshots: std::sync::Mutex::new(Vec::new()),
                recent_logs: std::sync::Mutex::new(std::collections::VecDeque::new()),
                pairing: std::sync::Mutex::new(bridge::pairing::PairingRegistry::default()),
                frontend_ready: std::sync::atomic::AtomicBool::new(false),
                pending_ui_events: std::sync::Mutex::new(Vec::new()),
                hidden_since: std::sync::Mutex::new(None),
            };

            if let Some(crash) = previous_crash {
                app_state.record_log("error", "crash", &format!("Önceki oturumda panik: {}", crash));
            }
            app.manage(app_state);

            // Önceki oturumdan kalmış çerez çalışma kopyalarını sil
            if !app_data.as_os_str().is_empty() {
                core::cookies::sweep_stale_copies(&app_data);
                commands::extension::refresh_managed_extension_if_installed(
                    app.handle(),
                    &app_data,
                );
            }

            // Sistem tepsisi, Windows ile başlatma ve pencere yaşam döngüsü
            let handle = app.handle().clone();
            let (launch_at_startup, start_minimized, tray_ram_saver) = handle
                .state::<state::AppState>()
                .settings
                .lock()
                .map(|s| {
                    (
                        s.launch_at_startup,
                        s.start_minimized,
                        (s.close_to_tray || s.minimize_to_tray) && s.ram_saver,
                    )
                })
                .unwrap_or((false, true, false));
            if let Err(e) = system::setup_tray(&handle) {
                handle
                    .state::<state::AppState>()
                    .record_log("error", "tray", &format!("Tepsi simgesi kurulamadı: {}", e));
            }
            system::sync_autostart(&handle, launch_at_startup);
            let hidden_start = system::launched_by_autostart() && start_minimized;
            // Pencere yapılandırması `create: false` olduğundan burada elle kurulur. Windows ile
            // sessizce başlarken RAM tasarrufu açıksa hiç kurulmaz, ilk istekte oluşturulur.
            if !(hidden_start && tray_ram_saver) {
                if let Err(e) = system::ensure_main_window(&handle, !hidden_start) {
                    handle
                        .state::<state::AppState>()
                        .record_log("error", "window", &e);
                }
                if hidden_start {
                    system::hide_main_window(&handle);
                }
            }
            system::spawn_ram_saver(handle.clone());

            // Arka plan pano izleyicisini başlat
            clipboard::monitor::spawn_monitor(app.handle().clone());

            // Faz 2 tarayıcı eklentisi loopback köprüsünü başlat (ayar açıksa dinler)
            bridge::spawn_bridge_server(app.handle().clone());

            // Başlangıçta sessiz yt-dlp motor güncellemesi (ayar açıksa)
            if auto_update_ytdlp {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(4)).await;
                    if let Ok(result) = commands::updater::update_yt_dlp_inner(&startup_proxy).await {
                        if result.updated {
                            let _ = handle.emit("engine-updated", &result);
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::download::analyze_playlist,
            commands::download::start_download,
            commands::download::cancel_download,
            commands::download::pause_download,
            commands::naming::preview_filename,
            commands::history::get_history,
            commands::history::add_history_entry,
            commands::history::delete_history_entry,
            commands::history::clear_history,
            commands::history::check_file_exists,
            commands::trimmer::probe_media,
            commands::trimmer::trim_media,
            commands::trimmer::cancel_trim,
            commands::settings::get_settings,
            commands::settings::save_settings,
            commands::settings::select_output_directory,
            commands::settings::select_media_file,
            commands::settings::open_in_explorer,
            commands::settings::get_diagnostics,
            commands::settings::get_bridge_status,
            commands::settings::regenerate_bridge_token,
            commands::settings::log_client_error,
            bridge::sync_bridge_tasks,
            system::frontend_ready,
            system::get_autostart_enabled,
            bridge::bridge_pair_pending,
            bridge::bridge_pair_decide,
            commands::cookies::get_cookie_status,
            commands::cookies::clear_browser_cookies,
            commands::download::probe_size_hints,
            commands::updater::check_for_updates,
            commands::updater::download_and_verify_update,
            commands::updater::update_yt_dlp,
            commands::engine::check_engine_health,
            commands::engine::install_missing_engines,
            commands::extension::get_extension_install_info,
            commands::extension::prepare_and_open_extension_folder,
            commands::bug_report::collect_anonymous_diagnostics,
            commands::bug_report::submit_bug_report,
            commands::bug_report::export_bug_report,
            commands::bug_report::get_submitted_bug_reports,
            commands::bug_report::refresh_bug_report_statuses,
            commands::bug_report::delete_submitted_bug_report,
        ])
        .on_window_event(|window, event| {
            // Kapat ve küçült düğmeleri: ayara göre sistem tepsisine gizle
            if window.label() == system::MAIN_LABEL {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        let close_to_tray = window
                            .app_handle()
                            .state::<state::AppState>()
                            .settings
                            .lock()
                            .map(|s| s.close_to_tray)
                            .unwrap_or(false);
                        if close_to_tray {
                            api.prevent_close();
                            system::hide_main_window(window.app_handle());
                        }
                    }
                    tauri::WindowEvent::Resized(_) => {
                        if window.is_visible().unwrap_or(false)
                            && window.is_minimized().unwrap_or(false)
                        {
                            let minimize_to_tray = window
                                .app_handle()
                                .state::<state::AppState>()
                                .settings
                                .lock()
                                .map(|s| s.minimize_to_tray)
                                .unwrap_or(false);
                            if minimize_to_tray {
                                system::hide_main_window(window.app_handle());
                            }
                        }
                    }
                    _ => {}
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Tauri uygulaması oluşturulamadı")
        .run(|app, event| match event {
            // Pencere yok edilince (RAM tasarrufu) süreç kapanmasın, yalnızca tepsiden çıkılır.
            tauri::RunEvent::ExitRequested { code, api, .. } => {
                let keep_running = app
                    .state::<state::AppState>()
                    .settings
                    .lock()
                    .map(|s| s.close_to_tray || s.minimize_to_tray)
                    .unwrap_or(false);
                if code.is_none() && keep_running {
                    api.prevent_exit();
                }
            }
            tauri::RunEvent::Exit => system::pause_all_active(app),
            _ => {}
        });
}
