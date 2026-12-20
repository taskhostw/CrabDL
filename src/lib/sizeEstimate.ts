import type { SizeHints, VideoInfo } from "@/types";

/**
 * İndirme boyutu tahmini.
 *
 * Gerçek format boyutları varsa (tek video analizi veya boyut yoklaması) doğrudan onlar kullanılır.
 * Yoksa, yt-dlp'nin varsayılan seçimine (av01 > vp9 > avc1) yakın ölçülmüş bir tabloya düşülür ve
 * listedeki ilk videonun gerçek boyutundan türetilen bir katsayıyla kalibre edilir. Aynı kanalın
 * videoları benzer bit hızına sahip olduğu için bu, sabit bir tabloya göre çok daha isabetlidir.
 */

/** Çözünürlük başına video akışı için ölçülmüş ortanca MB/dk (av01/vp9 ağırlıklı). */
const VIDEO_MB_PER_MIN: ReadonlyArray<readonly [number, number]> = [
  [144, 0.4],
  [240, 0.7],
  [360, 1.2],
  [480, 2.2],
  [720, 4.5],
  [1080, 9.5],
  [1440, 36],
  [2160, 70],
  [4320, 260],
];

/** En iyi ses akışı (Opus ~130 kbps). */
const AUDIO_STREAM_MB_PER_MIN = 1.0;
const MB = 1_000_000;

export interface EstimateOptions {
  type: "video" | "audio";
  quality: string;
  ext: string;
}

/** `"1080"` -> 1080, `"best"` -> sonsuz. */
function heightLimit(quality: string): number {
  if (quality === "best") return Number.POSITIVE_INFINITY;
  const n = parseInt(quality, 10);
  return Number.isFinite(n) && n > 0 ? n : Number.POSITIVE_INFINITY;
}

function audioKbps(quality: string, ext: string): number {
  const e = ext.toLowerCase();
  if (e === "wav") return 1411.2;
  if (e === "flac") return 900;
  const q = quality.toUpperCase();
  const n = parseInt(q, 10);
  if (q.endsWith("K") && Number.isFinite(n) && n > 0) return n;
  // "0" ve benzeri: LAME V0 ortalama ~245 kbps, kayıpsız kaynaklardan çevirmeyen formatlar ~130
  return e === "mp3" ? 245 : 130;
}

/** Ses dönüştürme çıktısı sabit bit hızıyla bilinir, tahmin neredeyse kesindir. */
export function audioBytes(durationSec: number, quality: string, ext: string): number {
  if (!(durationSec > 0)) return 0;
  return Math.round((audioKbps(quality, ext) * 1000 * durationSec) / 8);
}

/** Tablo tabanlı video tahmini (video + ses akışı). */
export function tableVideoBytes(durationSec: number, quality: string): number {
  if (!(durationSec > 0)) return 0;
  const limit = heightLimit(quality);
  let perMin = VIDEO_MB_PER_MIN[0][1];
  for (const [h, mb] of VIDEO_MB_PER_MIN) {
    if (h <= limit) perMin = mb;
  }
  const mins = durationSec / 60;
  return Math.round((perMin + AUDIO_STREAM_MB_PER_MIN) * mins * MB);
}

/** Gerçek format boyutlarından video + ses tahmini. İstenen sınırın altındaki en yüksek çözünürlük. */
export function hintedVideoBytes(hints: SizeHints, quality: string): number {
  if (hints.video.length === 0) return 0;
  const limit = heightLimit(quality);
  const sorted = [...hints.video].sort((a, b) => a.height - b.height);
  let pick = sorted[0];
  for (const h of sorted) {
    if (h.height <= limit) pick = h;
  }
  return pick.bytes + hints.audio_bytes;
}

/**
 * İlk gerçek ölçümden kalibrasyon katsayısı: gerçek / tablo. Aşırı uçlara karşı sınırlıdır.
 * Ölçüm yoksa 1.
 */
export function calibrationFactor(
  sample: Pick<VideoInfo, "duration" | "size_hints"> | undefined,
  quality: string
): number {
  if (!sample || !sample.size_hints || !(sample.duration > 0)) return 1;
  const actual = hintedVideoBytes(sample.size_hints, quality);
  const table = tableVideoBytes(sample.duration, quality);
  if (actual <= 0 || table <= 0) return 1;
  return Math.min(4, Math.max(0.25, actual / table));
}

export function estimateVideoBytes(
  video: Pick<VideoInfo, "duration" | "size_hints">,
  opts: EstimateOptions,
  calibration = 1
): number {
  if (opts.type === "audio") return audioBytes(video.duration, opts.quality, opts.ext);
  if (video.size_hints) {
    const real = hintedVideoBytes(video.size_hints, opts.quality);
    if (real > 0) return real;
  }
  return Math.round(tableVideoBytes(video.duration, opts.quality) * calibration);
}

export function estimateTotalBytes(
  videos: ReadonlyArray<Pick<VideoInfo, "duration" | "size_hints">>,
  opts: EstimateOptions,
  calibration = 1
): number {
  let total = 0;
  for (const v of videos) total += estimateVideoBytes(v, opts, calibration);
  return total;
}

/** `1.2 GB`, `640 MB`. Ondalık (1000 tabanlı), dosya yöneticisindeki "GB" ile uyumlu. */
export function formatBytesApprox(bytes: number): string {
  if (!(bytes > 0)) return "";
  const mb = bytes / MB;
  if (mb >= 1000) return `${(mb / 1000).toFixed(1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(1)} MB`;
}
