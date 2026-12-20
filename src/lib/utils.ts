import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { audioBytes, tableVideoBytes } from "@/lib/sizeEstimate";

const WINDOWS_RESERVED = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "COM1",
  "COM2",
  "COM3",
  "COM4",
  "COM5",
  "COM6",
  "COM7",
  "COM8",
  "COM9",
  "LPT1",
  "LPT2",
  "LPT3",
  "LPT4",
  "LPT5",
  "LPT6",
  "LPT7",
  "LPT8",
  "LPT9",
]);

/**
 * Tailwind CSS sınıflarını koşullu olarak birleştirir.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Saniye değerini "MM:SS" veya "HH:MM:SS" formatına çevirir.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * Saniyeyi kırpıcı input'u için "HH:MM:SS" veya "MM:SS" formatına çevirir.
 */
export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  if (h > 0) {
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

/**
 * "SS", "MM:SS" veya "HH:MM:SS" string'ini saniyeye çevirir. Geçersizse null döner.
 */
export function parseTimestamp(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  const parts = trimmed.split(":");
  if (parts.length < 2 || parts.length > 3) return null;

  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;

  if (nums.length === 2) {
    return nums[0] * 60 + nums[1];
  }
  return nums[0] * 3600 + nums[1] * 60 + nums[2];
}

/**
 * Byte değerini okunabilir boyut formatına çevirir (KB, MB, GB).
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

/**
 * yt-dlp hız metnini ("4.25MiB/s", "850KiB/s", "1.2MB/s") byte/saniye değerine çevirir.
 */
export function parseSpeedToBytesPerSec(speed: string): number {
  const match = speed
    .trim()
    .match(/^([\d.]+)\s*(B|Ki?B|Mi?B|Gi?B)\/s$/i);
  if (!match) return 0;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val < 0) return 0;
  const unit = match[2].toLowerCase();
  if (unit === "b") return val;
  if (unit === "kb" || unit === "kib") return val * 1024;
  if (unit === "mb" || unit === "mib") return val * 1024 * 1024;
  if (unit === "gb" || unit === "gib") return val * 1024 * 1024 * 1024;
  return 0;
}

/**
 * Byte/sn hızını okunabilir metne çevirir ("4.2 MB/s").
 */
export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return "";
  return `${formatFileSize(bytesPerSec)}/s`;
}

/**
 * Unix timestamp (ms) değerini yerel tarih-saat metnine çevirir.
 */
export function formatCompletedDate(epochMs: number, lang: "tr" | "en"): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return "";
  try {
    return new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : "en-US", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(epochMs));
  } catch {
    return "";
  }
}

/**
 * URL'nin YouTube veya Spotify linki olup olmadığını kontrol eder.
 */
export function detectUrlType(url: string): "youtube" | "spotify" | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  const ytRegex =
    /(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch|playlist|shorts\/|browse\/(?:MPREb_|VL))|youtu\.be\/)/i;
  const spotifyRegex =
    /open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?(?:(?:track|album|playlist|search)\/|collection\/tracks)/i;

  if (ytRegex.test(trimmed)) return "youtube";
  if (spotifyRegex.test(trimmed)) return "spotify";
  return null;
}

/**
 * Windows/macOS/Linux uyumlu dosya adı sanitizasyonu.
 */
export function sanitizeFilename(raw: string, maxLen = 100): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*]/g, "-")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .replace(/\.+$/g, "")
    .trim();

  if (!cleaned) return "untitled";
  const stem = cleaned.split(".")[0].toUpperCase();
  if (WINDOWS_RESERVED.has(stem)) {
    return `_${cleaned}`;
  }
  return cleaned;
}

export function sanitizeFolderName(raw: string, maxLen = 50): string {
  const result = sanitizeFilename(raw, maxLen);
  return result === "untitled" ? "Playlist" : result;
}

/**
 * Süre, tip ve kaliteye göre tahmini dosya boyutunu (MB) hesaplar.
 */
export function estimateSizeMB(
  durationSeconds: number,
  type: "video" | "audio",
  quality: string,
  ext = "mp3"
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  const bytes =
    type === "video"
      ? tableVideoBytes(durationSeconds, quality)
      : audioBytes(durationSeconds, quality, ext);
  return bytes / 1_000_000;
}
