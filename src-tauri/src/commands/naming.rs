use crate::core::naming::{
    self, NamingContext, NamingInput, NamingIssue,
};
use serde::{Deserialize, Serialize};
use tauri::command;

#[derive(Debug, Deserialize)]
pub struct NamingPreviewRequest {
    pub template: String,
    pub title: String,
    pub format_type: String,
    pub quality: String,
    pub ext: String,
    #[serde(default)]
    pub output_dir: String,
    #[serde(default)]
    pub naming: NamingContext,
}

#[derive(Debug, Serialize)]
pub struct NamingPreview {
    /// Uzantı dahil, `/` ile ayrılmış göreli yol.
    pub path: String,
    pub issues: Vec<NamingIssue>,
}

/// Ayarlar ekranındaki canlı önizleme: gerçek indirme ile aynı motoru kullanır.
#[command]
pub fn preview_filename(request: NamingPreviewRequest) -> NamingPreview {
    let input = NamingInput {
        title: &request.title,
        format_type: &request.format_type,
        quality: &request.quality,
        ctx: &request.naming,
    };
    let rendered = naming::render_name(&request.template, &input, &request.output_dir);
    let ext = request.ext.trim().trim_start_matches('.');
    let path = if ext.is_empty() {
        rendered.relative
    } else {
        format!("{}.{}", rendered.relative, ext)
    };
    NamingPreview {
        path,
        issues: rendered.issues,
    }
}
