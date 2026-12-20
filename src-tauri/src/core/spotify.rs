use crate::core::binaries::hidden_command;
use crate::core::ytdlp::{PlaylistInfo, VideoInfo};
use regex::Regex;
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SpotifyResourceKind {
    Track,
    Album,
    Playlist,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpotifyResource {
    pub kind: SpotifyResourceKind,
    pub id: String,
}

impl SpotifyResource {
    pub fn embed_url(&self) -> String {
        let kind_str = match self.kind {
            SpotifyResourceKind::Track => "track",
            SpotifyResourceKind::Album => "album",
            SpotifyResourceKind::Playlist => "playlist",
        };
        format!("https://open.spotify.com/embed/{}/{}", kind_str, self.id)
    }
}

/// Spotify eşleştirmesi sırasında YouTube arama adaylarını temsil eder.
#[derive(Debug, Clone, PartialEq)]
pub struct SpotifyMatchCandidate {
    pub id: String,
    pub title: String,
    pub channel: String,
    pub duration: f64,
}

const VARIANT_PENALTY_WORDS: &[&str] = &[
    "slowed",
    "reverb",
    "nightcore",
    "8d",
    "karaoke",
    "instrumental",
    "reaction",
    "tutorial",
    "piano cover",
    "guitar cover",
    "cover",
    "1 hour",
    "10 hours",
    "loop",
    "sped up",
    "bass boosted",
    "live",
    "concert",
    "remix",
    "mashup",
];

/// Spotify URL'sini (track, album, playlist; uluslararası locale dahil `/intl-tr/...`) ayrıştırır.
pub fn parse_spotify_url(url: &str) -> Option<SpotifyResource> {
    let re = Regex::new(
        r"open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?(?:embed/)?(track|album|playlist)/([A-Za-z0-9]+)",
    )
    .ok()?;

    let caps = re.captures(url)?;
    let kind = match caps.get(1)?.as_str() {
        "track" => SpotifyResourceKind::Track,
        "album" => SpotifyResourceKind::Album,
        "playlist" => SpotifyResourceKind::Playlist,
        _ => return None,
    };
    let id = caps.get(2)?.as_str().to_string();
    Some(SpotifyResource { kind, id })
}

/// Spotify embed sayfasındaki `__NEXT_DATA__` JSON bloğunu ayrıştırarak
/// sıfır API anahtarı ile parça listesi + YouTube arama eşleştirmesi üretir.
pub fn parse_spotify_embed_html(html: &str, original_url: &str) -> Result<PlaylistInfo, String> {
    let re = Regex::new(r#"(?s)<script[^>]*id="__NEXT_DATA__"[^>]*>(.*?)</script>"#)
        .map_err(|e| format!("Regex hatası: {}", e))?;

    let caps = re
        .captures(html)
        .ok_or_else(|| "Spotify sayfasında metadata (__NEXT_DATA__) bulunamadı. Liste herkese açık olmayabilir.".to_string())?;

    let json_text = caps.get(1).map(|m| m.as_str()).unwrap_or("");
    let root: Value = serde_json::from_str(json_text)
        .map_err(|e| format!("Spotify metadata JSON parse hatası: {}", e))?;

    let entity = root
        .pointer("/props/pageProps/state/data/entity")
        .ok_or_else(|| "Spotify entity verisi bulunamadı.".to_string())?;

    let entity_type = entity
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or("playlist");

    let entity_id = entity
        .get("id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let title = entity
        .get("name")
        .or_else(|| entity.get("title"))
        .and_then(|v| v.as_str())
        .unwrap_or("Spotify")
        .to_string();

    let cover = extract_cover_url(entity);

    if entity_type == "track" {
        let artists = extract_artists(entity);
        let duration_secs = entity
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|ms| ms / 1000.0)
            .unwrap_or(0.0);

        let search_url = build_yt_search_query(&artists, &title);
        let video = VideoInfo {
            id: format!("sp_{}", entity_id),
            title: title.clone(),
            thumbnail: cover.clone(),
            duration: duration_secs,
            channel: artists.clone(),
            url: search_url,
            max_resolution: 0,
            size_hints: None,
        };

        return Ok(PlaylistInfo {
            id: entity_id,
            title,
            thumbnail: cover,
            channel: artists,
            url: original_url.to_string(),
            video_count: 1,
            videos: vec![video],
            source: "spotify".to_string(),
            skipped_count: 0,
        });
    }

    // Playlist veya Album: `trackList` dizisini oku
    let track_list = entity
        .get("trackList")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Spotify parça listesi boş veya okunamadı.".to_string())?;

    let owner = entity
        .get("subtitle")
        .and_then(|v| v.as_str())
        .unwrap_or("Spotify")
        .to_string();

    let mut videos = Vec::with_capacity(track_list.len());

    for (idx, item) in track_list.iter().enumerate() {
        let track_title = item
            .get("title")
            .or_else(|| item.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or("Bilinmeyen Parça")
            .to_string();

        let artist = item
            .get("subtitle")
            .and_then(|v| v.as_str())
            .map(|s| s.replace('\u{00a0}', " "))
            .unwrap_or_else(|| extract_artists(item));

        let uri_id = item
            .get("uri")
            .and_then(|v| v.as_str())
            .and_then(|u| u.rsplit(':').next())
            .or_else(|| item.get("uid").and_then(|v| v.as_str()))
            .map(|s| format!("sp_{}", s))
            .unwrap_or_else(|| format!("sp_{}_{}", entity_id, idx));

        let duration_secs = item
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|ms| ms / 1000.0)
            .unwrap_or(0.0);

        let track_cover = extract_cover_url(item);
        let thumbnail = if track_cover.is_empty() {
            cover.clone()
        } else {
            track_cover
        };

        let search_url = build_yt_search_query(&artist, &track_title);

        videos.push(VideoInfo {
            id: uri_id,
            title: track_title,
            thumbnail,
            duration: duration_secs,
            channel: artist,
            url: search_url,
            max_resolution: 0,
            size_hints: None,
        });
    }

    if videos.is_empty() {
        return Err("Spotify listesinde indirilebilir parça bulunamadı.".to_string());
    }

    Ok(PlaylistInfo {
        id: entity_id,
        title,
        thumbnail: cover,
        channel: owner,
        url: original_url.to_string(),
        video_count: videos.len() as u32,
        videos,
        source: "spotify".to_string(),
        skipped_count: 0,
    })
}

fn extract_cover_url(entity: &Value) -> String {
    if let Some(arr) = entity
        .pointer("/visualIdentity/image")
        .and_then(|v| v.as_array())
    {
        if let Some(url) = arr
            .first()
            .and_then(|img| img.get("url"))
            .and_then(|u| u.as_str())
        {
            return url.to_string();
        }
    }

    if let Some(arr) = entity.pointer("/coverArt/sources").and_then(|v| v.as_array()) {
        if let Some(url) = arr
            .first()
            .and_then(|img| img.get("url"))
            .and_then(|u| u.as_str())
        {
            return url.to_string();
        }
    }

    if let Some(arr) = entity.pointer("/album/images").and_then(|v| v.as_array()) {
        if let Some(url) = arr
            .first()
            .and_then(|img| img.get("url"))
            .and_then(|u| u.as_str())
        {
            return url.to_string();
        }
    }

    String::new()
}

fn extract_artists(entity: &Value) -> String {
    if let Some(arr) = entity.get("artists").and_then(|v| v.as_array()) {
        let names: Vec<&str> = arr
            .iter()
            .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
            .collect();
        if !names.is_empty() {
            return names.join(", ");
        }
    }
    entity
        .get("subtitle")
        .and_then(|v| v.as_str())
        .unwrap_or("Spotify")
        .to_string()
}

/// Çoklu orkestra/sanatçı listesinde ana sanatçıyı çıkarır (arama sapmasını önler).
pub fn primary_artist(artist: &str) -> &str {
    artist.split(',').next().unwrap_or(artist).trim()
}

/// Parantez içindeki film müziği/remaster/feat gürültülerini yalnızca YouTube arama sorgusu için temizler.
pub fn clean_search_title(title: &str) -> String {
    let mut cleaned = title.to_string();
    if let Ok(re_paren) = Regex::new(
        r"(?i)\([^)]*(?:soundtrack|remaster|arr\.|version|feat\.|ft\.|deluxe|edition|explicit|bonus)[^)]*\)",
    ) {
        cleaned = re_paren.replace_all(&cleaned, " ").to_string();
    }
    if let Ok(re_bracket) = Regex::new(
        r"(?i)\[[^\]]*(?:feat\.|ft\.|official|audio|video|remaster|explicit)[^\]]*\]",
    ) {
        cleaned = re_bracket.replace_all(&cleaned, " ").to_string();
    }
    let alnum: String = cleaned
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' || c == '-' {
                c
            } else {
                ' '
            }
        })
        .collect();
    alnum.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// İki geçişli akıllı arama sorgularını üretir:
/// 1. Temiz ana sanatçı + başlık (`ytsearch5:...`)
/// 2. Düşük skor yedeği (`ytsearch5:... Topic`)
pub fn build_smart_search_queries(artist: &str, title: &str) -> (String, String) {
    let p_art = primary_artist(artist);
    let c_title = clean_search_title(title);
    let effective_title = if c_title.is_empty() {
        title.trim().to_string()
    } else {
        c_title
    };

    let primary_raw = if p_art.is_empty() || p_art.eq_ignore_ascii_case("Spotify") {
        effective_title.clone()
    } else {
        format!("{} - {}", p_art, effective_title)
    };
    let secondary_raw = if p_art.is_empty() || p_art.eq_ignore_ascii_case("Spotify") {
        format!("{} Topic", effective_title)
    } else {
        format!("{} {} Topic", effective_title, p_art)
    };

    let q1: String = primary_raw.chars().take(120).collect();
    let q2: String = secondary_raw.chars().take(120).collect();
    (format!("ytsearch5:{}", q1.trim()), format!("ytsearch5:{}", q2.trim()))
}

pub fn build_yt_search_query(artist: &str, title: &str) -> String {
    let p_art = primary_artist(artist);
    let c_title = clean_search_title(title);
    let raw = if p_art.is_empty() || p_art.eq_ignore_ascii_case("Spotify") {
        format!("{} audio", c_title)
    } else {
        format!("{} - {} audio", p_art, c_title)
    };
    let clean: String = raw
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' || c == '-' {
                c
            } else {
                ' '
            }
        })
        .collect();
    let collapsed = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    format!("ytsearch1:{}", collapsed)
}

fn normalized_word_set(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| w.to_string())
        .collect()
}

/// Bir YouTube adayını Spotify'daki gerçek süre, resmi `- Topic` / sanatçı kanalı ve
/// yanlış varyant (slowed/reverb/karaoke/1 hour/live) cezalarına göre puanlar (saf, test edilebilir).
pub fn score_youtube_candidate(
    cand: &SpotifyMatchCandidate,
    sp_artist: &str,
    sp_title: &str,
    sp_duration: f64,
) -> f64 {
    let mut score = 0.0;

    // 1. Süre uyumu en güçlü doğrulama sinyalidir
    if sp_duration > 0.0 && cand.duration > 0.0 {
        let diff = (cand.duration - sp_duration).abs();
        if diff <= 3.0 {
            score += 48.0;
        } else if diff <= 8.0 {
            score += 36.0;
        } else if diff <= 15.0 {
            score += 22.0;
        } else if diff <= 30.0 {
            score += 6.0;
        } else if diff <= 60.0 {
            score -= 18.0;
        } else {
            score -= 50.0;
        }
    }

    // 2. YouTube Music resmi "- Topic" ve resmi sanatçı kanalı önceliği
    let ch_low = cand.channel.to_lowercase();
    if ch_low.ends_with(" - topic") || ch_low.contains(" - topic") {
        score += 34.0;
    } else if ch_low.contains("vevo") || ch_low.contains("official") {
        score += 14.0;
    }

    // 3. Sanatçı ve temiz başlık kelime örtüşmesi
    let artist_tokens = normalized_word_set(primary_artist(sp_artist));
    let title_tokens = normalized_word_set(&clean_search_title(sp_title));
    let cand_title_tokens = normalized_word_set(&cand.title);
    let cand_ch_tokens = normalized_word_set(&cand.channel);

    if !artist_tokens.is_empty() {
        let hits = artist_tokens
            .iter()
            .filter(|w| cand_ch_tokens.contains(*w) || cand_title_tokens.contains(*w))
            .count();
        score += (hits as f64 / artist_tokens.len() as f64) * 22.0;
    }

    if !title_tokens.is_empty() {
        let hits = title_tokens
            .iter()
            .filter(|w| cand_title_tokens.contains(*w))
            .count();
        score += (hits as f64 / title_tokens.len() as f64) * 28.0;
    }

    // 4. Spotify başlığında geçmeyen slowed/reverb/remix/live/1 hour varyantlarına ceza
    let sp_low = format!("{} {}", sp_artist, sp_title).to_lowercase();
    let cand_low = cand.title.to_lowercase();
    for penalty in VARIANT_PENALTY_WORDS {
        if cand_low.contains(penalty) && !sp_low.contains(penalty) {
            score -= 22.0;
        }
    }

    score
}

/// Aday listesinden en yüksek skorlu eşleşmeyi seçer.
pub fn select_best_youtube_candidate(
    candidates: &[SpotifyMatchCandidate],
    sp_artist: &str,
    sp_title: &str,
    sp_duration: f64,
) -> Option<(f64, SpotifyMatchCandidate)> {
    let mut best: Option<(f64, SpotifyMatchCandidate)> = None;
    for cand in candidates {
        if cand.id.trim().is_empty() {
            continue;
        }
        let s = score_youtube_candidate(cand, sp_artist, sp_title, sp_duration);
        match &best {
            Some((best_s, _)) if s <= *best_s => {}
            _ => best = Some((s, cand.clone())),
        }
    }
    best
}

fn parse_search_candidates(json: &Value) -> Vec<SpotifyMatchCandidate> {
    let Some(entries) = json.get("entries").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    entries
        .iter()
        .filter_map(|e| {
            let id = e.get("id").and_then(|v| v.as_str())?.trim().to_string();
            if id.is_empty() {
                return None;
            }
            let title = e
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let channel = e
                .get("channel")
                .or_else(|| e.get("uploader"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let duration = e.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);
            Some(SpotifyMatchCandidate {
                id,
                title,
                channel,
                duration,
            })
        })
        .collect()
}

async fn run_flat_search(
    ytdlp_path: &Path,
    query: &str,
    proxy_url: &str,
    cookie_file: Option<&Path>,
) -> Vec<SpotifyMatchCandidate> {
    let mut args: Vec<String> = vec![
        "--flat-playlist".into(),
        "-J".into(),
        "--no-warnings".into(),
        "--encoding".into(),
        "utf-8".into(),
    ];
    if !proxy_url.trim().is_empty() {
        args.push("--proxy".into());
        args.push(proxy_url.trim().to_string());
    }
    if let Some(cookie) = cookie_file {
        args.push("--cookies".into());
        args.push(cookie.to_string_lossy().to_string());
    }
    args.push(query.to_string());

    let output = tokio::time::timeout(
        Duration::from_secs(12),
        hidden_command(ytdlp_path)
            .args(&args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .output(),
    )
    .await;

    let Ok(Ok(out)) = output else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    serde_json::from_slice::<Value>(&out.stdout)
        .map(|v| parse_search_candidates(&v))
        .unwrap_or_default()
}

/// Spotify parçasını hiç medya indirmeden 2 geçişli akıllı puanlamayla en doğru
/// YouTube Music `watch?v=<id>` adresine çevirir.
pub async fn resolve_best_youtube_url(
    ytdlp_path: &Path,
    artist: &str,
    title: &str,
    duration_secs: f64,
    proxy_url: &str,
    cookie_file: Option<&Path>,
) -> Option<String> {
    if title.trim().is_empty() {
        return None;
    }
    let (q1, q2) = build_smart_search_queries(artist, title);
    let mut candidates = run_flat_search(ytdlp_path, &q1, proxy_url, cookie_file).await;
    let first_best = select_best_youtube_candidate(&candidates, artist, title, duration_secs);

    // İlk geçiş skoru 55'in altındaysa Topic hedefli ikinci geçişle aday havuzunu genişlet
    if first_best.as_ref().map(|(s, _)| *s < 55.0).unwrap_or(true) {
        let extra = run_flat_search(ytdlp_path, &q2, proxy_url, cookie_file).await;
        let seen: HashSet<String> = candidates.iter().map(|c| c.id.clone()).collect();
        for c in extra {
            if !seen.contains(&c.id) {
                candidates.push(c);
            }
        }
    }

    let (_, best) = select_best_youtube_candidate(&candidates, artist, title, duration_secs)?;
    Some(format!("https://music.youtube.com/watch?v={}", best.id))
}

/// Spotify URL'sini HTTP üzerinden çekip `PlaylistInfo` olarak döndürür.
pub async fn fetch_spotify_playlist(url: &str, proxy_url: &str) -> Result<PlaylistInfo, String> {
    let resource = parse_spotify_url(url)
        .ok_or_else(|| "Geçersiz Spotify URL'si. Track, Album veya Playlist linki yapıştırın.".to_string())?;

    let mut builder = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
        .timeout(Duration::from_secs(15));

    if !proxy_url.trim().is_empty() {
        let proxy = reqwest::Proxy::all(proxy_url.trim())
            .map_err(|e| format!("Geçersiz proxy adresi: {}", e))?;
        builder = builder.proxy(proxy);
    }

    let client = builder
        .build()
        .map_err(|e| format!("HTTP istemcisi başlatılamadı: {}", e))?;

    let resp = client
        .get(resource.embed_url())
        .send()
        .await
        .map_err(|e| format!("Spotify bağlantısı başarısız: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Spotify sayfası açılamadı (HTTP {}). Listenin herkese açık olduğundan emin olun.",
            resp.status()
        ));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Spotify yanıtı okunamadı: {}", e))?;

    parse_spotify_embed_html(&html, url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_various_spotify_urls() {
        let p = parse_spotify_url("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc")
            .unwrap();
        assert_eq!(p.kind, SpotifyResourceKind::Playlist);
        assert_eq!(p.id, "37i9dQZF1DXcBWIGoYBM5M");

        let t = parse_spotify_url("https://open.spotify.com/intl-tr/track/4cOdK2wGLETKBW3PvgPWqT")
            .unwrap();
        assert_eq!(t.kind, SpotifyResourceKind::Track);
        assert_eq!(t.id, "4cOdK2wGLETKBW3PvgPWqT");

        let a = parse_spotify_url("https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3").unwrap();
        assert_eq!(a.kind, SpotifyResourceKind::Album);
    }

    #[test]
    fn parses_spotify_playlist_embed_html() {
        let mock_html = r#"<html><head></head><body>
        <script id="__NEXT_DATA__" type="application/json">{
          "props": {
            "pageProps": {
              "state": {
                "data": {
                  "entity": {
                    "type": "playlist",
                    "id": "pl123",
                    "name": "Coding Vibes",
                    "subtitle": "DJ Rust",
                    "coverArt": { "sources": [{ "url": "https://img.example/cover.jpg" }] },
                    "trackList": [
                      { "uri": "spotify:track:aaa111", "title": "Midnight City", "subtitle": "M83", "duration": 243000 },
                      { "uri": "spotify:track:bbb222", "title": "Resonance", "subtitle": "HOME", "duration": 212000 }
                    ]
                  }
                }
              }
            }
          }
        }</script></body></html>"#;

        let info = parse_spotify_embed_html(mock_html, "https://open.spotify.com/playlist/pl123")
            .expect("should parse playlist");

        assert_eq!(info.source, "spotify");
        assert_eq!(info.title, "Coding Vibes");
        assert_eq!(info.video_count, 2);
        assert_eq!(info.videos[0].id, "sp_aaa111");
        assert_eq!(info.videos[0].url, "ytsearch1:M83 - Midnight City audio");
        assert!((info.videos[0].duration - 243.0).abs() < 0.01);
        assert_eq!(info.thumbnail, "https://img.example/cover.jpg");
    }

    #[test]
    fn parses_spotify_single_track_embed_html() {
        let mock_html = r#"<script id="__NEXT_DATA__" type="application/json">{
          "props": { "pageProps": { "state": { "data": { "entity": {
            "type": "track",
            "id": "trk99",
            "name": "Time",
            "duration": 275000,
            "artists": [{ "name": "Hans Zimmer" }],
            "visualIdentity": { "image": [{ "url": "https://img.example/time.jpg" }] }
          }}}}}
        }</script>"#;

        let info = parse_spotify_embed_html(mock_html, "https://open.spotify.com/track/trk99")
            .expect("should parse single track");

        assert_eq!(info.video_count, 1);
        assert_eq!(info.videos[0].channel, "Hans Zimmer");
        assert_eq!(info.videos[0].url, "ytsearch1:Hans Zimmer - Time audio");
    }

    #[test]
    fn cleans_parenthetical_noise_and_extracts_primary_artist() {
        assert_eq!(
            primary_artist("Ludovico Einaudi, Daniel Hope, I Virtuosi Italiani"),
            "Ludovico Einaudi"
        );
        let cleaned = clean_search_title(
            "Merry Go Round of Life (Original Motion Picture Soundtrack) [feat. Sue]",
        );
        assert_eq!(cleaned, "Merry Go Round of Life");
    }

    #[test]
    fn smart_matcher_prefers_topic_and_exact_duration_over_slowed_or_loops() {
        let cands = vec![
            SpotifyMatchCandidate {
                id: "bad_loop".into(),
                title: "Experience (Slowed + Reverb) 1 hour loop".into(),
                channel: "Chill Loops".into(),
                duration: 3600.0,
            },
            SpotifyMatchCandidate {
                id: "good_topic".into(),
                title: "Experience".into(),
                channel: "Ludovico Einaudi - Topic".into(),
                duration: 316.0,
            },
            SpotifyMatchCandidate {
                id: "live_ver".into(),
                title: "Ludovico Einaudi - Experience (Live Concert)".into(),
                channel: "Fan Upload".into(),
                duration: 340.0,
            },
        ];

        let (score, best) = select_best_youtube_candidate(
            &cands,
            "Ludovico Einaudi, Daniel Hope",
            "Experience",
            315.0,
        )
        .expect("should select best match");

        assert_eq!(best.id, "good_topic");
        assert!(score > 90.0);
    }
}
