use crate::state::{AppState, HistoryEntry};
use std::fs;
use std::path::Path;
use tauri::{command, State};

const MAX_HISTORY_ENTRIES: usize = 500;

/// Geçmiş dosyasını diskten güvenli biçimde yükler.
pub fn load_history_from_disk(path: &Path) -> Vec<HistoryEntry> {
    if !path.exists() {
        return Vec::new();
    }
    match fs::read_to_string(path) {
        Ok(content) => serde_json::from_str::<Vec<HistoryEntry>>(&content).unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

/// Geçmiş listesini atomik olarak diske yazar.
pub fn save_history_to_disk(path: &Path, entries: &[HistoryEntry]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Geçmiş dizini oluşturulamadı: {}", e))?;
    }
    let json = serde_json::to_string_pretty(entries)
        .map_err(|e| format!("Geçmiş JSON serialize hatası: {}", e))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &json).map_err(|e| format!("Geçici geçmiş dosyası yazılamadı: {}", e))?;
    if fs::rename(&tmp, path).is_err() {
        fs::write(path, &json).map_err(|e| format!("Geçmiş dosyası yazılamadı: {}", e))?;
        let _ = fs::remove_file(&tmp);
    }
    Ok(())
}

/// Yeni bir tamamlanan kaydı listenin başına ekler, aynı ID varsa günceller ve limiti korur.
pub fn upsert_history_entry(entries: &mut Vec<HistoryEntry>, entry: HistoryEntry) {
    entries.retain(|e| e.id != entry.id);
    entries.insert(0, entry);
    if entries.len() > MAX_HISTORY_ENTRIES {
        entries.truncate(MAX_HISTORY_ENTRIES);
    }
}

#[command]
pub async fn get_history(state: State<'_, AppState>) -> Result<Vec<HistoryEntry>, String> {
    let list = state
        .history
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;
    Ok(list.clone())
}

#[command]
pub async fn add_history_entry(
    entry: HistoryEntry,
    state: State<'_, AppState>,
) -> Result<Vec<HistoryEntry>, String> {
    let snapshot = {
        let mut list = state
            .history
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?;
        upsert_history_entry(&mut list, entry);
        list.clone()
    };

    let path = state
        .history_path
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?
        .clone();

    save_history_to_disk(&path, &snapshot)?;
    Ok(snapshot)
}

#[command]
pub async fn delete_history_entry(
    id: String,
    state: State<'_, AppState>,
) -> Result<Vec<HistoryEntry>, String> {
    let snapshot = {
        let mut list = state
            .history
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?;
        list.retain(|e| e.id != id);
        list.clone()
    };

    let path = state
        .history_path
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?
        .clone();

    save_history_to_disk(&path, &snapshot)?;
    Ok(snapshot)
}

#[command]
pub async fn clear_history(state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut list = state
            .history
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?;
        list.clear();
    }

    let path = state
        .history_path
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?
        .clone();

    save_history_to_disk(&path, &[])
}

#[command]
pub async fn check_file_exists(path: String) -> bool {
    !path.trim().is_empty() && Path::new(&path).exists()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_entry(id: &str) -> HistoryEntry {
        HistoryEntry {
            id: id.into(),
            video_id: format!("v_{}", id),
            title: format!("Track {}", id),
            channel: "Artist".into(),
            thumbnail: String::new(),
            url: format!("https://youtu.be/{}", id),
            source: "youtube".into(),
            format_type: "audio".into(),
            quality: "320K".into(),
            ext: "mp3".into(),
            output_path: format!("C:\\Downloads\\Track {}.mp3", id),
            duration: 180.0,
            completed_at: 1700000000,
        }
    }

    #[test]
    fn upserts_deduplicates_and_prunes_history() {
        let mut list = Vec::new();
        for i in 0..(MAX_HISTORY_ENTRIES + 15) {
            upsert_history_entry(&mut list, sample_entry(&i.to_string()));
        }
        assert_eq!(list.len(), MAX_HISTORY_ENTRIES);
        assert_eq!(list[0].id, (MAX_HISTORY_ENTRIES + 14).to_string());

        // Var olan ID tekrar eklendiğinde başa taşınır ve çiftlenmez
        let mut updated = sample_entry("500");
        updated.title = "Updated".into();
        upsert_history_entry(&mut list, updated);
        assert_eq!(list[0].title, "Updated");
        assert_eq!(list.iter().filter(|e| e.id == "500").count(), 1);
    }

    #[test]
    fn roundtrips_history_to_disk() {
        let tmp = std::env::temp_dir().join("upd_history_test.json");
        let items = vec![sample_entry("a1"), sample_entry("b2")];
        save_history_to_disk(&tmp, &items).unwrap();
        let loaded = load_history_from_disk(&tmp);
        assert_eq!(loaded, items);
        let _ = fs::remove_file(&tmp);
    }
}
