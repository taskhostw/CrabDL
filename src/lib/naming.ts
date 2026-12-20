import type { AppSettings, NamingContext, VideoInfo } from "@/types";

/**
 * Dosya adlandırma yardımcıları. Şablonun gerçek çözümlemesi Rust tarafındadır
 * (`core/naming.rs`); burada yalnızca bağlam üretilir ve arayüz sabitleri tutulur.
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
