/**
 * CrabDL: Tarayıcı Eklentisi Paylaşımlı Protokol ve Yardımcılar
 * Hem Service Worker, hem Popup, hem de Vitest otomatik testleri tarafından kullanılır.
 */

export const DEFAULT_EXT_CONFIG = {
  port: 47821,
  token: "",
  showFloatingWidget: true,
  showThumbnailButtons: true,
  autoHideFullscreen: true,
  defaultPresetId: "video_1080_mp4",
  defaultAudioPresetId: "audio_320_mp3",
  sponsorblockOverride: null, // null = masaüstü ayarını kullan, true/false = geçersiz kıl
  subtitlesOverride: null,
  language: "tr",
  showNotifications: true,
  // YouTube oturum çerezlerini yalnızca bu bilgisayardaki uygulamayla paylaş (kullanıcı onayıyla)
  shareCookies: false,
  cookiesSyncedAt: 0,
};

export const QUALITY_PRESETS = [
  {
    id: "video_best_mp4",
    labelTr: "4K / En İyi (MP4)",
    labelEn: "4K / Best (MP4)",
    shortBadge: "MAX MP4",
    format_type: "video",
    quality: "best",
    ext: "mp4",
  },
  {
    id: "video_1080_mp4",
    labelTr: "Full HD 1080p (MP4)",
    labelEn: "Full HD 1080p (MP4)",
    shortBadge: "1080p",
    format_type: "video",
    quality: "1080",
    ext: "mp4",
  },
  {
    id: "video_720_mp4",
    labelTr: "HD 720p (MP4)",
    labelEn: "HD 720p (MP4)",
    shortBadge: "720p",
    format_type: "video",
    quality: "720",
    ext: "mp4",
  },
  {
    id: "video_1080_mkv",
    labelTr: "Full HD 1080p (MKV)",
    labelEn: "Full HD 1080p (MKV)",
    shortBadge: "1080 MKV",
    format_type: "video",
    quality: "1080",
    ext: "mkv",
  },
  {
    id: "audio_320_mp3",
    labelTr: "MP3 Ses (320 kbps)",
    labelEn: "MP3 Audio (320 kbps)",
    shortBadge: "MP3 320K",
    format_type: "audio",
    quality: "320K",
    ext: "mp3",
  },
  {
    id: "audio_0_m4a",
    labelTr: "M4A Ses (Orijinal VBR)",
    labelEn: "M4A Audio (Original VBR)",
    shortBadge: "M4A VBR",
    format_type: "audio",
    quality: "0",
    ext: "m4a",
  },
  {
    id: "audio_0_wav",
    labelTr: "WAV Ses (Kayıpsız)",
    labelEn: "WAV Audio (Lossless)",
    shortBadge: "WAV",
    format_type: "audio",
    quality: "0",
    ext: "wav",
  },
];

export function getPresetById(id) {
  return (
    QUALITY_PRESETS.find((p) => p.id === id) ||
    QUALITY_PRESETS.find((p) => p.id === "video_1080_mp4")
  );
}

export function getVideoPresets() {
  return QUALITY_PRESETS.filter((p) => p.format_type === "video");
}

export function getAudioPresets() {
  return QUALITY_PRESETS.filter((p) => p.format_type === "audio");
}

/**
 * Sayfa türüne göre (ses/müzik veya video) ayrı varsayılan ön ayarı döndürür.
 */
export function resolveDefaultPresetId(config, isMusic = false) {
  const cfg = config || DEFAULT_EXT_CONFIG;
  if (isMusic) {
    const audioId = cfg.defaultAudioPresetId || DEFAULT_EXT_CONFIG.defaultAudioPresetId;
    const validAudio = QUALITY_PRESETS.find((p) => p.id === audioId && p.format_type === "audio");
    return validAudio ? validAudio.id : DEFAULT_EXT_CONFIG.defaultAudioPresetId;
  }
  const videoId = cfg.defaultPresetId || DEFAULT_EXT_CONFIG.defaultPresetId;
  const validVideo = QUALITY_PRESETS.find((p) => p.id === videoId && p.format_type === "video");
  return validVideo ? validVideo.id : DEFAULT_EXT_CONFIG.defaultPresetId;
}

/**
 * YouTube Music / YouTube `list=` kimliğinin sonsuz otomatik radyo karışımı olup olmadığını denetler.
 * `RDCLAK...` (küratörlü liste) ve `RDTMAK...` gerçek listelerdir; `RDAMVM...`, `RDEM...`, `RDMM` radyodur.
 */
export function isAutoMixListId(listId) {
  const id = String(listId || "").trim();
  if (!id) return false;
  if (id.startsWith("RDCLAK") || id.startsWith("RDTMAK")) return false;
  return id.startsWith("RDAMVM") || id.startsWith("RDEM") || id === "RDMM" || id.startsWith("RD");
}

/**
 * `"2:54"` veya `"1:02:15"` süre metnini saniyeye çevirir.
 */
export function parseDurationText(text) {
  const clean = String(text || "").trim();
  if (!clean || !/^\d{1,2}(:\d{2}){1,2}$/.test(clean)) return 0;
  const parts = clean.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

/**
 * Kısa deterministik 32-bit FNV-1a özeti (Spotify alt çubuğundaki `/track/` kimliği gizli parçalar için).
 */
export function hashText(text) {
  const s = String(text || "").trim().toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Spotify 40px/64px küçük kapak görselini 300px yüksek kaliteli kapağa yükseltir.
 */
export function upgradeSpotifyThumbnail(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  return s.replace("ab67616d00004851", "ab67616d00001e02");
}

/**
 * YouTube ve Spotify URL'lerini hassas biçimde tespit edip sınıflandırır.
 * @param {string} rawUrl
 * @returns {{ source: "youtube" | "spotify", kind: string, id: string, normalizedUrl: string, hasPlaylist: boolean } | null}
 */
export function detectMediaUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // YouTube & YouTube Music
  if (
    host === "youtu.be" ||
    host === "youtube.com" ||
    host.endsWith(".youtube.com")
  ) {
    if (host === "youtu.be") {
      const id = pathname.replace(/^\/+/, "").split("/")[0];
      if (!id) return null;
      const list = parsed.searchParams.get("list");
      const realList = Boolean(list && !isAutoMixListId(list));
      return {
        source: "youtube",
        kind: "video",
        id,
        normalizedUrl: `https://www.youtube.com/watch?v=${id}`,
        playlistUrl: realList ? `https://www.youtube.com/playlist?list=${list}` : null,
        hasPlaylist: realList,
      };
    }

    if (pathname.startsWith("/watch")) {
      const v = parsed.searchParams.get("v");
      const list = parsed.searchParams.get("list");
      if (!v && !list) return null;
      const realList = Boolean(list && !isAutoMixListId(list));
      const baseOrigin = host === "music.youtube.com" ? "https://music.youtube.com" : "https://www.youtube.com";
      return {
        source: "youtube",
        kind: v ? "video" : "playlist",
        id: v || list,
        normalizedUrl: v ? `${baseOrigin}/watch?v=${v}` : `${baseOrigin}/playlist?list=${list}`,
        playlistUrl: realList ? `${baseOrigin}/playlist?list=${list}` : null,
        hasPlaylist: realList,
      };
    }

    if (pathname.startsWith("/shorts/")) {
      const id = pathname.split("/")[2];
      if (!id) return null;
      return {
        source: "youtube",
        kind: "shorts",
        id,
        normalizedUrl: `https://www.youtube.com/shorts/${id}`,
        playlistUrl: null,
        hasPlaylist: false,
      };
    }

    if (pathname.startsWith("/playlist")) {
      const list = parsed.searchParams.get("list");
      if (!list) return null;
      const isAlbum = list.startsWith("OLAK5uy_");
      const baseOrigin = host === "music.youtube.com" ? "https://music.youtube.com" : "https://www.youtube.com";
      const canonical = `${baseOrigin}/playlist?list=${list}`;
      return {
        source: "youtube",
        kind: isAlbum ? "album" : "playlist",
        id: list,
        normalizedUrl: canonical,
        playlistUrl: canonical,
        hasPlaylist: true,
      };
    }

    // YouTube Music albüm (/browse/MPREb_...) ve liste (/browse/VL...) adresleri
    if (pathname.startsWith("/browse/")) {
      const browseId = pathname.split("/")[2];
      if (browseId && (browseId.startsWith("MPREb_") || browseId.startsWith("VL"))) {
        const isAlbum = browseId.startsWith("MPREb_");
        const canonical = `https://music.youtube.com/browse/${browseId}`;
        return {
          source: "youtube",
          kind: isAlbum ? "album" : "playlist",
          id: browseId,
          normalizedUrl: canonical,
          playlistUrl: canonical,
          hasPlaylist: true,
        };
      }
    }

    return null;
  }

  // Spotify (track, album, playlist, Beğenilen Şarkılar /collection/tracks ve alt çubuk /search/ parçaları)
  if (host === "open.spotify.com") {
    if (/^\/(?:intl-[a-zA-Z-]+\/)?collection\/tracks\/?$/.test(pathname)) {
      return {
        source: "spotify",
        kind: "collection",
        id: "liked",
        normalizedUrl: "https://open.spotify.com/collection/tracks",
        playlistUrl: "https://open.spotify.com/collection/tracks",
        hasPlaylist: true,
      };
    }
    const searchMatch = pathname.match(/^\/(?:intl-[a-zA-Z-]+\/)?search\/([^/]+)/);
    if (searchMatch && searchMatch[1]) {
      let decoded = searchMatch[1];
      try {
        decoded = decodeURIComponent(searchMatch[1]).trim();
      } catch {
        decoded = searchMatch[1].trim();
      }
      if (decoded) {
        return {
          source: "spotify",
          kind: "track",
          id: `np_${hashText(decoded)}`,
          normalizedUrl: `https://open.spotify.com/search/${encodeURIComponent(decoded)}`,
          playlistUrl: null,
          hasPlaylist: false,
        };
      }
    }
    const m = pathname.match(
      /^\/(?:intl-[a-zA-Z-]+\/)?(?:embed\/)?(track|album|playlist)\/([A-Za-z0-9]+)/
    );
    if (!m) return null;
    const kind = m[1];
    const id = m[2];
    const canonical = `https://open.spotify.com/${kind}/${id}`;
    return {
      source: "spotify",
      kind,
      id,
      normalizedUrl: canonical,
      playlistUrl: kind === "playlist" || kind === "album" ? canonical : null,
      hasPlaylist: kind === "playlist" || kind === "album",
    };
  }

  return null;
}

/**
 * Masaüstü uygulamasından kopyalanan `crabdl-pair:{...}` (ve eski `upd-pair:{...}`) eşleştirme kodunu veya düz token'ı ayrıştırır.
 */
export function parsePairCode(rawInput) {
  if (!rawInput || typeof rawInput !== "string") return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const jsonCandidate = trimmed.startsWith("crabdl-pair:")
    ? trimmed.slice("crabdl-pair:".length).trim()
    : trimmed.startsWith("upd-pair:")
    ? trimmed.slice("upd-pair:".length).trim()
    : trimmed;

  if (jsonCandidate.startsWith("{")) {
    try {
      const parsed = JSON.parse(jsonCandidate);
      const token =
        typeof parsed.token === "string" ? parsed.token.trim() : "";
      const port = Number(parsed.port);
      if (!token) return null;
      return {
        token,
        port:
          Number.isInteger(port) && port >= 1024 && port <= 65535
            ? port
            : DEFAULT_EXT_CONFIG.port,
      };
    } catch {
      return null;
    }
  }

  // Düz token yapıştırıldıysa
  if (trimmed.length >= 16 && !/\s/.test(trimmed)) {
    return { token: trimmed, port: null };
  }

  return null;
}

/**
 * YouTube video/shorts için siyah şeritsiz 16:9 küçük resim URL'si döndürür.
 */
export function defaultThumbnailFor(detected) {
  if (!detected) return "";
  if (
    detected.source === "youtube" &&
    (detected.kind === "video" || detected.kind === "shorts") &&
    detected.id
  ) {
    return `https://i.ytimg.com/vi/${detected.id}/mqdefault.jpg`;
  }
  return "";
}

/**
 * Başlığın ham medya kimliği (ör. `mlDwZ-Dx-FI`), boş veya URL olup olmadığını denetler.
 */
export function isLikelyRawId(title, id = "") {
  const clean = String(title || "").trim();
  if (!clean) return true;
  if (id && clean === id) return true;
  if (/^https?:\/\//i.test(clean)) return true;
  if (/^[A-Za-z0-9_-]{11}$/.test(clean) && !/\s/.test(clean)) return true;
  return false;
}

/**
 * Serbest metin (çok satırlı yapıştırma) içinden geçerli YouTube/Spotify bağlantılarını çıkarır.
 */
export function extractMediaUrlsFromText(text) {
  if (!text || typeof text !== "string") return [];
  const matches = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  const seen = new Set();
  const results = [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[),.;!?]+$/, "");
    const detected = detectMediaUrl(cleaned);
    if (!detected) continue;
    const key = `${detected.source}:${detected.kind}:${detected.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(detected);
  }
  return results;
}

/**
 * Liste/albüm öğesinin içindeki parça dizisini temizler ve tekilleştirir.
 */
export function sanitizeBasketTracks(rawTracks) {
  if (!Array.isArray(rawTracks) || rawTracks.length === 0) return [];
  const seen = new Set();
  const out = [];
  for (const t of rawTracks) {
    if (out.length >= 500) break;
    const det = detectMediaUrl(t?.url);
    if (!det) continue;
    const key = `${det.source}:${det.kind}:${det.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const rawThumb = String(t?.thumbnail || "").trim();
    const thumbnail =
      (det.source === "spotify" ? upgradeSpotifyThumbnail(rawThumb) : rawThumb) ||
      defaultThumbnailFor(det);
    const cleanTitle = String(t?.title || "")
      .replace(/\s*-\s*YouTube(\s*Music)?$/i, "")
      .replace(/\s*\|\s*Spotify$/i, "")
      .trim();
    out.push({
      url: det.normalizedUrl,
      title: (cleanTitle || det.id).slice(0, 140),
      channel: String(t?.channel || "").trim().slice(0, 80),
      thumbnail,
      duration: Number.isFinite(t?.duration) ? t.duration : 0,
    });
  }
  return out;
}

/**
 * Sepet öğesini standartlaştırır, eksik küçük resmi tamamlar ve aynı URL'nin tekrar eklenmesini engeller.
 * Aynı liste daha sonra parça listesiyle eklenirse mevcut kaydın parça listesini günceller.
 */
export function addItemToBasket(basket, rawItem) {
  const detected = detectMediaUrl(rawItem?.url);
  if (!detected) return { basket, added: false, updated: false, entry: null };

  const key = `${detected.source}:${detected.kind}:${detected.id}`;
  const tracks = sanitizeBasketTracks(rawItem?.tracks);
  const isMusic =
    Boolean(rawItem?.isMusic) ||
    detected.source === "spotify" ||
    detected.normalizedUrl.includes("music.youtube.com");

  const existingIndex = basket.findIndex((item) => item.key === key);
  if (existingIndex !== -1) {
    const existing = basket[existingIndex];
    const existingCount = Array.isArray(existing.tracks) ? existing.tracks.length : 0;
    if (tracks.length > existingCount) {
      const upgraded = {
        ...existing,
        tracks,
        isMusic: existing.isMusic || isMusic,
        thumbnail: existing.thumbnail || String(rawItem?.thumbnail || "").trim(),
      };
      const next = basket.map((item, idx) => (idx === existingIndex ? upgraded : item));
      return { basket: next, added: false, updated: true, entry: upgraded };
    }
    return { basket, added: false, updated: false, entry: existing };
  }

  const cleanTitle = String(rawItem?.title || "")
    .replace(/\s*-\s*YouTube(\s*Music)?$/i, "")
    .replace(/\s*\|\s*Spotify$/i, "")
    .trim();

  const rawThumb = String(rawItem?.thumbnail || "").trim();
  const thumbnail =
    (detected.source === "spotify" ? upgradeSpotifyThumbnail(rawThumb) : rawThumb) ||
    defaultThumbnailFor(detected);

  const entry = {
    key,
    url: detected.normalizedUrl,
    source: detected.source,
    kind: detected.kind,
    id: detected.id,
    title: (cleanTitle || detected.id).slice(0, 140),
    channel: String(rawItem?.channel || "").trim().slice(0, 80),
    thumbnail,
    duration: Number.isFinite(rawItem?.duration) ? rawItem.duration : 0,
    isMusic,
    tracks,
    addedAt: Date.now(),
  };

  return { basket: [entry, ...basket].slice(0, 500), added: true, updated: false, entry };
}

/**
 * Sepetteki öğenin müzik platformuna (Spotify veya YouTube Music) ait olup olmadığını denetler.
 */
export function isMusicBasketItem(item) {
  return Boolean(
    item &&
      (item.source === "spotify" ||
        item.isMusic ||
        (item.url || "").includes("music.youtube.com"))
  );
}

/**
 * Sepet içeriği ve seçili çıktı biçimine göre doğru Türkçe birim ve arama metinlerini üretir.
 * Örn: YouTube videosu + 1080p -> "video" / "Video", YouTube videosu + MP3 -> "video" / "Ses",
 * Spotify/YT Music + MP3 -> "parça" / "Parça", karışık + MP3 -> "öğe" / "Ses".
 */
export function describeBasketSelection(allItems, selectedItems = null, preset = null) {
  const all = Array.isArray(allItems) ? allItems.filter(Boolean) : [];
  const selected =
    Array.isArray(selectedItems) && selectedItems.length > 0
      ? selectedItems.filter(Boolean)
      : all;

  const allMusic = all.length > 0 && all.every(isMusicBasketItem);
  const allVideo = all.length > 0 && all.every((item) => !isMusicBasketItem(item));

  const contentUnitLower = allVideo ? "video" : allMusic ? "parça" : "öğe";
  const contentUnitTitle = allVideo ? "Video" : allMusic ? "Parça" : "Öğe";
  const searchPlaceholder = allVideo
    ? "Sepette video veya kanal ara..."
    : allMusic
    ? "Sepette parça veya sanatçı ara..."
    : "Sepette başlık veya kanal ara...";

  const selMusic = selected.length > 0 && selected.every(isMusicBasketItem);
  const selVideo = selected.length > 0 && selected.every((item) => !isMusicBasketItem(item));

  let actionUnitLower = contentUnitLower;
  let actionUnitTitle = contentUnitTitle;

  if (preset?.format_type === "video") {
    actionUnitLower = selVideo ? "video" : "öğe";
    actionUnitTitle = selVideo ? "Video" : "Öğe";
  } else if (preset?.format_type === "audio") {
    actionUnitLower = selMusic ? "parça" : "ses";
    actionUnitTitle = selMusic ? "Parça" : "Ses";
  }

  return {
    contentUnitLower,
    contentUnitTitle,
    actionUnitLower,
    actionUnitTitle,
    searchPlaceholder,
  };
}

/**
 * Sepetteki toplam parça/video sayısını hesaplar (parça listesi olan albüm/listelerin içindeki parçaları toplar).
 */
export function countBasketTracks(items) {
  if (!Array.isArray(items)) return 0;
  let total = 0;
  for (const item of items) {
    if (!item) continue;
    total += Array.isArray(item.tracks) && item.tracks.length > 0 ? item.tracks.length : 1;
  }
  return total;
}

/**
 * Sepet içindeki bir listeden tek bir parçayı çıkarır; son parça da çıkarılırsa listeyi sepetten siler.
 */
export function removeTrackFromBasketItem(basket, itemKey, trackIndex) {
  if (!Array.isArray(basket) || !itemKey) return basket || [];
  const idx = Number(trackIndex);
  if (!Number.isInteger(idx) || idx < 0) return basket;
  const out = [];
  for (const item of basket) {
    if (item.key !== itemKey) {
      out.push(item);
      continue;
    }
    if (!Array.isArray(item.tracks) || idx >= item.tracks.length) {
      out.push(item);
      continue;
    }
    const nextTracks = item.tracks.filter((_, i) => i !== idx);
    if (nextTracks.length > 0) {
      out.push({ ...item, tracks: nextTracks });
    }
  }
  return out;
}

/**
 * İndirmeye gönderilecek sepet öğelerini açar: parça listesi içeren listeler yalnızca o parçaları üretir.
 */
export function expandBasketItemsForDownload(items) {
  if (!Array.isArray(items)) return [];
  const out = [];
  const seen = new Set();
  const pushUnique = (entry) => {
    if (!entry?.url) return;
    const det = detectMediaUrl(entry.url);
    const dedupeKey = det ? `${det.source}:${det.kind}:${det.id}` : entry.url;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    out.push({
      url: det ? det.normalizedUrl : entry.url,
      title: entry.title || "",
      channel: entry.channel || "",
      thumbnail: entry.thumbnail || "",
      duration: Number.isFinite(entry.duration) ? entry.duration : 0,
    });
  };
  for (const item of items) {
    if (!item) continue;
    if (Array.isArray(item.tracks) && item.tracks.length > 0) {
      for (const track of item.tracks) pushUnique(track);
    } else {
      pushUnique(item);
    }
  }
  return out;
}

/**
 * Sepetteki bir öğenin başlık, kanal ve küçük resim bilgisini sonradan zenginleştirir.
 */
export function mergeBasketMetadata(basket, key, patch) {
  if (!Array.isArray(basket) || !key || !patch) return basket;
  let changed = false;
  const next = basket.map((item) => {
    if (item.key !== key) return item;
    const nextTitle =
      patch.title && isLikelyRawId(item.title, item.id || item.key.split(":")[2])
        ? String(patch.title).trim().slice(0, 140)
        : item.title;
    const nextChannel =
      !item.channel && patch.channel
        ? String(patch.channel).trim().slice(0, 80)
        : item.channel;
    const nextThumb =
      !item.thumbnail && patch.thumbnail
        ? String(patch.thumbnail).trim()
        : item.thumbnail;
    if (
      nextTitle === item.title &&
      nextChannel === item.channel &&
      nextThumb === item.thumbnail
    ) {
      return item;
    }
    changed = true;
    return {
      ...item,
      title: nextTitle,
      channel: nextChannel,
      thumbnail: nextThumb,
    };
  });
  return changed ? next : basket;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function parseSpeedToBytes(speedStr) {
  if (!speedStr || typeof speedStr !== "string") return 0;
  const m = speedStr.trim().match(/^([\d.]+)\s*(B|Ki?B|Mi?B|Gi?B)\/s$/i);
  if (!m) return 0;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === "b") return val;
  if (unit === "kb" || unit === "kib") return val * 1024;
  if (unit === "mb" || unit === "mib") return val * 1024 * 1024;
  if (unit === "gb" || unit === "gib") return val * 1024 * 1024 * 1024;
  return 0;
}

export function formatAggregateSpeed(tasks) {
  let bytes = 0;
  for (const t of tasks || []) {
    if (t.status === "downloading") {
      bytes += parseSpeedToBytes(t.speed);
    }
  }
  if (bytes <= 0) return "";
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  return `${(bytes / Math.pow(1024, idx)).toFixed(1)} ${units[idx]}`;
}
