import type {
  AppSettings,
  NamingContext,
  NamingIssue,
  NamingPreview,
  NamingPreviewRequest,
  VideoInfo,
} from "@/types";

/**
 * Dosya adlandırma yardımcıları. Şablonun kesin çözümlemesi Rust tarafındadır
 * (`core/naming.rs`); burada görsel blok dönüştürücüleri, anlık yerel önizleme
 * tahmincisi ve arayüz sabitleri tutulur.
 */

export const NAMING_TOKENS = [
  "title",
  "artist",
  "track",
  "channel",
  "playlist",
  "index",
  "total",
  "id",
  "quality",
  "type",
  "source",
  "date",
  "year",
  "month",
  "day",
  "duration",
] as const;

export type NamingToken = (typeof NAMING_TOKENS)[number];

export type NamingFolderMode = "none" | "playlist" | "artist" | "channel";
export type NamingSeparator = " - " | ". " | "_" | " ";

export const NAMING_FOLDER_MODES: readonly NamingFolderMode[] = [
  "none",
  "playlist",
  "artist",
  "channel",
];

export const NAMING_SEPARATORS: readonly NamingSeparator[] = [
  " - ",
  ". ",
  "_",
  " ",
];

export const PRIMARY_NAMING_TOKENS: readonly NamingToken[] = [
  "title",
  "artist",
  "track",
  "channel",
  "index",
  "quality",
  "date",
  "duration",
];

export const SECONDARY_NAMING_TOKENS: readonly NamingToken[] = [
  "playlist",
  "total",
  "source",
  "type",
  "year",
  "month",
  "day",
  "id",
];

const KNOWN_TOKEN_SET = new Set<string>(NAMING_TOKENS);
const FOLDER_TOKENS = new Set<string>(["playlist", "artist", "channel"]);
const MAX_TEMPLATE_LEN = 200;

export interface NamingPreset {
  id: string;
  template: string;
  scope: "single" | "playlist" | "both";
}

export const NAMING_PRESETS: readonly NamingPreset[] = [
  { id: "title", template: "{title}", scope: "both" },
  { id: "artistTrack", template: "{artist} - {track}", scope: "both" },
  { id: "titleQuality", template: "{title} [{quality}]", scope: "both" },
  { id: "dateTitle", template: "{date} {title}", scope: "both" },
  { id: "channelTitle", template: "{channel} - {title}", scope: "both" },
  { id: "indexTitle", template: "{index} - {title}", scope: "playlist" },
  { id: "indexArtistTrack", template: "{index}. {artist} - {track}", scope: "playlist" },
  { id: "playlistFolder", template: "{playlist}/{index} - {title}", scope: "playlist" },
  { id: "artistFolder", template: "{artist}/{track}", scope: "both" },
  { id: "channelFolder", template: "{channel}/{title}", scope: "both" },
];

export interface ParsedVisualTemplate {
  folder: NamingFolderMode;
  separator: NamingSeparator;
  blocks: NamingToken[];
  /** Şablon 1'e 1 görsel blok + tek ayraç biçiminde mi ifade ediliyor? */
  isSimple: boolean;
}

/**
 * Bir adlandırma şablonunu görsel blok düzenleyicisi durumuna ayrıştırır.
 * Özel biçimlendirici (`:upper`, `|`, `[...]`) içeren şablonlarda da blokları çıkarır
 * ve `isSimple: false` işaretler.
 */
export function parseTemplateToVisual(template: string): ParsedVisualTemplate {
  const trimmed = template.trim();
  if (!trimmed) {
    return { folder: "none", separator: " - ", blocks: ["title"], isSimple: true };
  }

  const segments = trimmed
    .split(/[\\/]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..");

  let folder: NamingFolderMode = "none";
  let filePart = trimmed;
  let folderSimple = true;

  if (segments.length === 2) {
    const folderMatch = segments[0].match(/^\{([a-z]+)\}$/i);
    const folderName = folderMatch?.[1]?.toLowerCase() ?? "";
    if (FOLDER_TOKENS.has(folderName)) {
      folder = folderName as NamingFolderMode;
      filePart = segments[1];
    } else {
      folderSimple = false;
      filePart = segments[1];
    }
  } else if (segments.length === 1) {
    filePart = segments[0];
  } else if (segments.length > 2) {
    folderSimple = false;
    filePart = segments[segments.length - 1];
  }

  // Basit blok + tek ayraç eşleşmesini dene
  if (folderSimple) {
    const singleToken = filePart.match(/^\{([a-z]+)\}$/i);
    if (singleToken && KNOWN_TOKEN_SET.has(singleToken[1].toLowerCase())) {
      return {
        folder,
        separator: " - ",
        blocks: [singleToken[1].toLowerCase() as NamingToken],
        isSimple: true,
      };
    }

    for (const sep of NAMING_SEPARATORS) {
      const parts = filePart.split(sep);
      if (parts.length < 2) continue;
      const parsed: NamingToken[] = [];
      let allSimple = true;
      for (const p of parts) {
        const m = p.match(/^\{([a-z]+)\}$/i);
        if (!m || !KNOWN_TOKEN_SET.has(m[1].toLowerCase())) {
          allSimple = false;
          break;
        }
        parsed.push(m[1].toLowerCase() as NamingToken);
      }
      if (allSimple && parsed.length >= 2) {
        return { folder, separator: sep, blocks: parsed, isSimple: true };
      }
    }
  }

  // Karma / gelişmiş şablon: bilinen blokları sırayla çıkar
  const extracted: NamingToken[] = [];
  for (const match of filePart.matchAll(/\{([a-z]+)/gi)) {
    const name = match[1].toLowerCase();
    if (KNOWN_TOKEN_SET.has(name)) {
      extracted.push(name as NamingToken);
    }
  }

  let detectedSep: NamingSeparator = " - ";
  if (filePart.includes(" - ")) detectedSep = " - ";
  else if (filePart.includes(". ")) detectedSep = ". ";
  else if (filePart.includes("_")) detectedSep = "_";
  else if (filePart.includes(" ")) detectedSep = " ";

  return {
    folder,
    separator: detectedSep,
    blocks: extracted.length > 0 ? extracted : ["title"],
    isSimple: false,
  };
}

/** Görsel blok, ayraç ve klasör seçiminden geçerli CrabDL şablon metni üretir. */
export function buildTemplateFromVisual(
  folder: NamingFolderMode,
  blocks: readonly NamingToken[],
  separator: NamingSeparator
): string {
  const safeBlocks: readonly NamingToken[] = blocks.length > 0 ? blocks : ["title"];
  const stem = safeBlocks.map((b) => `{${b}}`).join(separator);
  return folder === "none" ? stem : `{${folder}}/${stem}`;
}

function splitArtistTrack(rawTitle: string, channel: string): { artist: string; track: string } {
  const cleaned = rawTitle
    .replace(/\s*[\[(][^)\]]*(official|video|audio|lyrics|hd|4k|mv|visualizer)[^)\]]*[\])]\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const dashIdx = cleaned.indexOf(" - ");
  if (dashIdx > 0 && dashIdx < cleaned.length - 3) {
    return {
      artist: cleaned.slice(0, dashIdx).trim(),
      track: cleaned.slice(dashIdx + 3).trim(),
    };
  }
  return {
    artist: channel.trim(),
    track: cleaned || rawTitle.trim(),
  };
}

function sanitizeSegmentLocal(raw: string): string {
  return raw
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/\s*-\s*-\s*/g, " - ")
    .replace(/^\s*[-._]+\s*|\s*[-._]+\s*$/g, "")
    .replace(/\[\s*\]|\(\s*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatDurationCompact(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m${String(s).padStart(2, "0")}s`;
  return `${m}m${String(s).padStart(2, "0")}s`;
}

/**
 * Rust önizleme çağrısı yanıt verene kadar (veya tarayıcı mock ortamında) anlık,
 * sıfır gecikmeli canlı dosya adı önizlemesi üretir.
 */
export function estimateLocalNamingPreview(req: NamingPreviewRequest): NamingPreview {
  const issues: NamingIssue[] = [];
  const trimmed = req.template.trim();

  if (!trimmed) {
    return { path: "", issues: [{ code: "empty", detail: "" }] };
  }
  if (trimmed.length > MAX_TEMPLATE_LEN) {
    issues.push({ code: "too_long", detail: String(MAX_TEMPLATE_LEN) });
  }

  const { artist, track } = splitArtistTrack(req.title, req.naming.channel);
  const dateStr = req.naming.date || localDateString();
  const [year = "", month = "", day = ""] = dateStr.split("-");
  const totalDigits = Math.max(2, String(req.naming.total || 0).length);
  const indexStr =
    req.naming.index > 0 ? String(req.naming.index).padStart(totalDigits, "0") : "";
  const qualityStr =
    req.format_type === "video"
      ? req.quality === "best"
        ? "best"
        : req.quality.endsWith("p")
        ? req.quality
        : `${req.quality}p`
      : req.quality === "0"
      ? "VBR"
      : req.quality;

  const tokenValues: Record<NamingToken, string> = {
    title: req.title.trim(),
    artist,
    track,
    channel: req.naming.channel.trim(),
    playlist: req.naming.playlist_title.trim(),
    index: indexStr,
    total: req.naming.total > 0 ? String(req.naming.total) : "",
    id: req.naming.media_id.trim(),
    quality: qualityStr,
    type: req.format_type,
    source: req.naming.source.trim(),
    date: dateStr,
    year,
    month,
    day,
    duration: req.naming.duration > 0 ? formatDurationCompact(req.naming.duration) : "",
  };

  const evalSegment = (seg: string): string => {
    let out = "";
    let i = 0;
    while (i < seg.length) {
      const ch = seg[i];
      if (ch === "{") {
        if (seg[i + 1] === "{") {
          out += "{";
          i += 2;
          continue;
        }
        const close = seg.indexOf("}", i + 1);
        if (close === -1) {
          issues.push({ code: "unclosed_brace", detail: "" });
          out += "{";
          i += 1;
          continue;
        }
        const inner = seg.slice(i + 1, close);
        const [head, modSpec = ""] = inner.split(":", 2);
        const names = head
          .split("|")
          .map((n) => n.trim().toLowerCase())
          .filter(Boolean);
        if (names.length === 0) {
          issues.push({ code: "empty_token", detail: "" });
        } else {
          let resolved = "";
          for (const name of names) {
            if (!KNOWN_TOKEN_SET.has(name)) {
              issues.push({ code: "unknown_token", detail: name });
            } else if (!resolved) {
              resolved = tokenValues[name as NamingToken] ?? "";
            }
          }
          for (const rawMod of modSpec.split(",").map((m) => m.trim().toLowerCase()).filter(Boolean)) {
            if (/^\d+$/.test(rawMod)) {
              const n = Number(rawMod);
              if (names[0] === "index" && req.naming.index > 0) {
                resolved = String(req.naming.index).padStart(Math.min(n, 8), "0");
              } else {
                resolved = resolved.slice(0, n);
              }
            } else if (rawMod === "upper" || rawMod === "uppercase") {
              resolved = resolved.toUpperCase();
            } else if (rawMod === "lower" || rawMod === "lowercase") {
              resolved = resolved.toLowerCase();
            } else if (rawMod === "snake") {
              resolved = resolved.replace(/\s+/g, "_");
            } else if (rawMod === "kebab" || rawMod === "dash") {
              resolved = resolved.replace(/\s+/g, "-");
            } else if (rawMod === "nospace") {
              resolved = resolved.replace(/\s+/g, "");
            } else if (rawMod !== "title" && rawMod !== "capitalize" && rawMod !== "ascii" && rawMod !== "auto") {
              issues.push({ code: "unknown_modifier", detail: rawMod });
            }
          }
          out += resolved;
        }
        i = close + 1;
      } else if (ch === "}") {
        if (seg[i + 1] === "}") {
          out += "}";
          i += 2;
        } else {
          issues.push({ code: "stray_brace", detail: "" });
          out += "}";
          i += 1;
        }
      } else {
        out += ch;
        i += 1;
      }
    }
    return sanitizeSegmentLocal(out);
  };

  const rawSegments = trimmed
    .split(/[\\/]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..");

  const resolvedSegments = rawSegments.map(evalSegment).filter(Boolean);
  const templateMentionsPlaylist = /\{[^}]*\bplaylist\b/i.test(trimmed);
  if (
    req.naming.use_playlist_folder &&
    !templateMentionsPlaylist &&
    req.naming.playlist_title.trim()
  ) {
    resolvedSegments.unshift(sanitizeSegmentLocal(req.naming.playlist_title));
  }

  const stem = resolvedSegments.pop() || sanitizeSegmentLocal(req.title) || "media";
  const fileName = `${stem}.${req.ext}`;
  const baseDir = (req.output_dir ?? "").replace(/[\\/]+$/, "");
  const sep = baseDir.includes("\\") ? "\\" : "/";
  const fullParts = baseDir ? [baseDir, ...resolvedSegments, fileName] : [...resolvedSegments, fileName];

  // Yinelenen hata kodlarını tekilleştir
  const seen = new Set<string>();
  const uniqueIssues = issues.filter((it) => {
    const key = `${it.code}:${it.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    path: fullParts.join(sep),
    issues: uniqueIssues,
  };
}

/** Yerel `YYYY-MM-DD` (saat dilimine duyarlı, UTC kayması yok). */
export function localDateString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Bir indirme toplu işinin (playlist veya sepet) adlandırma bilgisi. */
export interface BatchNaming {
  playlistTitle: string;
  total: number;
  indexById: Map<string, number>;
  useFolder: boolean;
}

/**
 * Sıra numaraları listenin tamamına göre verilir; kullanıcı yalnızca bir kısmını seçse bile
 * 12. şarkı her zaman "12" olarak kalır.
 */
export function buildBatchNaming(
  allVideos: VideoInfo[],
  playlistTitle: string,
  useFolder: boolean
): BatchNaming {
  const indexById = new Map<string, number>();
  allVideos.forEach((v, i) => {
    if (!indexById.has(v.id)) indexById.set(v.id, i + 1);
  });
  return { playlistTitle, total: allVideos.length, indexById, useFolder };
}

export function buildNamingContext(
  video: VideoInfo,
  source: string,
  batch?: BatchNaming
): NamingContext {
  return {
    index: batch?.indexById.get(video.id) ?? 0,
    total: batch?.total ?? 0,
    playlist_title: batch?.playlistTitle ?? "",
    channel: video.channel ?? "",
    media_id: video.id,
    source,
    duration: Math.max(0, Math.round(video.duration || 0)),
    date: localDateString(),
    use_playlist_folder: batch?.useFolder ?? false,
  };
}

export function pickTemplate(
  settings: Pick<AppSettings, "filename_template" | "playlist_filename_template">,
  isPlaylist: boolean
): string {
  const chosen = isPlaylist
    ? settings.playlist_filename_template
    : settings.filename_template;
  return chosen?.trim() ? chosen : "{title}";
}

/** İmleç konumuna `{token}` ekler. Seçili metin varsa onun yerine yazar. */
export function insertToken(
  template: string,
  token: string,
  selectionStart: number | null,
  selectionEnd: number | null
): { value: string; caret: number } {
  const start = selectionStart ?? template.length;
  const end = selectionEnd ?? start;
  const piece = `{${token}}`;
  return {
    value: template.slice(0, start) + piece + template.slice(end),
    caret: start + piece.length,
  };
}
