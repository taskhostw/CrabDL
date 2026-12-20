//! Dosya adlandırma motoru.
//!
//! Kullanıcı şablonlarını (`{index} - {artist} - {track}`, `{playlist}/{title}` ...) güvenli,
//! her işletim sisteminde geçerli ve çakışmasız dosya yollarına çevirir.
//!
//! Şablon dili:
//! - `{alan}` veya `{alan:biçim}` ya da `{alan1|alan2}` (ilk dolu olan kullanılır).
//! - `{{` ve `}}` süslü parantezi düz metin olarak yazar.
//! - `/` veya `\` klasör ayırıcısıdır, alan değerleri klasör üretemez (yol kaçışı engellenir).
//! - Boş kalan alanların bıraktığı ayraçlar (`" - "`, `"[]"`, `". "`) otomatik temizlenir.
//!
//! Alanlar: `title artist track channel playlist index total id quality type source date year
//! month day duration`.
//!
//! Biçimler: `upper lower title snake kebab nospace ascii` ve sayı. Sayı metin alanlarında en
//! fazla karakter, `index` alanında sıfır dolgu genişliğidir (`{index:3}` -> `007`).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use crate::core::sanitizer::sanitize_filename;

pub const DEFAULT_TEMPLATE: &str = "{title}";
pub const MAX_TEMPLATE_LEN: usize = 200;

const MAX_SEGMENTS: usize = 4;
const MAX_COMPONENT_BYTES: usize = 180;
const PLAYLIST_FOLDER_MAX_CHARS: usize = 50;
const WINDOWS_PATH_BUDGET: usize = 240;
const UNIX_PATH_BUDGET: usize = 3800;
/// Uzantı, `.f137.mp4.part`, `.tr.vtt` ve benzersizlik soneki için ayrılan pay.
const SUFFIX_RESERVE: usize = 44;
const MIN_STEM_CHARS: usize = 24;
const MIN_DIR_CHARS: usize = 12;

const KNOWN_TOKENS: &[&str] = &[
    "title", "artist", "track", "channel", "playlist", "index", "total", "id", "quality", "type",
    "source", "date", "year", "month", "day", "duration",
];

/// Ön yüzün her görev için gönderdiği adlandırma bağlamı.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct NamingContext {
    /// Playlist içindeki 1 tabanlı sıra. Tekil indirmede 0.
    #[serde(default)]
    pub index: u32,
    /// Playlist toplam öğe sayısı. Tekil indirmede 0.
    #[serde(default)]
    pub total: u32,
    #[serde(default)]
    pub playlist_title: String,
    #[serde(default)]
    pub channel: String,
    /// Kaynak platformdaki medya kimliği.
    #[serde(default)]
    pub media_id: String,
    /// "youtube" | "spotify"
    #[serde(default)]
    pub source: String,
    /// Süre (saniye).
    #[serde(default)]
    pub duration: u32,
    /// Yerel tarih, `YYYY-MM-DD`. Boşsa UTC tarihi kullanılır.
    #[serde(default)]
    pub date: String,
    /// Şablonda `{playlist}` yoksa playlist klasörü otomatik eklensin mi?
    #[serde(default)]
    pub use_playlist_folder: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct NamingIssue {
    /// `unknown_token`, `unknown_modifier`, `unclosed_brace`, `stray_brace`, `empty_token`,
    /// `empty`, `too_long`
    pub code: String,
    pub detail: String,
}

fn issue(code: &str, detail: &str) -> NamingIssue {
    NamingIssue {
        code: code.to_string(),
        detail: detail.to_string(),
    }
}

pub struct NamingInput<'a> {
    pub title: &'a str,
    pub format_type: &'a str,
    pub quality: &'a str,
    pub ctx: &'a NamingContext,
}

#[derive(Debug, Clone, PartialEq)]
enum Modifier {
    Upper,
    Lower,
    Capitalize,
    Snake,
    Kebab,
    NoSpace,
    Ascii,
    Num(usize),
    Auto,
}

#[derive(Debug, Clone, PartialEq)]
struct TokenSpec {
    names: Vec<String>,
    mods: Vec<Modifier>,
}

#[derive(Debug, Clone, PartialEq)]
enum Part {
    Literal(String),
    Token(TokenSpec),
}

fn parse_modifier(raw: &str, issues: &mut Vec<NamingIssue>) -> Option<Modifier> {
    let m = raw.trim().to_lowercase();
    if m.is_empty() {
        return None;
    }
    if let Ok(n) = m.parse::<usize>() {
        return Some(Modifier::Num(n.min(200)));
    }
    match m.as_str() {
        "upper" | "uppercase" => Some(Modifier::Upper),
        "lower" | "lowercase" => Some(Modifier::Lower),
        "title" | "capitalize" => Some(Modifier::Capitalize),
        "snake" => Some(Modifier::Snake),
        "kebab" | "dash" => Some(Modifier::Kebab),
        "nospace" => Some(Modifier::NoSpace),
        "ascii" => Some(Modifier::Ascii),
        "auto" => Some(Modifier::Auto),
        _ => {
            issues.push(issue("unknown_modifier", &m));
            None
        }
    }
}

fn parse_token(inner: &str, issues: &mut Vec<NamingIssue>) -> Part {
    let (head, spec) = match inner.split_once(':') {
        Some((h, s)) => (h, s),
        None => (inner, ""),
    };
    let names: Vec<String> = head
        .split('|')
        .map(|n| n.trim().to_lowercase())
        .filter(|n| !n.is_empty())
        .collect();
    if names.is_empty() {
        issues.push(issue("empty_token", ""));
    }
    for name in &names {
        if !KNOWN_TOKENS.contains(&name.as_str()) {
            issues.push(issue("unknown_token", name));
        }
    }
    let mods = spec
        .split(',')
        .filter_map(|m| parse_modifier(m, issues))
        .collect();
    Part::Token(TokenSpec { names, mods })
}

fn parse_segment(src: &str, issues: &mut Vec<NamingIssue>) -> Vec<Part> {
    let chars: Vec<char> = src.chars().collect();
    let mut parts: Vec<Part> = Vec::new();
    let mut lit = String::new();
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        if c == '{' {
            if chars.get(i + 1) == Some(&'{') {
                lit.push('{');
                i += 2;
                continue;
            }
            match chars[i + 1..].iter().position(|&x| x == '}') {
                Some(rel) => {
                    let inner: String = chars[i + 1..i + 1 + rel].iter().collect();
                    if !lit.is_empty() {
                        parts.push(Part::Literal(std::mem::take(&mut lit)));
                    }
                    parts.push(parse_token(&inner, issues));
                    i += rel + 2;
                }
                None => {
                    issues.push(issue("unclosed_brace", ""));
                    lit.push('{');
                    i += 1;
                }
            }
        } else if c == '}' {
            if chars.get(i + 1) == Some(&'}') {
                lit.push('}');
                i += 2;
            } else {
                issues.push(issue("stray_brace", ""));
                lit.push('}');
                i += 1;
            }
        } else {
            lit.push(c);
            i += 1;
        }
    }
    if !lit.is_empty() {
        parts.push(Part::Literal(lit));
    }
    parts
}

fn split_template_segments(template: &str) -> Vec<String> {
    template
        .split(|c| c == '/' || c == '\\')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != "." && s != "..")
        .collect()
}

/// Şablonu çalıştırmadan doğrular. Boş liste = geçerli.
pub fn validate_template(template: &str) -> Vec<NamingIssue> {
    let mut issues = Vec::new();
    let trimmed = template.trim();
    if trimmed.is_empty() {
        issues.push(issue("empty", ""));
        return issues;
    }
    if trimmed.chars().count() > MAX_TEMPLATE_LEN {
        issues.push(issue("too_long", &MAX_TEMPLATE_LEN.to_string()));
    }
    for seg in split_template_segments(trimmed) {
        let _ = parse_segment(&seg, &mut issues);
    }
    let mut seen = Vec::new();
    issues.retain(|i| {
        let key = (i.code.clone(), i.detail.clone());
        if seen.contains(&key) {
            false
        } else {
            seen.push(key);
            true
        }
    });
    issues
}

// ========================
// Alan değerleri
// ========================

fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let cut: String = s.chars().take(max).collect();
    cut.trim_end_matches(|c: char| c.is_whitespace() || "-_.,|·".contains(c))
        .to_string()
}

fn truncate_bytes(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    s[..end]
        .trim_end_matches(|c: char| c.is_whitespace() || c == '.')
        .to_string()
}

fn transliterate_ascii(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        let mapped: &str = match c {
            'ç' => "c",
            'Ç' => "C",
            'ğ' => "g",
            'Ğ' => "G",
            'ı' => "i",
            'İ' => "I",
            'ö' | 'ò' | 'ó' | 'ô' | 'õ' | 'ø' => "o",
            'Ö' | 'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ø' => "O",
            'ş' => "s",
            'Ş' => "S",
            'ü' | 'ù' | 'ú' | 'û' => "u",
            'Ü' | 'Ù' | 'Ú' | 'Û' => "U",
            'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' => "a",
            'Á' | 'À' | 'Â' | 'Ä' | 'Ã' | 'Å' => "A",
            'é' | 'è' | 'ê' | 'ë' => "e",
            'É' | 'È' | 'Ê' | 'Ë' => "E",
            'í' | 'ì' | 'î' | 'ï' => "i",
            'Í' | 'Ì' | 'Î' | 'Ï' => "I",
            'ñ' => "n",
            'Ñ' => "N",
            'ý' | 'ÿ' => "y",
            'ß' => "ss",
            'æ' => "ae",
            'Æ' => "AE",
            c if c.is_ascii() => {
                out.push(c);
                continue;
            }
            _ => "",
        };
        out.push_str(mapped);
    }
    out
}

fn capitalize_words(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut start = true;
    for c in s.chars() {
        if c.is_whitespace() || c == '-' || c == '(' || c == '[' {
            start = true;
            out.push(c);
        } else if start {
            out.extend(c.to_uppercase());
            start = false;
        } else {
            out.extend(c.to_lowercase());
        }
    }
    out
}

fn join_words(s: &str, sep: char) -> String {
    let mut out = String::with_capacity(s.len());
    let mut pending = false;
    for c in s.to_lowercase().chars() {
        if c.is_whitespace() || c == '-' || c == '_' {
            pending = !out.is_empty();
        } else {
            if pending {
                out.push(sep);
                pending = false;
            }
            out.push(c);
        }
    }
    out
}

fn apply_text_mods(value: String, mods: &[Modifier]) -> String {
    let mut v = value;
    let mut max: Option<usize> = None;
    for m in mods {
        match m {
            Modifier::Upper => v = v.to_uppercase(),
            Modifier::Lower => v = v.to_lowercase(),
            Modifier::Capitalize => v = capitalize_words(&v),
            Modifier::Snake => v = join_words(&v, '_'),
            Modifier::Kebab => v = join_words(&v, '-'),
            Modifier::NoSpace => v = v.chars().filter(|c| !c.is_whitespace()).collect(),
            Modifier::Ascii => {
                let converted = transliterate_ascii(&v);
                if !converted.trim().is_empty() {
                    v = converted;
                }
            }
            Modifier::Num(n) => max = Some(*n),
            Modifier::Auto => {}
        }
    }
    match max {
        Some(n) if n > 0 => truncate_chars(&v, n),
        _ => v,
    }
}

/// Başlıktaki "(Official Video)", "[Lyrics]" gibi gürültü gruplarını temizler.
fn strip_noise(raw: &str) -> String {
    const NOISE: &[&str] = &[
        "official", "lyric", "video", "audio", "visualizer", "visualiser", "hd", "hq", "4k",
        "1080p", "m/v", "clip", "resmi", "sözlü", "sozlu", "klip",
    ];
    let mut out = String::with_capacity(raw.len());
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let open = chars[i];
        let close = match open {
            '(' => Some(')'),
            '[' => Some(']'),
            _ => None,
        };
        if let Some(close) = close {
            if let Some(rel) = chars[i + 1..].iter().position(|&c| c == close) {
                let inner: String = chars[i + 1..i + 1 + rel].iter().collect();
                let lower = inner.to_lowercase();
                if NOISE.iter().any(|n| lower.contains(n)) {
                    i += rel + 2;
                    continue;
                }
            }
        }
        out.push(open);
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn clean_channel_as_artist(channel: &str) -> String {
    let mut c = channel.trim().to_string();
    for suffix in [" - Topic", " – Topic"] {
        if let Some(stripped) = c.strip_suffix(suffix) {
            c = stripped.trim().to_string();
        }
    }
    let lower = c.to_lowercase();
    if lower.len() > 4 && lower.ends_with("vevo") {
        let keep = c.chars().count() - 4;
        c = c.chars().take(keep).collect::<String>().trim().to_string();
    }
    c
}

/// (sanatçı, parça) çifti. Spotify'da kanal sanatçıdır. YouTube'da önce "Sanatçı - Parça"
/// başlık kalıbı, olmazsa kanal adı kullanılır.
fn split_artist_track(title: &str, channel: &str, source: &str) -> (String, String) {
    let channel_artist = clean_channel_as_artist(channel);
    if source == "spotify" {
        return (channel_artist, title.trim().to_string());
    }
    for sep in [" - ", " – ", " — "] {
        if let Some((left, right)) = title.split_once(sep) {
            let left = left.trim();
            let right = strip_noise(right.trim());
            if !left.is_empty() && !right.is_empty() && left.chars().count() <= 60 {
                return (left.to_string(), right);
            }
        }
    }
    let track = strip_noise(title.trim());
    let track = if track.is_empty() {
        title.trim().to_string()
    } else {
        track
    };
    (channel_artist, track)
}

pub fn quality_label(format_type: &str, quality: &str) -> String {
    let q = quality.trim();
    if format_type == "audio" {
        return if q == "0" || q.is_empty() {
            "best".to_string()
        } else {
            q.to_string()
        };
    }
    if !q.is_empty() && q.chars().all(|c| c.is_ascii_digit()) {
        format!("{}p", q)
    } else if q.is_empty() {
        "best".to_string()
    } else {
        q.to_string()
    }
}

fn format_duration(secs: u32) -> String {
    if secs == 0 {
        return String::new();
    }
    let h = secs / 3600;
    let m = (secs % 3600) / 60;
    let s = secs % 60;
    if h > 0 {
        format!("{}h{:02}m{:02}s", h, m, s)
    } else {
        format!("{}m{:02}s", m, s)
    }
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era_base = if z >= 0 { z } else { z - 146_096 };
    let era = era_base / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let year = if m <= 2 { y + 1 } else { y };
    (year, m, d)
}

fn utc_today() -> (i64, u32, u32) {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    civil_from_days(secs.div_euclid(86_400))
}

fn date_parts(date: &str) -> (String, String, String) {
    let pieces: Vec<&str> = date.trim().split('-').collect();
    let valid = pieces.len() == 3
        && pieces[0].len() == 4
        && pieces[1].len() == 2
        && pieces[2].len() == 2
        && pieces.iter().all(|p| p.chars().all(|c| c.is_ascii_digit()));
    if valid {
        return (
            pieces[0].to_string(),
            pieces[1].to_string(),
            pieces[2].to_string(),
        );
    }
    let (y, m, d) = utc_today();
    (format!("{:04}", y), format!("{:02}", m), format!("{:02}", d))
}

fn raw_value(name: &str, input: &NamingInput) -> String {
    let ctx = input.ctx;
    match name {
        "title" => input.title.trim().to_string(),
        "artist" => split_artist_track(input.title, &ctx.channel, &ctx.source).0,
        "track" => split_artist_track(input.title, &ctx.channel, &ctx.source).1,
        "channel" => ctx.channel.trim().to_string(),
        "playlist" => ctx.playlist_title.trim().to_string(),
        "index" => {
            if ctx.index == 0 {
                String::new()
            } else {
                ctx.index.to_string()
            }
        }
        "total" => {
            if ctx.total == 0 {
                String::new()
            } else {
                ctx.total.to_string()
            }
        }
        "id" => ctx.media_id.trim().to_string(),
        "quality" => quality_label(input.format_type, input.quality),
        "type" => input.format_type.to_string(),
        "source" => ctx.source.clone(),
        "date" => {
            let (y, m, d) = date_parts(&ctx.date);
            format!("{}-{}-{}", y, m, d)
        }
        "year" => date_parts(&ctx.date).0,
        "month" => date_parts(&ctx.date).1,
        "day" => date_parts(&ctx.date).2,
        "duration" => format_duration(ctx.duration),
        _ => String::new(),
    }
}

fn token_value(spec: &TokenSpec, input: &NamingInput) -> String {
    for name in &spec.names {
        let value = raw_value(name, input);
        if value.trim().is_empty() {
            continue;
        }
        if name == "index" {
            let explicit = spec.mods.iter().rev().find_map(|m| match m {
                Modifier::Num(n) => Some(*n),
                _ => None,
            });
            let width = explicit.unwrap_or_else(|| {
                let digits = input.ctx.total.max(input.ctx.index).to_string().len();
                digits.max(2)
            });
            return format!("{:0>width$}", value, width = width);
        }
        if name == "total" {
            return value;
        }
        return apply_text_mods(value, &spec.mods);
    }
    String::new()
}

// ========================
// Parça temizleme
// ========================

fn collapse_separators(s: &str) -> String {
    let mut out = s.to_string();
    loop {
        let before = out.clone();
        out = out
            .replace("[]", "")
            .replace("()", "")
            .replace("[ ]", "")
            .replace("( )", "")
            .replace(" - - ", " - ")
            .replace(" -  - ", " - ")
            .replace("- -", "-")
            .replace(" ,", ",")
            .replace(",,", ",")
            .replace("  ", " ");
        if out == before {
            break;
        }
    }
    out
}

fn trim_separators(s: &str) -> String {
    s.trim_matches(|c: char| c.is_whitespace() || "-_.,|·".contains(c))
        .to_string()
}

fn finish_component(raw: &str) -> String {
    let sanitized = sanitize_filename(raw, 255);
    let cut = truncate_bytes(&sanitized, MAX_COMPONENT_BYTES);
    if cut.trim().is_empty() {
        "untitled".to_string()
    } else {
        cut
    }
}

fn segment_uses_token(parts: &[Part], token: &str) -> bool {
    parts.iter().any(|p| match p {
        Part::Token(spec) => spec.names.iter().any(|n| n == token),
        _ => false,
    })
}

fn render_parts(parts: &[Part], input: &NamingInput) -> (String, bool) {
    let mut out = String::new();
    let mut had_empty = false;
    for part in parts {
        match part {
            Part::Literal(l) => out.push_str(l),
            Part::Token(spec) => {
                let v = token_value(spec, input);
                if v.trim().is_empty() {
                    had_empty = true;
                }
                out.push_str(&v);
            }
        }
    }
    (out, had_empty)
}

fn fit_budget(output_dir_len: usize, segs: &mut [String], budget: usize) {
    let used = |segs: &[String]| -> usize {
        output_dir_len
            + 1
            + segs.iter().map(|s| s.chars().count()).sum::<usize>()
            + segs.len().saturating_sub(1)
            + SUFFIX_RESERVE
    };

    for _ in 0..32 {
        let total = used(segs);
        if total <= budget {
            return;
        }
        let over = total - budget;

        // Önce dosya adı gövdesini kısalt, sonra en uzun klasörü.
        if let Some(last) = segs.last_mut() {
            let cur = last.chars().count();
            if cur > MIN_STEM_CHARS {
                let target = cur.saturating_sub(over).max(MIN_STEM_CHARS);
                *last = truncate_chars(last, target);
                if used(segs) <= budget {
                    return;
                }
                continue;
            }
        }
        let dir_count = segs.len().saturating_sub(1);
        let longest = segs[..dir_count]
            .iter()
            .enumerate()
            .filter(|(_, s)| s.chars().count() > MIN_DIR_CHARS)
            .max_by_key(|(_, s)| s.chars().count())
            .map(|(i, _)| i);
        match longest {
            Some(i) => {
                let cur = segs[i].chars().count();
                let target = cur.saturating_sub(over).max(MIN_DIR_CHARS);
                segs[i] = truncate_chars(&segs[i], target);
            }
            None => return,
        }
    }
}

pub struct RenderedName {
    /// Uzantısız, `/` ile ayrılmış göreli yol (kullanıcıya gösterilir).
    pub relative: String,
    pub issues: Vec<NamingIssue>,
}

fn path_budget() -> usize {
    if cfg!(windows) {
        WINDOWS_PATH_BUDGET
    } else {
        UNIX_PATH_BUDGET
    }
}

pub fn render_name(template: &str, input: &NamingInput, output_dir: &str) -> RenderedName {
    render_name_with_budget(template, input, output_dir, path_budget())
}

fn render_name_with_budget(
    template: &str,
    input: &NamingInput,
    output_dir: &str,
    budget: usize,
) -> RenderedName {
    let issues = validate_template(template);

    let effective: String = {
        let t = template.trim();
        if t.is_empty() {
            DEFAULT_TEMPLATE.to_string()
        } else {
            t.chars().take(MAX_TEMPLATE_LEN).collect()
        }
    };

    let mut raw_segments = split_template_segments(&effective);
    if raw_segments.is_empty() {
        raw_segments.push(DEFAULT_TEMPLATE.to_string());
    }
    // En fazla MAX_SEGMENTS parça: baştaki klasörler + son dosya adı.
    if raw_segments.len() > MAX_SEGMENTS {
        let file = raw_segments.pop().unwrap_or_default();
        raw_segments.truncate(MAX_SEGMENTS - 1);
        raw_segments.push(file);
    }

    let mut scratch = Vec::new();
    let parsed: Vec<Vec<Part>> = raw_segments
        .iter()
        .map(|s| parse_segment(s, &mut scratch))
        .collect();
    let template_has_playlist = parsed.iter().any(|p| segment_uses_token(p, "playlist"));

    let last_index = parsed.len() - 1;
    let mut segs: Vec<String> = Vec::new();

    for (i, parts) in parsed.iter().enumerate() {
        let (rendered, had_empty) = render_parts(parts, input);
        let tidy = if had_empty {
            trim_separators(&collapse_separators(&rendered))
        } else {
            collapse_separators(&rendered).trim().to_string()
        };

        if tidy.is_empty() {
            if i == last_index {
                // Dosya adı boş kaldıysa başlığa, o da yoksa kimliğe düş.
                let fallback = [input.title.trim(), input.ctx.media_id.trim()]
                    .into_iter()
                    .find(|s| !s.is_empty())
                    .unwrap_or("untitled");
                segs.push(finish_component(fallback));
            }
            continue;
        }
        segs.push(finish_component(&tidy));
    }

    if segs.is_empty() {
        segs.push("untitled".to_string());
    }

    if input.ctx.use_playlist_folder
        && !template_has_playlist
        && !input.ctx.playlist_title.trim().is_empty()
    {
        let folder = sanitize_filename(
            input.ctx.playlist_title.trim(),
            PLAYLIST_FOLDER_MAX_CHARS,
        );
        let folder = if folder == "untitled" {
            "Playlist".to_string()
        } else {
            folder
        };
        segs.insert(0, folder);
    }

    fit_budget(output_dir.chars().count(), &mut segs, budget);

    RenderedName {
        relative: segs.join("/"),
        issues,
    }
}

/// yt-dlp `-o` değerini üretir: `%` kaçışlanır, uzantı yt-dlp'ye bırakılır.
pub fn ytdlp_output_template(relative: &str) -> String {
    format!("{}.%(ext)s", relative.replace('%', "%%"))
}

// ========================
// Oturum içi benzersizlik kaydı
// ========================

struct Reservation {
    owner: String,
}

fn registry() -> &'static Mutex<HashMap<String, Reservation>> {
    static REGISTRY: OnceLock<Mutex<HashMap<String, Reservation>>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

fn registry_key(output_dir: &str, relative: &str) -> String {
    format!("{}\u{1}{}", output_dir.to_lowercase(), relative.to_lowercase())
}

fn with_suffix(relative: &str, suffix: &str) -> String {
    match relative.rsplit_once('/') {
        Some((dir, file)) => format!("{}/{}{}", dir, file, suffix),
        None => format!("{}{}", relative, suffix),
    }
}

/// Aynı klasörde aynı adı iki farklı görevin kullanmasını engeller.
///
/// - Aynı görev (yeniden deneme, devam) aynı adı korur.
/// - Aynı medyanın farklı formatı `[1080p]` sonekini alır.
/// - Farklı medya aynı adı üretirse `(2)`, `(3)` eklenir.
pub fn reserve_unique(
    output_dir: &str,
    relative: &str,
    owner: &str,
    media_id: &str,
    quality_tag: &str,
) -> String {
    let Ok(mut map) = registry().lock() else {
        return relative.to_string();
    };

    let mut candidates: Vec<String> = vec![relative.to_string()];
    let tag = quality_tag.trim();
    if !tag.is_empty() && !media_id.is_empty() {
        candidates.push(with_suffix(relative, &format!(" [{}]", tag)));
    }
    for n in 2..=99 {
        candidates.push(with_suffix(relative, &format!(" ({})", n)));
    }

    for candidate in candidates {
        let key = registry_key(output_dir, &candidate);
        match map.get(&key) {
            // Başka görev bu adı almış: sıradaki adayı dene (etiketli, sonra numaralı).
            Some(existing) if existing.owner != owner => continue,
            _ => {
                map.insert(
                    key,
                    Reservation {
                        owner: owner.to_string(),
                    },
                );
                return candidate;
            }
        }
    }
    relative.to_string()
}

/// Başarısız veya iptal edilen görevin ad rezervasyonunu serbest bırakır.
pub fn release_reservation(owner: &str) {
    if let Ok(mut map) = registry().lock() {
        map.retain(|_, r| r.owner != owner);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx() -> NamingContext {
        NamingContext {
            index: 7,
            total: 120,
            playlist_title: "Yaz Listesi".into(),
            channel: "Tarkan".into(),
            media_id: "abc123XYZ_-".into(),
            source: "youtube".into(),
            duration: 245,
            date: "2026-12-14".into(),
            use_playlist_folder: false,
        }
    }

    fn render(template: &str, title: &str, c: &NamingContext) -> String {
        let input = NamingInput {
            title,
            format_type: "video",
            quality: "1080",
            ctx: c,
        };
        render_name_with_budget(template, &input, "C:\\Users\\x\\Downloads", 240).relative
    }

    #[test]
    fn civil_date_conversion_matches_known_days() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(10_957), (2000, 1, 1));
        assert_eq!(civil_from_days(19_723), (2024, 1, 1));
        assert_eq!(civil_from_days(19_782), (2024, 2, 29));
    }

    #[test]
    fn default_template_keeps_title() {
        assert_eq!(render("{title}", "Şımarık", &ctx()), "Şımarık");
    }

    #[test]
    fn pads_index_by_total_digits() {
        assert_eq!(render("{index} - {title}", "Song", &ctx()), "007 - Song");
        let mut small = ctx();
        small.total = 9;
        assert_eq!(render("{index} - {title}", "Song", &small), "07 - Song");
        assert_eq!(render("{index:4}_{title}", "Song", &ctx()), "0007_Song");
        assert_eq!(render("{index:0} {title}", "Song", &ctx()), "7 Song");
    }

    #[test]
    fn empty_tokens_leave_no_dangling_separators() {
        let mut single = ctx();
        single.index = 0;
        single.total = 0;
        assert_eq!(render("{index} - {title}", "Song", &single), "Song");
        assert_eq!(render("{index}. {title}", "Song", &single), "Song");
        assert_eq!(render("{title} [{quality}]", "Song", &single), "Song [1080p]");
        assert_eq!(render("{title} [{playlist}]", "Song", &{
            let mut c = single.clone();
            c.playlist_title.clear();
            c
        }), "Song");
        assert_eq!(
            render("{artist} - {index} - {title}", "Song", &single),
            "Tarkan - Song"
        );
    }

    #[test]
    fn splits_artist_and_track_from_title() {
        let c = ctx();
        assert_eq!(
            render("{artist} - {track}", "Sezen Aksu - Gülpembe (Official Video)", &c),
            "Sezen Aksu - Gülpembe"
        );
        // Başlıkta sanatçı yoksa kanal adı kullanılır.
        assert_eq!(render("{artist} - {track}", "Şımarık", &c), "Tarkan - Şımarık");
    }

    #[test]
    fn spotify_uses_channel_as_artist() {
        let mut c = ctx();
        c.source = "spotify".into();
        c.channel = "M83".into();
        assert_eq!(
            render("{artist} - {track}", "Midnight City - Remix", &c),
            "M83 - Midnight City - Remix"
        );
    }

    #[test]
    fn cleans_topic_and_vevo_channels() {
        let mut c = ctx();
        c.channel = "Adele - Topic".into();
        assert_eq!(render("{artist}", "Hello", &c), "Adele");
        c.channel = "AdeleVEVO".into();
        assert_eq!(render("{artist}", "Hello", &c), "Adele");
    }

    #[test]
    fn supports_fallback_alternatives_and_modifiers() {
        let mut c = ctx();
        c.channel.clear();
        assert_eq!(render("{channel|playlist} {title}", "Song", &c), "Yaz Listesi Song");
        assert_eq!(render("{title:upper}", "şarkı", &ctx()), "ŞARKI");
        assert_eq!(render("{title:ascii}", "Çok Güzel Şarkı", &ctx()), "Cok Guzel Sarki");
        assert_eq!(render("{title:kebab}", "Hello Big  World", &ctx()), "hello-big-world");
        assert_eq!(render("{title:snake}", "Hello Big World", &ctx()), "hello_big_world");
        assert_eq!(render("{title:title}", "hello big world", &ctx()), "Hello Big World");
        assert_eq!(render("{title:5}", "Abcdefghij", &ctx()), "Abcde");
        assert_eq!(render("{title:ascii,lower,6}", "ÇAĞRI Merkezi", &ctx()), "cagri");
    }

    #[test]
    fn date_quality_type_and_duration_tokens() {
        let c = ctx();
        assert_eq!(render("{date} {title}", "S", &c), "2026-12-14 S");
        assert_eq!(render("{year}{month}{day}", "S", &c), "20261214");
        assert_eq!(render("{title} {quality} {type}", "S", &c), "S 1080p video");
        assert_eq!(render("{title} {duration}", "S", &c), "S 4m05s");
        let input = NamingInput {
            title: "S",
            format_type: "audio",
            quality: "320K",
            ctx: &c,
        };
        assert_eq!(
            render_name_with_budget("{title} {quality}", &input, "", 240).relative,
            "S 320K"
        );
    }

    #[test]
    fn folders_come_only_from_the_template() {
        let c = ctx();
        assert_eq!(
            render("{playlist}/{index} - {title}", "Song", &c),
            "Yaz Listesi/007 - Song"
        );
        // Başlıktaki eğik çizgi klasör üretmez.
        assert_eq!(render("{title}", "AC/DC - Back In Black", &c), "AC-DC - Back In Black");
        // Yol kaçışı denemeleri yok sayılır.
        assert_eq!(render("../../evil/{title}", "Song", &c), "evil/Song");
        assert_eq!(render("..\\..\\{title}", "Song", &c), "Song");
        assert_eq!(render("C:\\Windows\\{title}", "Song", &c), "C-/Windows/Song");
    }

    #[test]
    fn adds_playlist_folder_unless_template_has_playlist() {
        let mut c = ctx();
        c.use_playlist_folder = true;
        assert_eq!(render("{index} - {title}", "Song", &c), "Yaz Listesi/007 - Song");
        assert_eq!(
            render("{playlist}/{title}", "Song", &c),
            "Yaz Listesi/Song"
        );
        c.playlist_title.clear();
        assert_eq!(render("{title}", "Song", &c), "Song");
    }

    #[test]
    fn windows_reserved_and_illegal_names_are_made_safe() {
        let c = ctx();
        assert_eq!(render("{title}", "CON", &c), "_CON");
        assert_eq!(render("{title}", "Test: Video? *Bad*...", &c), "Test- Video- -Bad-");
        assert_eq!(render("{title}", "   ", &c), "abc123XYZ_-");
    }

    #[test]
    fn percent_is_escaped_for_ytdlp() {
        assert_eq!(ytdlp_output_template("100% Real"), "100%% Real.%(ext)s");
        assert_eq!(
            ytdlp_output_template("Fav/%(title)s"),
            "Fav/%%(title)s.%(ext)s"
        );
    }

    #[test]
    fn literal_braces_and_bad_templates_never_panic() {
        let c = ctx();
        assert_eq!(render("{{{title}}}", "Song", &c), "{Song}");
        assert_eq!(render("{title", "Song", &c), "{title");
        assert_eq!(render("{unknown} {title}", "Song", &c), "Song");
        assert_eq!(render("", "Song", &c), "Song");
        assert_eq!(render("////", "Song", &c), "Song");
    }

    #[test]
    fn validation_reports_each_problem_once() {
        let issues = validate_template("{titel} {titel} {title:wobble} {x");
        let codes: Vec<&str> = issues.iter().map(|i| i.code.as_str()).collect();
        assert_eq!(
            codes.iter().filter(|c| **c == "unknown_token").count(),
            1,
            "{:?}",
            issues
        );
        assert!(codes.contains(&"unknown_modifier"));
        assert!(codes.contains(&"unclosed_brace"));
        assert!(validate_template("{index} - {artist} - {track}").is_empty());
        assert_eq!(validate_template("   ")[0].code, "empty");
    }

    #[test]
    fn long_names_are_shortened_to_the_path_budget() {
        let c = ctx();
        let long_title = "Çok uzun bir şarkı adı ".repeat(30);
        let input = NamingInput {
            title: &long_title,
            format_type: "video",
            quality: "1080",
            ctx: &c,
        };
        let dir = "C:\\Users\\birisi\\Videos\\Cok Uzun Bir Klasor Adi";
        let r = render_name_with_budget("{playlist}/{title}", &input, dir, 240);
        let total = dir.chars().count() + 1 + r.relative.chars().count() + SUFFIX_RESERVE;
        assert!(total <= 240, "toplam {} > 240: {}", total, r.relative);
        for comp in r.relative.split('/') {
            assert!(comp.len() <= MAX_COMPONENT_BYTES);
            assert!(!comp.ends_with(' ') && !comp.ends_with('.'));
        }
    }

    #[test]
    fn reservation_keeps_owner_and_resolves_conflicts() {
        let dir = "C:\\unit-test-dir-1";
        assert_eq!(reserve_unique(dir, "Song", "a_1080", "idA", "1080p"), "Song");
        // Aynı görev tekrar sorarsa aynı adı alır.
        assert_eq!(reserve_unique(dir, "Song", "a_1080", "idA", "1080p"), "Song");
        // Aynı medyanın başka formatı etiket alır.
        assert_eq!(
            reserve_unique(dir, "Song", "a_720", "idA", "720p"),
            "Song [720p]"
        );
        // Aynı etiketli aday da doluysa sayı eklenir.
        assert_eq!(
            reserve_unique(dir, "Song", "b_720", "idA", "720p"),
            "Song (2)"
        );
        // Farklı klasörde çakışma yoktur.
        assert_eq!(
            reserve_unique("C:\\unit-test-dir-2", "Song", "c", "idC", "720p"),
            "Song"
        );
        release_reservation("a_1080");
        assert_eq!(reserve_unique(dir, "Song", "z", "idZ", ""), "Song");
        // Alt klasörlü yollarda sonek dosya adına eklenir.
        assert_eq!(
            reserve_unique(dir, "Liste/Song", "q1", "idQ", ""),
            "Liste/Song"
        );
        assert_eq!(
            reserve_unique(dir, "Liste/Song", "q2", "idR", ""),
            "Liste/Song (2)"
        );
    }
}
