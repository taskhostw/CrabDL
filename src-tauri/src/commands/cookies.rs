use crate::core::cookies::{self, CookieStatus};
use crate::state::AppState;
use serde::Serialize;
use tauri::{command, AppHandle, Emitter, State};

#[derive(Debug, Clone, Serialize)]
pub struct CookieInfo {
    pub enabled: bool,
    #[serde(flatten)]
    pub status: CookieStatus,
}

fn info(state: &AppState) -> Result<CookieInfo, String> {
    let enabled = state
        .settings
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?
        .use_browser_cookies;
    let status = state
        .app_data_dir()
        .map(|d| cookies::status(&d))
        .unwrap_or_default();
    Ok(CookieInfo { enabled, status })
}

/// Eklentiden paylaşılan YouTube çerezlerinin durumu (içerik asla döndürülmez).
#[command]
pub async fn get_cookie_status(state: State<'_, AppState>) -> Result<CookieInfo, String> {
    info(&state)
}

/// Paylaşılan çerez dosyasını siler ve çerez kullanımını kapatır.
#[command]
pub async fn clear_browser_cookies(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<CookieInfo, String> {
    if let Some(dir) = state.app_data_dir() {
        cookies::clear(&dir)?;
    }
    let current = state
        .settings
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?
        .clone();
    if current.use_browser_cookies {
        let mut next = current;
        next.use_browser_cookies = false;
        crate::commands::settings::persist_settings(&state, next)?;
    }
    let result = info(&state)?;
    let _ = app.emit("cookies-updated", &result);
    Ok(result)
}
