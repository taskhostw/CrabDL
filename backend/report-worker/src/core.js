/**
 * CrabDL Hata Raporu ve Yönetim Botu: saf çekirdek yardımcılar.
 * Hem Cloudflare Worker çalışma zamanında hem Vitest birim testlerinde çalışır.
 */

export const MAX_BODY_BYTES = 96_000;
export const REPORT_ENC_INFO = "crabdl-report-v1";
export const VALID_CATEGORIES = ["bug", "download", "improvement", "performance"];
export const VALID_SEVERITIES = ["low", "medium", "high", "critical"];
export const VALID_STATUSES = ["new", "triaging", "resolved", "wontfix"];

export const STATUS_META = {
  new: { label: "Yeni", icon: "🆕" },
  triaging: { label: "İnceleniyor", icon: "🔍" },
  resolved: { label: "Çözüldü", icon: "✅" },
  wontfix: { label: "Reddedildi", icon: "🚫" },
};

export const SEVERITY_META = {
  critical: { label: "Kritik", icon: "🔴" },
  high: { label: "Yüksek", icon: "🟠" },
  medium: { label: "Orta", icon: "🟡" },
  low: { label: "Düşük", icon: "🟢" },
};

export const CATEGORY_META = {
  bug: { label: "Hata", tag: "BUG" },
  download: { label: "İndirme", tag: "DOWNLOAD" },
  improvement: { label: "İyileştirme", tag: "IMPROVEMENT" },
  performance: { label: "Performans", tag: "PERF" },
};

/**
 * Sunucu tarafı ikinci katman kişisel veri (PII) temizleyici.
 * Kullanıcı klasör adlarını, proxy kimlik bilgilerini, e-postaları ve uzun hex anahtarlarını maskeler.
 */
export function scrubPii(input) {
  if (typeof input !== "string" || !input) return "";
  let s = input;
  // Windows kullanıcı klasörü: C:\Users\AdSoyad\...
  s = s.replace(/([A-Za-z]:\\Users\\)([^\\/\s"'<>|]+)/gi, "$1<USER>");
  // macOS / Linux kullanıcı klasörü
  s = s.replace(/(\/(?:Users|home)\/)([^/\s"'<>|]+)/g, "$1<USER>");
  // Proxy kimlik bilgileri: http://user:pass@host
  s = s.replace(/(https?|socks5h?):\/\/([^/\s@:]+):([^/\s@]+)@/gi, "$1://<REDACTED>@");
  // E-posta adresleri
  s = s.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "<EMAIL>");
  // 32+ haneli hex token / anahtarlar
  s = s.replace(/\b[a-fA-F0-9]{32,}\b/g, "<TOKEN>");
  return s;
}

/**
 * İç içe JSON nesnelerindeki tüm metin alanlarını özyinelemeli olarak PII filtresinden geçirir.
 */
export function scrubDeep(value, depth = 0) {
  if (depth > 8) return null;
  if (typeof value === "string") return scrubPii(value);
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => scrubDeep(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(value)) {
      if (count++ >= 80) break;
      out[k] = scrubDeep(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function clip(text, maxLen) {
  const s = String(text ?? "").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text ?? ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Aynı rapor içeriğinin tekrar gönderilmesini engellemek için normalleştirilmiş parmak izi üretir.
 */
export async function computeReportFingerprint(category, title, description, steps = "") {
  const norm = (s) =>
    String(s ?? "")
      .replace(/[İı]/g, "i")
      .toLowerCase()
      .replace(/\u0307/g, "")
      .trim()
      .replace(/\s+/g, " ");
  const canonical = `${norm(category)}\n${norm(title)}\n${norm(description)}\n${norm(steps)}`;
  return sha256Hex(`crabdl-dup:${canonical}`);
}

export function sanitizeClientId(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return /^[A-Za-z0-9_-]{16,96}$/.test(s) ? s : "";
}

export function sanitizeTrackingToken(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return /^[a-fA-F0-9]{32,128}$/.test(s) ? s.toLowerCase() : "";
}

/**
 * Sabit zamanlı gizli anahtar karşılaştırması (uzunluk bilgisini sızdırmamak için önce SHA-256 özetler).
 */
export async function timingSafeEqualStr(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string" || !expected) {
    return false;
  }
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  const ua = new Uint8Array(a);
  const ub = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0;
}

export function randomHex(byteLength = 4) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function base64ToBytes(b64) {
  const clean = String(b64 ?? "").trim();
  if (!clean) throw new Error("empty_b64");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/**
 * Gönderilen gövdenin v1 uçtan uca şifreli zarf olup olmadığını denetler.
 */
export function isEncryptedEnvelope(data) {
  return Boolean(
    data &&
      typeof data === "object" &&
      data.v === 1 &&
      typeof data.k === "string" &&
      typeof data.s === "string" &&
      typeof data.n === "string" &&
      typeof data.c === "string" &&
      data.k.length >= 64 &&
      data.k.length <= 160 &&
      data.s.length >= 16 &&
      data.s.length <= 64 &&
      data.n.length >= 12 &&
      data.n.length <= 32 &&
      data.c.length >= 20
  );
}

/**
 * ECDH (P-256) + HKDF-SHA256 + AES-256-GCM şifreli rapor zarfını çözer.
 */
export async function decryptReportEnvelope(envelope, pkcs8PrivateKeyB64) {
  if (!isEncryptedEnvelope(envelope)) {
    throw new Error("invalid_envelope");
  }
  const privBytes = base64ToBytes(pkcs8PrivateKeyB64);
  const ephPubBytes = base64ToBytes(envelope.k);
  const salt = base64ToBytes(envelope.s);
  const iv = base64ToBytes(envelope.n);
  const ciphertext = base64ToBytes(envelope.c);

  if (ephPubBytes.length !== 65 || salt.length !== 16 || iv.length !== 12 || ciphertext.length < 17) {
    throw new Error("invalid_envelope_sizes");
  }

  const [serverPriv, ephPub] = await Promise.all([
    crypto.subtle.importKey(
      "pkcs8",
      privBytes,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"]
    ),
    crypto.subtle.importKey(
      "raw",
      ephPubBytes,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      []
    ),
  ]);

  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: ephPub },
    serverPriv,
    256
  );
  const hkdfKey = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  const infoBytes = new TextEncoder().encode(REPORT_ENC_INFO);
  const aesKey = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: infoBytes },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: infoBytes },
    aesKey,
    ciphertext
  );
  const jsonText = new TextDecoder("utf-8", { fatal: true }).decode(plainBuf);
  return JSON.parse(jsonText);
}

/**
 * Test ve doğrulama amaçlı ECDH (P-256) + HKDF-SHA256 + AES-256-GCM şifreli zarf oluşturur.
 */
export async function encryptReportEnvelope(payloadObj, rawPublicKeyB64) {
  const serverPubBytes = base64ToBytes(rawPublicKeyB64);
  const serverPub = await crypto.subtle.importKey(
    "raw",
    serverPubBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const eph = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const ephPubBytes = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: serverPub },
    eph.privateKey,
    256
  );

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const hkdfKey = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  const infoBytes = new TextEncoder().encode(REPORT_ENC_INFO);
  const aesKey = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: infoBytes },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );

  const plainBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const ctBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: infoBytes },
    aesKey,
    plainBytes
  );

  return {
    v: 1,
    k: bytesToBase64(ephPubBytes),
    s: bytesToBase64(salt),
    n: bytesToBase64(iv),
    c: bytesToBase64(new Uint8Array(ctBuf)),
  };
}

/**
 * Gövdeyi sınırlı boyutta akış olarak okur ve JSON ayrıştırır (bellek taşmasını önler).
 */
export async function readBoundedJson(request, maxBytes = MAX_BODY_BYTES) {
  const lenHeader = request.headers.get("content-length");
  if (lenHeader) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, status: 413, error: "İstek boyutu sınırı aşıldı." };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: "Boş istek gövdesi." };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false, status: 413, error: "İstek boyutu sınırı aşıldı." };
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder("utf-8", { fatal: false }).decode(merged);
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Geçersiz JSON gövdesi." };
  }
}

function sanitizeReportId(rawId, nowMs) {
  const candidate = typeof rawId === "string" ? rawId.trim() : "";
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{4,48}$/.test(candidate)) {
    return candidate;
  }
  return `CRABDL-${nowMs}-${randomHex(2)}`;
}

/**
 * Gelen CrabDL hata raporunu doğrular, normalleştirir ve ikinci katman PII temizliğinden geçirir.
 */
export function validateAndNormalizeReport(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Rapor verisi nesne olmalıdır." };
  }

  const category = VALID_CATEGORIES.includes(raw.category) ? raw.category : "bug";
  const severity = VALID_SEVERITIES.includes(raw.severity) ? raw.severity : "medium";

  const title = clip(scrubPii(typeof raw.title === "string" ? raw.title : ""), 200);
  const description = clip(
    scrubPii(typeof raw.description === "string" ? raw.description : ""),
    4000
  );
  const steps = clip(
    scrubPii(typeof raw.steps_to_reproduce === "string" ? raw.steps_to_reproduce : ""),
    3000
  );

  if (title.length < 3) {
    return { ok: false, error: "Konu başlığı en az 3 karakter olmalıdır." };
  }
  if (description.length < 10) {
    return { ok: false, error: "Açıklama en az 10 karakter olmalıdır." };
  }

  const reportId = sanitizeReportId(raw.report_id, nowMs);
  const diagnostics =
    raw.diagnostics && typeof raw.diagnostics === "object"
      ? scrubDeep(raw.diagnostics)
      : null;

  const appVersion = clip(String(diagnostics?.app_version || "unknown"), 32);
  const os = clip(String(diagnostics?.os || "unknown"), 32);
  const arch = clip(String(diagnostics?.arch || "unknown"), 32);
  const ytdlpVersion = clip(String(diagnostics?.ytdlp_version || ""), 48);
  const ffmpegVersion = clip(String(diagnostics?.ffmpeg_version || ""), 64);
  const recentLogs = Array.isArray(diagnostics?.recent_logs)
    ? diagnostics.recent_logs
    : [];

  const cleanPayload = {
    report_id: reportId,
    category,
    severity,
    title,
    description,
    steps_to_reproduce: steps,
    diagnostics,
    received_at: nowMs,
  };

  const fallbackMd = [
    `# [${CATEGORY_META[category].tag}] ${title}`,
    "",
    `- **Rapor Kimliği:** \`${reportId}\``,
    `- **Kategori:** \`${category}\``,
    `- **Öncelik:** \`${severity}\``,
    `- **Sürüm / Sistem:** v${appVersion} (${os}/${arch})`,
    "",
    "## Açıklama",
    "",
    description,
    ...(steps ? ["", "## Yeniden Oluşturma Adımları", "", steps] : []),
  ].join("\n");

  const markdown =
    typeof raw.markdown === "string" && raw.markdown.trim().length > 0
      ? clip(scrubPii(raw.markdown), 16_000)
      : fallbackMd;

  return {
    ok: true,
    record: {
      report_id: reportId,
      status: "new",
      category,
      severity,
      title,
      description,
      steps_to_reproduce: steps,
      app_version: appVersion,
      os,
      arch,
      ytdlp_version: ytdlpVersion,
      ffmpeg_version: ffmpegVersion,
      recent_error_count: recentLogs.length,
      payload_json: JSON.stringify(cleanPayload, null, 2),
      markdown,
      github_issue_number: null,
      github_issue_url: null,
      telegram_message_id: null,
      resolution_note: "",
      created_at: nowMs,
      updated_at: nowMs,
    },
  };
}

/**
 * GitHub Issues API için temiz başlık, etiketler ve katlanabilir ham JSON içeren gövde üretir.
 */
export function buildGithubIssuePayload(record) {
  const cat = CATEGORY_META[record.category] || CATEGORY_META.bug;
  const sev = SEVERITY_META[record.severity] || SEVERITY_META.medium;
  const issueTitle = clip(`[${cat.tag}][${sev.label.toUpperCase()}] ${record.title}`, 240);
  const labels = [
    "crabdl-report",
    `cat:${record.category}`,
    `sev:${record.severity}`,
  ];
  const jsonClipped = clip(record.payload_json, 25_000);
  const body = [
    record.markdown,
    "",
    "---",
    "<details>",
    "<summary>Ham Anonim JSON Paketi</summary>",
    "",
    "```json",
    jsonClipped,
    "```",
    "</details>",
    "",
    `> CrabDL otomatik rapor toplayıcı tarafından kaydedildi (\`${record.report_id}\`).`,
  ].join("\n");

  return { title: issueTitle, body, labels };
}

/**
 * Telegram sohbeti için okunaklı, HTML güvenli rapor özet kartı üretir.
 */
export function formatTelegramReportHtml(record) {
  const sev = SEVERITY_META[record.severity] || SEVERITY_META.medium;
  const cat = CATEGORY_META[record.category] || CATEGORY_META.bug;
  const st = STATUS_META[record.status] || STATUS_META.new;

  let recentLines = "";
  try {
    const parsed = JSON.parse(record.payload_json);
    const logs = Array.isArray(parsed?.diagnostics?.recent_logs)
      ? parsed.diagnostics.recent_logs.slice(0, 3)
      : [];
    if (logs.length > 0) {
      const formatted = logs
        .map((l) => `[${l.module || "app"}] ${clip(l.message || "", 120)}`)
        .join("\n");
      recentLines = `\n\n<b>Son Kayıtlar (${record.recent_error_count}):</b>\n<pre>${escapeHtml(formatted)}</pre>`;
    }
  } catch {
    // JSON çözümlenemezse kayıt önizlemesini atla
  }

  const lines = [
    `${sev.icon} <b>${escapeHtml(cat.label)}</b> | ${escapeHtml(sev.label)} | ${st.icon} <b>${escapeHtml(st.label)}</b>`,
    `<code>${escapeHtml(record.report_id)}</code>`,
    "",
    `<b>${escapeHtml(clip(record.title, 180))}</b>`,
    escapeHtml(clip(record.description, 1200)),
  ];

  if (record.steps_to_reproduce) {
    lines.push("", `<b>Adımlar:</b>\n${escapeHtml(clip(record.steps_to_reproduce, 500))}`);
  }

  const sysParts = [
    `CrabDL v${record.app_version || "?"}`,
    `${record.os || "?"}/${record.arch || "?"}`,
  ];
  if (record.ytdlp_version) sysParts.push(`yt-dlp ${record.ytdlp_version}`);
  if (record.ffmpeg_version) sysParts.push(clip(record.ffmpeg_version, 28));

  lines.push("", `<b>Sistem:</b> <code>${escapeHtml(sysParts.join(" · "))}</code>`);

  if (record.github_issue_url && record.github_issue_number) {
    lines.push(
      `<b>GitHub:</b> <a href="${escapeHtml(record.github_issue_url)}">Issue #${record.github_issue_number}</a>`
    );
  }

  if (record.resolution_note) {
    lines.push(`<b>Çözüm / Cevap:</b> ${escapeHtml(clip(record.resolution_note, 800))}`);
  }

  return clip(`${lines.join("\n")}${recentLines}`, 3950);
}

/**
 * Rapor kartının altındaki etkileşimli Telegram satır içi düğmelerini oluşturur.
 */
export function buildReportInlineKeyboard(record) {
  const id = record.report_id;
  const rows = [];
  const hasNote = Boolean(record.resolution_note && String(record.resolution_note).trim());

  if (record.status === "resolved" || record.status === "wontfix") {
    rows.push([
      { text: "📄 JSON İndir", callback_data: `cb:json:${id}` },
      { text: "🔄 Yeniden Aç", callback_data: `cb:st:new:${id}` },
    ]);
    rows.push([
      {
        text: hasNote ? "✏️ Cevabı Düzenle" : "💬 Çözüme Cevap Yaz",
        callback_data: `cb:reply:note:${id}`,
      },
    ]);
  } else {
    rows.push([
      { text: "📄 JSON İndir", callback_data: `cb:json:${id}` },
      record.status === "triaging"
        ? { text: "🆕 Yeniye Al", callback_data: `cb:st:new:${id}` }
        : { text: "🔍 İnceleniyor", callback_data: `cb:st:triaging:${id}` },
    ]);
    rows.push([
      { text: "✅ Çözüldü", callback_data: `cb:st:resolved:${id}` },
      { text: "💬 Cevapla & Çöz", callback_data: `cb:reply:resolve:${id}` },
    ]);
    rows.push([
      {
        text: hasNote ? "✏️ Cevabı Düzenle" : "💬 Cevap Ekle",
        callback_data: `cb:reply:note:${id}`,
      },
      { text: "🚫 Reddet", callback_data: `cb:st:wontfix:${id}` },
    ]);
  }

  if (record.github_issue_url) {
    rows.push([
      {
        text: record.github_issue_number
          ? `🔗 GitHub Issue #${record.github_issue_number}`
          : "🔗 GitHub Issue",
        url: record.github_issue_url,
      },
    ]);
  }

  return { inline_keyboard: rows };
}

export function formatStatsHtml(stats) {
  const byStatus = stats.by_status || {};
  const byCat = stats.by_category || {};
  const bySev = stats.by_severity || {};
  const versions = stats.by_version || [];

  const openTotal = (byStatus.new || 0) + (byStatus.triaging || 0);
  const lines = [
    "📊 <b>CrabDL Rapor Özeti</b>",
    "",
    `<b>Toplam:</b> ${stats.total || 0} rapor (<b>${openTotal}</b> açık)`,
    `🆕 Yeni: ${byStatus.new || 0} | 🔍 İnceleniyor: ${byStatus.triaging || 0}`,
    `✅ Çözüldü: ${byStatus.resolved || 0} | 🚫 Reddedildi: ${byStatus.wontfix || 0}`,
    "",
    "<b>Kategori:</b>",
    `Hata: ${byCat.bug || 0} · İndirme: ${byCat.download || 0} · İyileştirme: ${byCat.improvement || 0} · Performans: ${byCat.performance || 0}`,
    "",
    "<b>Öncelik:</b>",
    `🔴 Kritik: ${bySev.critical || 0} · 🟠 Yüksek: ${bySev.high || 0} · 🟡 Orta: ${bySev.medium || 0} · 🟢 Düşük: ${bySev.low || 0}`,
  ];

  if (versions.length > 0) {
    lines.push(
      "",
      "<b>Sürümler:</b>",
      versions
        .slice(0, 6)
        .map((v) => `v${escapeHtml(v.app_version)}: ${v.count}`)
        .join(" · ")
    );
  }

  return lines.join("\n");
}

export function formatReportListHtml(rows, filter, page) {
  const filterLabels = {
    open: "Açık Raporlar",
    new: "Yeni Raporlar",
    triaging: "İncelenen Raporlar",
    resolved: "Çözülen Raporlar",
    wontfix: "Reddedilen Raporlar",
    all: "Tüm Raporlar",
  };
  const heading = filterLabels[filter] || "Raporlar";
  if (!rows.length) {
    return `📭 <b>${heading}</b>\nBu filtrede kayıt bulunmuyor.`;
  }

  const lines = [`📋 <b>${heading}</b> (Sayfa ${page + 1})`, ""];
  rows.forEach((r, idx) => {
    const sev = SEVERITY_META[r.severity] || SEVERITY_META.medium;
    const st = STATUS_META[r.status] || STATUS_META.new;
    lines.push(
      `${idx + 1}. ${sev.icon}${st.icon} <b>${escapeHtml(clip(r.title, 70))}</b>\n` +
        `   <code>${escapeHtml(r.report_id)}</code> · v${escapeHtml(r.app_version)} · ${escapeHtml(r.category)}`
    );
  });
  lines.push("", "Detay ve JSON için aşağıdaki rapor düğmesine dokunun.");
  return lines.join("\n");
}

export function buildListKeyboard(rows, filter, page, hasMore) {
  const keyboard = rows.map((r, idx) => [
    {
      text: `${idx + 1}. ${clip(r.title, 30)}`,
      callback_data: `cb:view:${r.report_id}`,
    },
    {
      text: "📄 JSON",
      callback_data: `cb:json:${r.report_id}`,
    },
  ]);

  const nav = [];
  if (page > 0) {
    nav.push({ text: "◀ Önceki", callback_data: `cb:list:${filter}:${page - 1}` });
  }
  if (hasMore) {
    nav.push({ text: "Sonraki ▶", callback_data: `cb:list:${filter}:${page + 1}` });
  }
  if (nav.length) keyboard.push(nav);

  keyboard.push([
    { text: "Açık", callback_data: "cb:list:open:0" },
    { text: "Çözüldü", callback_data: "cb:list:resolved:0" },
    { text: "Tümü", callback_data: "cb:list:all:0" },
  ]);

  return { inline_keyboard: keyboard };
}

/**
 * Telegram satır içi buton callback verisini doğrular ve ayrıştırır.
 */
export function parseCallbackData(raw) {
  if (typeof raw !== "string" || !raw.startsWith("cb:")) return null;
  const parts = raw.split(":");
  if (parts[1] === "json" && parts[2]) {
    return { action: "json", reportId: parts[2] };
  }
  if (parts[1] === "view" && parts[2]) {
    return { action: "view", reportId: parts[2] };
  }
  if (parts[1] === "st" && VALID_STATUSES.includes(parts[2]) && parts[3]) {
    return { action: "status", status: parts[2], reportId: parts[3] };
  }
  if (
    parts[1] === "reply" &&
    (parts[2] === "resolve" || parts[2] === "note") &&
    parts[3]
  ) {
    return { action: "reply", mode: parts[2], reportId: parts[3] };
  }
  if (parts[1] === "list" && parts[2]) {
    const page = Math.max(0, Number.parseInt(parts[3] || "0", 10) || 0);
    return { action: "list", filter: parts[2], page };
  }
  return null;
}

export function formatTelegramHelpHtml() {
  return [
    "🦀 <b>CrabDL Rapor Yönetim Botu</b>",
    "",
    "<b>Komutlar:</b>",
    "/stats : Genel rapor istatistikleri ve sürüm dağılımı",
    "/open : Açık raporları listele (butonlarla incele ve JSON indir)",
    "/list [new|triaging|resolved|wontfix|all] : Duruma göre listele",
    "/report &lt;CRABDL-ID&gt; : Tek raporun tam detay kartını aç",
    "/json &lt;CRABDL-ID&gt; : Raporun ham .json dosyasını indir",
    "/search &lt;kelime&gt; : Başlık, açıklama, sürüm veya hata kaydında ara",
    "/triage &lt;CRABDL-ID&gt; [not] : İncelemeye al ve isteğe bağlı kullanıcı notu yaz",
    "/note &lt;CRABDL-ID&gt; &lt;not&gt; : Raporun durum notunu güncelle (uygulamada görünür)",
    "/resolve &lt;CRABDL-ID&gt; [not] : Çözüldü işaretle ve GitHub Issue'yu kapat",
    "/wontfix &lt;CRABDL-ID&gt; [not] : Kapat/reddet ve isteğe bağlı not bırak",
    "/reopen &lt;CRABDL-ID&gt; : Raporu ve GitHub Issue'yu yeniden aç",
    "/help : Bu yardım menüsü",
    "",
    "<b>Hızlı cevap:</b> Herhangi bir rapor kartını doğrudan <b>Yanıtla</b> ile cevaplayabilir veya karttaki <b>Cevapla &amp; Çöz</b> / <b>Çözüme Cevap Yaz</b> düğmesine dokunabilirsiniz.",
  ].join("\n");
}
