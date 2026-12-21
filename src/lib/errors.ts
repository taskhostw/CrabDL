import { translate, type Language } from "@/lib/i18n";

/**
 * Rust'tan gelen hatalar iki biçimdedir: düz metin (eski komutlar) ve `ApiError` nesnesi
 * (`{ code, message, needs_cookies }`). Bu modül ikisini de tek bir biçime getirip kullanıcıya
 * yerelleştirilmiş, eyleme yönelik bir açıklama üretir. Ham teknik metin yalnızca ayrıntıdır.
 */

export interface NormalizedError {
  code: string;
  detail: string;
  needsCookies: boolean;
}

export interface ErrorDescription extends NormalizedError {
  title: string;
  hint: string;
}

/** yt-dlp kaynaklı kodlar `queue.err.*` anahtarlarını kullanır (bkz. `core/errors.rs`). */
const YTDLP_CODES = new Set([
  "private",
  "unavailable",
  "terminated",
  "age_restricted",
  "members_only",
  "bot_check",
  "geo_blocked",
  "copyright",
  "live_pending",
  "rate_limited",
  "network",
  "disk_full",
  "postprocess",
]);

/** Uygulama içi (komut, dosya, motor) kodlar `err.*` anahtarlarını kullanır. */
const APP_CODES = new Set([
  "invalid_url",
  "spotify",
  "parse",
  "empty",
  "engine_missing",
  "permission",
  "file_missing",
  "file_in_use",
  "internal",
  "unknown",
]);

export class AppError extends Error {
  readonly code: string;
  readonly needsCookies: boolean;

  constructor(code: string, detail: string, needsCookies = false) {
    super(detail);
    this.name = "AppError";
    this.code = code;
    this.needsCookies = needsCookies;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Düz metin hatalardan kodu tahmin eder (Windows hata kodları dahil). */
export function inferCodeFromText(text: string): string {
  const t = text.toLowerCase();
  if (/os error 5\b|access is denied|permission denied|erişim engellendi/.test(t)) return "permission";
  if (/os error 112\b|no space left|disk full|yetersiz disk/.test(t)) return "disk_full";
  if (/os error 32\b|used by another process|başka bir işlem/.test(t)) return "file_in_use";
  if (/os error [23]\b|no such file|cannot find the (path|file)|bulunamadı/.test(t)) return "file_missing";
  if (
    /timed out|zaman aşımı|error sending request|dns|connection (reset|refused|aborted)|os error 10054|os error 10060|os error 10061|network is unreachable|unable to connect|güncelleme sunucusuna ulaşılamadı|indirme sunucusu hata döndü|failed to fetch|http 5\d\d|http 404/.test(
      t
    )
  )
    return "network";
  if (/yt-dlp çalıştırılamadı|ffmpeg çalıştırılamadı|ffprobe çalıştırılamadı|binary|motor/.test(t)) return "engine_missing";
  if (/lock error|state lock|poisoned/.test(t)) return "internal";
  return "unknown";
}

export function normalizeError(err: unknown): NormalizedError {
  if (err instanceof AppError) {
    return { code: err.code, detail: err.message, needsCookies: err.needsCookies };
  }
  if (isRecord(err) && typeof err.code === "string" && typeof err.message === "string") {
    return {
      code: err.code,
      detail: err.message,
      needsCookies: err.needs_cookies === true || err.needsCookies === true,
    };
  }
  if (err instanceof Error) {
    return { code: inferCodeFromText(err.message), detail: err.message, needsCookies: false };
  }
  const text = typeof err === "string" ? err : safeStringify(err);
  return { code: inferCodeFromText(text), detail: text, needsCookies: false };
}

function safeStringify(v: unknown): string {
  try {
    const s = JSON.stringify(v);
    return s === undefined ? String(v) : s;
  } catch {
    return String(v);
  }
}

/** Tauri `invoke` reddini `AppError`'a çevirir. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const n = normalizeError(err);
  return new AppError(n.code, n.detail, n.needsCookies);
}

export function describeError(err: unknown, lang: Language): ErrorDescription {
  const n = normalizeError(err);
  const key = YTDLP_CODES.has(n.code)
    ? `queue.err.${n.code}`
    : APP_CODES.has(n.code)
    ? `err.${n.code}`
    : "err.unknown";
  return {
    ...n,
    title: translate(lang, key),
    hint: translate(lang, `${key}.desc`),
  };
}

/** Tek satırlık gösterim: "Başlık. Açıklama". Düz metin durumlarına uygundur. */
export function formatError(err: unknown, lang: Language): string {
  const d = describeError(err, lang);
  return d.hint ? `${d.title}. ${d.hint}` : d.title;
}
