/**
 * CrabDL Otomatik Hata Raporu Toplayıcı + GitHub Issues Köprüsü + Telegram Yönetim Botu.
 * Cloudflare Workers + D1 (SQLite) üzerinde sıfır harici bağımlılıkla çalışır.
 */

import {
  CATEGORY_META,
  MAX_BODY_BYTES,
  STATUS_META,
  VALID_CATEGORIES,
  VALID_SEVERITIES,
  VALID_STATUSES,
  buildGithubIssuePayload,
  buildListKeyboard,
  buildReportInlineKeyboard,
  clip,
  computeReportFingerprint,
  decryptReportEnvelope,
  escapeHtml,
  formatReportListHtml,
  formatStatsHtml,
  formatTelegramHelpHtml,
  formatTelegramReportHtml,
  isEncryptedEnvelope,
  parseCallbackData,
  readBoundedJson,
  sanitizeClientId,
  sanitizeTrackingToken,
  scrubPii,
  sha256Hex,
  timingSafeEqualStr,
  validateAndNormalizeReport,
} from "./core.js";

const PAGE_SIZE = 5;
const DAY_MS = 86_400_000;

function secret(env, key) {
  return String(env?.[key] ?? "").trim();
}

function logInfo(message, extra = {}) {
  console.log(JSON.stringify({ level: "info", message, ...extra }));
}

function logError(message, extra = {}) {
  console.error(JSON.stringify({ level: "error", message, ...extra }));
}

function jsonResp(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

// ========================
// D1 Veri Katmanı
// ========================

async function checkRateLimit(db, ipHash, maxHits, windowSec, nowMs) {
  const windowMs = windowSec * 1000;
  const bucket = Math.floor(nowMs / windowMs);
  const bucketKey = `${ipHash}:${bucket}`;
  const expiresAt = (bucket + 1) * windowMs;

  await db
    .prepare(
      `INSERT INTO rate_limits (bucket_key, hits, expires_at)
       VALUES (?1, 1, ?2)
       ON CONFLICT(bucket_key) DO UPDATE SET hits = hits + 1`
    )
    .bind(bucketKey, expiresAt)
    .run();

  const row = await db
    .prepare("SELECT hits FROM rate_limits WHERE bucket_key = ?1")
    .bind(bucketKey)
    .first();

  const hits = Number(row?.hits || 1);
  return {
    allowed: hits <= maxHits,
    hits,
    retryAfterSec: Math.max(1, Math.ceil((expiresAt - nowMs) / 1000)),
  };
}

async function pruneExpiredRateLimits(db, nowMs) {
  await db
    .prepare("DELETE FROM rate_limits WHERE expires_at < ?1")
    .bind(nowMs)
    .run();
}

async function insertReport(db, record, ipHash, meta = {}) {
  await db
    .prepare(
      `INSERT INTO reports (
        report_id, status, category, severity, title, description, steps_to_reproduce,
        app_version, os, arch, ytdlp_version, ffmpeg_version, recent_error_count,
        payload_json, markdown, github_issue_number, github_issue_url,
        telegram_message_id, resolution_note, ip_hash, client_hash, content_hash,
        tracking_token_hash, created_at, updated_at
      ) VALUES (
        ?1, ?2, ?3, ?4, ?5, ?6, ?7,
        ?8, ?9, ?10, ?11, ?12, ?13,
        ?14, ?15, ?16, ?17,
        ?18, ?19, ?20, ?21, ?22,
        ?23, ?24, ?25
      )`
    )
    .bind(
      record.report_id,
      record.status,
      record.category,
      record.severity,
      record.title,
      record.description,
      record.steps_to_reproduce,
      record.app_version,
      record.os,
      record.arch,
      record.ytdlp_version,
      record.ffmpeg_version,
      record.recent_error_count,
      record.payload_json,
      record.markdown,
      record.github_issue_number,
      record.github_issue_url,
      record.telegram_message_id,
      record.resolution_note,
      ipHash,
      meta.clientHash || "",
      meta.contentHash || "",
      meta.trackingTokenHash || "",
      record.created_at,
      record.updated_at
    )
    .run();
}

async function findDuplicateReport(db, contentHash, ipHash, clientHash, sinceMs) {
  if (!contentHash) return null;
  if (clientHash) {
    return db
      .prepare(
        `SELECT report_id, status, created_at FROM reports
         WHERE content_hash = ?1 AND created_at >= ?2 AND (client_hash = ?3 OR ip_hash = ?4)
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(contentHash, sinceMs, clientHash, ipHash)
      .first();
  }
  return db
    .prepare(
      `SELECT report_id, status, created_at FROM reports
       WHERE content_hash = ?1 AND created_at >= ?2 AND ip_hash = ?3
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(contentHash, sinceMs, ipHash)
    .first();
}

async function getLatestSubmissionTime(db, ipHash, clientHash) {
  const row = clientHash
    ? await db
        .prepare(
          `SELECT MAX(created_at) AS last_at FROM reports
           WHERE client_hash = ?1 OR ip_hash = ?2`
        )
        .bind(clientHash, ipHash)
        .first()
    : await db
        .prepare("SELECT MAX(created_at) AS last_at FROM reports WHERE ip_hash = ?1")
        .bind(ipHash)
        .first();
  return Number(row?.last_at || 0);
}

async function getDailyUsage(db, column, hashValue, sinceMs) {
  if (!hashValue) return { count: 0, oldest: 0 };
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count, MIN(created_at) AS oldest FROM reports
       WHERE ${column} = ?1 AND created_at >= ?2`
    )
    .bind(hashValue, sinceMs)
    .first();
  return {
    count: Number(row?.count || 0),
    oldest: Number(row?.oldest || 0),
  };
}

async function getReportById(db, reportId) {
  return db
    .prepare("SELECT * FROM reports WHERE report_id = ?1")
    .bind(reportId)
    .first();
}

async function getReportByTelegramMessageId(db, messageId) {
  if (!Number.isFinite(messageId) || messageId <= 0) return null;
  return db
    .prepare("SELECT * FROM reports WHERE telegram_message_id = ?1 LIMIT 1")
    .bind(messageId)
    .first();
}

async function updateReportLinks(db, reportId, patch) {
  const fields = [];
  const binds = [];
  if (patch.github_issue_number !== undefined) {
    fields.push(`github_issue_number = ?${binds.length + 1}`);
    binds.push(patch.github_issue_number);
  }
  if (patch.github_issue_url !== undefined) {
    fields.push(`github_issue_url = ?${binds.length + 1}`);
    binds.push(patch.github_issue_url);
  }
  if (patch.telegram_message_id !== undefined) {
    fields.push(`telegram_message_id = ?${binds.length + 1}`);
    binds.push(patch.telegram_message_id);
  }
  if (!fields.length) return;
  fields.push(`updated_at = ?${binds.length + 1}`);
  binds.push(Date.now());
  binds.push(reportId);
  await db
    .prepare(`UPDATE reports SET ${fields.join(", ")} WHERE report_id = ?${binds.length}`)
    .bind(...binds)
    .run();
}

async function updateReportStatus(db, reportId, status, resolutionNote = null) {
  const nowMs = Date.now();
  if (resolutionNote !== null) {
    await db
      .prepare(
        "UPDATE reports SET status = ?1, resolution_note = ?2, updated_at = ?3 WHERE report_id = ?4"
      )
      .bind(status, clip(scrubPii(resolutionNote), 1500), nowMs, reportId)
      .run();
  } else {
    await db
      .prepare("UPDATE reports SET status = ?1, updated_at = ?2 WHERE report_id = ?3")
      .bind(status, nowMs, reportId)
      .run();
  }
  return getReportById(db, reportId);
}

async function queryReports(db, filters = {}) {
  const clauses = [];
  const binds = [];

  if (filters.status === "open") {
    clauses.push("status IN ('new', 'triaging')");
  } else if (filters.status && VALID_STATUSES.includes(filters.status)) {
    clauses.push(`status = ?${binds.length + 1}`);
    binds.push(filters.status);
  }

  if (filters.category && VALID_CATEGORIES.includes(filters.category)) {
    clauses.push(`category = ?${binds.length + 1}`);
    binds.push(filters.category);
  }

  if (filters.severity && VALID_SEVERITIES.includes(filters.severity)) {
    clauses.push(`severity = ?${binds.length + 1}`);
    binds.push(filters.severity);
  }

  if (filters.version) {
    clauses.push(`app_version = ?${binds.length + 1}`);
    binds.push(String(filters.version).trim());
  }

  if (filters.q) {
    const pattern = `%${String(filters.q).trim()}%`;
    const idx = binds.length + 1;
    clauses.push(
      `(report_id LIKE ?${idx} OR title LIKE ?${idx} OR description LIKE ?${idx} OR app_version LIKE ?${idx} OR payload_json LIKE ?${idx})`
    );
    binds.push(pattern);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = Math.min(50, Math.max(1, Number(filters.limit) || 20));
  const offset = Math.max(0, Number(filters.offset) || 0);

  const sql = `SELECT report_id, status, category, severity, title, description,
    app_version, os, arch, ytdlp_version, recent_error_count,
    github_issue_number, github_issue_url, telegram_message_id,
    resolution_note, created_at, updated_at
    FROM reports ${where}
    ORDER BY created_at DESC
    LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`;

  const res = await db
    .prepare(sql)
    .bind(...binds, limit, offset)
    .all();

  return res.results || [];
}

async function queryStats(db) {
  const [totalRes, statusRes, catRes, sevRes, verRes] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS total FROM reports").first(),
    db.prepare("SELECT status, COUNT(*) AS count FROM reports GROUP BY status").all(),
    db.prepare("SELECT category, COUNT(*) AS count FROM reports GROUP BY category").all(),
    db.prepare("SELECT severity, COUNT(*) AS count FROM reports GROUP BY severity").all(),
    db
      .prepare(
        "SELECT app_version, COUNT(*) AS count FROM reports GROUP BY app_version ORDER BY count DESC LIMIT 10"
      )
      .all(),
  ]);

  const toMap = (rows, key) => {
    const out = {};
    for (const r of rows || []) out[r[key]] = Number(r.count || 0);
    return out;
  };

  return {
    total: Number(totalRes?.total || 0),
    by_status: toMap(statusRes.results, "status"),
    by_category: toMap(catRes.results, "category"),
    by_severity: toMap(sevRes.results, "severity"),
    by_version: (verRes.results || []).map((r) => ({
      app_version: r.app_version,
      count: Number(r.count || 0),
    })),
  };
}

// ========================
// GitHub Issues Entegrasyonu
// ========================

function parseGithubRepo(repoStr) {
  const clean = String(repoStr || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\/+$/, "");
  const parts = clean.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { owner: parts[0], repo: parts[1] };
}

async function githubFetch(env, path, method = "GET", body = null) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret(env, "GITHUB_TOKEN")}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "CrabDL-ReportWorker/1.0",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const errText = clip(await res.text().catch(() => ""), 300);
    throw new Error(`GitHub API HTTP ${res.status}: ${errText}`);
  }
  return res.json();
}

async function createGithubIssue(env, record) {
  if (!secret(env, "GITHUB_TOKEN")) return null;
  const repo = parseGithubRepo(secret(env, "GITHUB_REPO"));
  if (!repo) return null;

  const payload = buildGithubIssuePayload(record);
  const created = await githubFetch(
    env,
    `/repos/${repo.owner}/${repo.repo}/issues`,
    "POST",
    payload
  );
  return {
    number: Number(created.number),
    url: String(created.html_url),
  };
}

async function syncGithubIssueStatus(env, record, note = "") {
  if (!secret(env, "GITHUB_TOKEN") || !record?.github_issue_number) return;
  const repo = parseGithubRepo(secret(env, "GITHUB_REPO"));
  if (!repo) return;

  const isClosed = record.status === "resolved" || record.status === "wontfix";
  const labels = [
    "crabdl-report",
    `cat:${record.category}`,
    `sev:${record.severity}`,
  ];
  if (record.status !== "new") {
    labels.push(`status:${record.status}`);
  }

  const patchBody = {
    state: isClosed ? "closed" : "open",
    labels,
    ...(isClosed
      ? { state_reason: record.status === "resolved" ? "completed" : "not_planned" }
      : {}),
  };

  await githubFetch(
    env,
    `/repos/${repo.owner}/${repo.repo}/issues/${record.github_issue_number}`,
    "PATCH",
    patchBody
  );

  const st = STATUS_META[record.status] || STATUS_META.new;
  const commentLines = [`Durum **${st.label}** olarak güncellendi.`];
  if (note) commentLines.push("", `Not: ${note}`);

  await githubFetch(
    env,
    `/repos/${repo.owner}/${repo.repo}/issues/${record.github_issue_number}/comments`,
    "POST",
    { body: commentLines.join("\n") }
  );
}

// ========================
// Telegram Bot Entegrasyonu
// ========================

async function telegramCall(env, method, payload, isFormData = false) {
  const url = `https://api.telegram.org/bot${secret(env, "TELEGRAM_BOT_TOKEN")}/${method}`;
  const res = await fetch(url, {
    method: "POST",
    headers: isFormData ? undefined : { "Content-Type": "application/json" },
    body: isFormData ? payload : JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(
      `Telegram ${method} HTTP ${res.status}: ${data?.description || "unknown"}`
    );
  }
  return data.result;
}

async function sendTelegramReportCard(env, chatId, record) {
  return telegramCall(env, "sendMessage", {
    chat_id: chatId,
    text: formatTelegramReportHtml(record),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: buildReportInlineKeyboard(record),
  });
}

async function editTelegramReportCard(env, chatId, messageId, record) {
  return telegramCall(env, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: formatTelegramReportHtml(record),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: buildReportInlineKeyboard(record),
  });
}

async function sendTelegramJsonDocument(env, chatId, record) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append(
    "caption",
    `${record.report_id} | ${CATEGORY_META[record.category]?.label || record.category} | v${record.app_version}`
  );
  form.append(
    "document",
    new Blob([record.payload_json], { type: "application/json" }),
    `${record.report_id}.json`
  );
  return telegramCall(env, "sendDocument", form, true);
}

async function sendTelegramText(env, chatId, html, replyMarkup = undefined) {
  return telegramCall(env, "sendMessage", {
    chat_id: chatId,
    text: html,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function answerCallback(env, callbackQueryId, text) {
  return telegramCall(env, "answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text: clip(text, 180),
  }).catch(() => {});
}

// ========================
// Uç Nokta İşleyicileri
// ========================

async function handleIngestReport(request, env, ctx) {
  const nowMs = Date.now();
  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const ipHash = (await sha256Hex(`crabdl-rl:${clientIp}`)).slice(0, 24);

  const maxHits = Math.max(1, Number(env.RATE_LIMIT_MAX_HITS) || 6);
  const windowSec = Math.max(60, Number(env.RATE_LIMIT_WINDOW_SEC) || 600);
  const rl = await checkRateLimit(env.DB, ipHash, maxHits, windowSec, nowMs);
  if (!rl.allowed) {
    logInfo("report rate limited", { ipHash, hits: rl.hits });
    return jsonResp(
      { ok: false, error: "Çok fazla rapor gönderildi. Lütfen biraz sonra tekrar deneyin." },
      429,
      { "Retry-After": String(rl.retryAfterSec) }
    );
  }

  ctx.waitUntil(pruneExpiredRateLimits(env.DB, nowMs).catch(() => {}));

  const parsed = await readBoundedJson(request, MAX_BODY_BYTES);
  if (!parsed.ok) {
    return jsonResp({ ok: false, error: parsed.error }, parsed.status);
  }

  let reportPayload = parsed.data;
  const encPrivateKey = secret(env, "REPORT_ENC_PRIVATE_KEY");
  if (encPrivateKey) {
    if (!isEncryptedEnvelope(parsed.data)) {
      return jsonResp({ ok: false, error: "Geçersiz istek." }, 400);
    }
    try {
      reportPayload = await decryptReportEnvelope(parsed.data, encPrivateKey);
    } catch {
      return jsonResp({ ok: false, error: "Geçersiz istek." }, 400);
    }
  }

  const validated = validateAndNormalizeReport(reportPayload, nowMs);
  if (!validated.ok) {
    return jsonResp({ ok: false, error: validated.error }, 400);
  }

  const record = validated.record;
  const existing = await getReportById(env.DB, record.report_id);
  if (existing) {
    return jsonResp({
      ok: true,
      report_id: existing.report_id,
      status: existing.status,
      duplicate: true,
    });
  }

  const clientId = sanitizeClientId(reportPayload?.client_id);
  const trackingToken = sanitizeTrackingToken(reportPayload?.tracking_token);
  const [clientHash, trackingTokenHash, contentHash] = await Promise.all([
    clientId ? sha256Hex(`crabdl-cid:${clientId}`).then((h) => h.slice(0, 32)) : Promise.resolve(""),
    trackingToken ? sha256Hex(`crabdl-track:${trackingToken}`) : Promise.resolve(""),
    computeReportFingerprint(
      record.category,
      record.title,
      record.description,
      record.steps_to_reproduce
    ),
  ]);

  const sinceDayMs = nowMs - DAY_MS;

  // 1. Aynı içerikli rapor tekrarını engelle (24 saat penceresi)
  const dup = await findDuplicateReport(env.DB, contentHash, ipHash, clientHash, sinceDayMs);
  if (dup) {
    logInfo("duplicate report blocked", {
      ipHash,
      existing_report_id: dup.report_id,
    });
    return jsonResp(
      {
        ok: false,
        code: "duplicate_report",
        existing_report_id: dup.report_id,
        error: `Bu rapor daha önce gönderildi (${dup.report_id}). Gönderilen Raporlarım sekmesinden durumunu takip edebilirsiniz.`,
      },
      409
    );
  }

  // 2. Kullanıcı / IP bekleme süresi (cooldown, varsayılan 10 dk)
  const cooldownSec = Math.max(10, Number(env.CLIENT_COOLDOWN_SEC) || 600);
  const lastAt = await getLatestSubmissionTime(env.DB, ipHash, clientHash);
  if (lastAt > 0 && nowMs - lastAt < cooldownSec * 1000) {
    const retryAfterSec = Math.max(1, Math.ceil((lastAt + cooldownSec * 1000 - nowMs) / 1000));
    const mins = Math.floor(retryAfterSec / 60);
    const secs = retryAfterSec % 60;
    const waitLabel =
      mins > 0
        ? secs > 0
          ? `${mins} dk ${secs} sn`
          : `${mins} dk`
        : `${retryAfterSec} saniye`;
    logInfo("report cooldown active", { ipHash, retryAfterSec });
    return jsonResp(
      {
        ok: false,
        code: "cooldown",
        retry_after_sec: retryAfterSec,
        error: `Yeni bir rapor göndermeden önce ${waitLabel} bekleyin.`,
      },
      429,
      { "Retry-After": String(retryAfterSec) }
    );
  }

  // 3. Kullanıcı ID ve IP bazlı 24 saatlik kota
  const clientDailyLimit = Math.max(1, Number(env.CLIENT_DAILY_LIMIT) || 5);
  const ipDailyLimit = Math.max(clientDailyLimit, Number(env.IP_DAILY_LIMIT) || 10);
  const [clientUsage, ipUsage] = await Promise.all([
    getDailyUsage(env.DB, "client_hash", clientHash, sinceDayMs),
    getDailyUsage(env.DB, "ip_hash", ipHash, sinceDayMs),
  ]);

  if (clientHash && clientUsage.count >= clientDailyLimit) {
    const retryAfterSec = Math.max(
      60,
      Math.ceil(((clientUsage.oldest || nowMs) + DAY_MS - nowMs) / 1000)
    );
    logInfo("client daily limit reached", { clientHash, count: clientUsage.count });
    return jsonResp(
      {
        ok: false,
        code: "daily_limit",
        limit: clientDailyLimit,
        retry_after_sec: retryAfterSec,
        error: `24 saatlik rapor gönderme limitine (${clientDailyLimit}) ulaştınız. Lütfen daha sonra tekrar deneyin.`,
      },
      429,
      { "Retry-After": String(retryAfterSec) }
    );
  }

  if (ipUsage.count >= ipDailyLimit) {
    const retryAfterSec = Math.max(
      60,
      Math.ceil(((ipUsage.oldest || nowMs) + DAY_MS - nowMs) / 1000)
    );
    logInfo("ip daily limit reached", { ipHash, count: ipUsage.count });
    return jsonResp(
      {
        ok: false,
        code: "daily_limit",
        limit: ipDailyLimit,
        retry_after_sec: retryAfterSec,
        error: "24 saatlik rapor gönderme limitine ulaştınız. Lütfen daha sonra tekrar deneyin.",
      },
      429,
      { "Retry-After": String(retryAfterSec) }
    );
  }

  await insertReport(env.DB, record, ipHash, {
    clientHash,
    contentHash,
    trackingTokenHash,
  });

  let githubInfo = null;
  if (secret(env, "GITHUB_TOKEN") && secret(env, "GITHUB_REPO")) {
    try {
      githubInfo = await createGithubIssue(env, record);
      if (githubInfo) {
        record.github_issue_number = githubInfo.number;
        record.github_issue_url = githubInfo.url;
      }
    } catch (err) {
      logError("github issue creation failed", {
        report_id: record.report_id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  let telegramMessageId = null;
  const tgChatId = secret(env, "TELEGRAM_CHAT_ID");
  if (secret(env, "TELEGRAM_BOT_TOKEN") && tgChatId) {
    try {
      const sent = await sendTelegramReportCard(env, tgChatId, record);
      telegramMessageId = Number(sent?.message_id) || null;
      record.telegram_message_id = telegramMessageId;
    } catch (err) {
      logError("telegram send failed", {
        report_id: record.report_id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (githubInfo || telegramMessageId) {
    await updateReportLinks(env.DB, record.report_id, {
      ...(githubInfo
        ? { github_issue_number: githubInfo.number, github_issue_url: githubInfo.url }
        : {}),
      ...(telegramMessageId ? { telegram_message_id: telegramMessageId } : {}),
    });
  }

  logInfo("report ingested", {
    report_id: record.report_id,
    category: record.category,
    severity: record.severity,
    app_version: record.app_version,
    github_issue: githubInfo?.number || null,
    telegram_sent: Boolean(telegramMessageId),
  });

  const effectiveUsed = clientHash ? clientUsage.count + 1 : ipUsage.count + 1;
  return jsonResp(
    {
      ok: true,
      report_id: record.report_id,
      status: record.status,
      cooldown_sec: cooldownSec,
      daily_limit: clientDailyLimit,
      daily_remaining: Math.max(0, clientDailyLimit - effectiveUsed),
    },
    201
  );
}

/**
 * Kullanıcının yalnızca kendi gönderdiği raporların güncel durumunu şifreli takip anahtarıyla sorgular.
 */
async function handleReportStatusLookup(request, env, ctx) {
  const nowMs = Date.now();
  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const ipHash = (await sha256Hex(`crabdl-st:${clientIp}`)).slice(0, 24);

  const rl = await checkRateLimit(env.DB, `st:${ipHash}`, 30, 600, nowMs);
  if (!rl.allowed) {
    return jsonResp(
      { ok: false, error: "Çok fazla durum sorgusu yapıldı. Lütfen biraz bekleyin." },
      429,
      { "Retry-After": String(rl.retryAfterSec) }
    );
  }
  ctx.waitUntil(pruneExpiredRateLimits(env.DB, nowMs).catch(() => {}));

  const parsed = await readBoundedJson(request, 16_384);
  if (!parsed.ok) {
    return jsonResp({ ok: false, error: parsed.error }, parsed.status);
  }

  let body = parsed.data;
  const encPrivateKey = secret(env, "REPORT_ENC_PRIVATE_KEY");
  if (encPrivateKey) {
    if (!isEncryptedEnvelope(parsed.data)) {
      return jsonResp({ ok: false, error: "Geçersiz istek." }, 400);
    }
    try {
      body = await decryptReportEnvelope(parsed.data, encPrivateKey);
    } catch {
      return jsonResp({ ok: false, error: "Geçersiz istek." }, 400);
    }
  }

  const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 25) : [];
  const reports = [];
  for (const item of rawItems) {
    const reportId = typeof item?.report_id === "string" ? item.report_id.trim() : "";
    const token = sanitizeTrackingToken(item?.tracking_token);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{4,48}$/.test(reportId) || !token) continue;

    const row = await getReportById(env.DB, reportId);
    if (!row || !row.tracking_token_hash) continue;

    const expectedHash = await sha256Hex(`crabdl-track:${token}`);
    const match = await timingSafeEqualStr(expectedHash, String(row.tracking_token_hash));
    if (!match) continue;

    reports.push({
      report_id: row.report_id,
      status: row.status,
      resolution_note: row.resolution_note || "",
      updated_at: Number(row.updated_at || row.created_at || 0),
    });
  }

  return jsonResp({ ok: true, reports });
}

async function handleTelegramWebhook(request, env, ctx) {
  const tgToken = secret(env, "TELEGRAM_BOT_TOKEN");
  const ownerChatId = secret(env, "TELEGRAM_CHAT_ID");
  const webhookSecret = secret(env, "TELEGRAM_WEBHOOK_SECRET");
  if (!tgToken || !ownerChatId || !webhookSecret) {
    return jsonResp({ ok: false, error: "Telegram yapılandırılmamış." }, 503);
  }

  const providedSecret = (request.headers.get("x-telegram-bot-api-secret-token") || "").trim();
  const validSecret = await timingSafeEqualStr(providedSecret, webhookSecret);
  if (!validSecret) {
    return jsonResp({ ok: false, error: "Yetkisiz webhook isteği." }, 401);
  }

  const parsed = await readBoundedJson(request, MAX_BODY_BYTES);
  if (!parsed.ok) {
    return jsonResp({ ok: false, error: parsed.error }, parsed.status);
  }

  const update = parsed.data;

  // 1. Satır içi düğme tıklamaları (Callback Query)
  if (update?.callback_query) {
    const cq = update.callback_query;
    const chatId = String(cq.message?.chat?.id ?? "");
    if (chatId !== ownerChatId) {
      await answerCallback(env, cq.id, "Yetkisiz sohbet.");
      return jsonResp({ ok: true });
    }

    const action = parseCallbackData(cq.data);
    if (!action) {
      await answerCallback(env, cq.id, "Geçersiz işlem.");
      return jsonResp({ ok: true });
    }

    if (action.action === "json") {
      const rec = await getReportById(env.DB, action.reportId);
      if (!rec) {
        await answerCallback(env, cq.id, "Rapor bulunamadı.");
        return jsonResp({ ok: true });
      }
      await sendTelegramJsonDocument(env, chatId, rec);
      await answerCallback(env, cq.id, `${rec.report_id}.json gönderildi.`);
      return jsonResp({ ok: true });
    }

    if (action.action === "view") {
      const rec = await getReportById(env.DB, action.reportId);
      if (!rec) {
        await answerCallback(env, cq.id, "Rapor bulunamadı.");
        return jsonResp({ ok: true });
      }
      await sendTelegramReportCard(env, chatId, rec);
      await answerCallback(env, cq.id, "Rapor kartı açıldı.");
      return jsonResp({ ok: true });
    }

    if (action.action === "status") {
      const updated = await updateReportStatus(env.DB, action.reportId, action.status);
      if (!updated) {
        await answerCallback(env, cq.id, "Rapor bulunamadı.");
        return jsonResp({ ok: true });
      }

      if (cq.message?.message_id) {
        await editTelegramReportCard(env, chatId, cq.message.message_id, updated).catch(
          (err) =>
            logError("telegram edit failed", {
              error: err instanceof Error ? err.message : String(err),
            })
        );
      }

      ctx.waitUntil(
        syncGithubIssueStatus(env, updated).catch((err) =>
          logError("github sync failed", {
            report_id: updated.report_id,
            error: err instanceof Error ? err.message : String(err),
          })
        )
      );

      const st = STATUS_META[updated.status] || STATUS_META.new;
      await answerCallback(env, cq.id, `Durum güncellendi: ${st.label}`);
      return jsonResp({ ok: true });
    }

    if (action.action === "reply") {
      const rec = await getReportById(env.DB, action.reportId);
      if (!rec) {
        await answerCallback(env, cq.id, "Rapor bulunamadı.");
        return jsonResp({ ok: true });
      }
      const isResolve = action.mode === "resolve";
      const promptText = isResolve
        ? `💬 <b>Çözüm cevabını yazın</b> (<code>${escapeHtml(rec.report_id)}</code>)\n` +
          `Bu mesajı yanıtladığınızda rapor <b>Çözüldü</b> olarak kapatılır ve cevabınız kullanıcıya iletilir.`
        : `💬 <b>Rapor cevabını yazın</b> (<code>${escapeHtml(rec.report_id)}</code>)\n` +
          `Bu mesajı yanıtladığınızda cevabınız kaydedilir ve kullanıcıya gösterilir.`;

      await telegramCall(env, "sendMessage", {
        chat_id: chatId,
        text: promptText,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: {
          force_reply: true,
          selective: true,
          input_field_placeholder: isResolve
            ? "Kullanıcının göreceği çözüm cevabını yazın..."
            : "Kullanıcının göreceği cevabı yazın...",
        },
      });
      await answerCallback(env, cq.id, "Cevap kutusu açıldı.");
      return jsonResp({ ok: true });
    }

    if (action.action === "list") {
      const filter = action.filter;
      const page = action.page;
      const rows = await queryReports(env.DB, {
        status: filter === "all" ? undefined : filter,
        limit: PAGE_SIZE + 1,
        offset: page * PAGE_SIZE,
      });
      const hasMore = rows.length > PAGE_SIZE;
      const pageRows = rows.slice(0, PAGE_SIZE);
      const text = formatReportListHtml(pageRows, filter, page);
      const markup = buildListKeyboard(pageRows, filter, page, hasMore);
      if (cq.message?.message_id) {
        await telegramCall(env, "editMessageText", {
          chat_id: chatId,
          message_id: cq.message.message_id,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: markup,
        }).catch(() => {});
      }
      await answerCallback(env, cq.id, "Liste güncellendi.");
      return jsonResp({ ok: true });
    }

    return jsonResp({ ok: true });
  }

  // 2. Metin komutları (/stats, /open, /list, /report, /json, /search, /resolve, /reopen, /help)
  const msg = update?.message;
  if (!msg?.text) return jsonResp({ ok: true });

  const chatId = String(msg.chat?.id ?? "");
  if (chatId !== ownerChatId) {
    return jsonResp({ ok: true });
  }

  const rawText = msg.text.trim();

  // 2a. Rapor kartına veya ForceReply istemine doğrudan yanıtla (Reply) -> çözüm/durum cevabı kaydet
  if (!rawText.startsWith("/") && msg.reply_to_message) {
    const repliedText = String(msg.reply_to_message.text || msg.reply_to_message.caption || "");
    const idMatch = repliedText.match(/\b(CRABDL-[A-Za-z0-9_-]{4,48})\b/);
    let targetRec = idMatch ? await getReportById(env.DB, idMatch[1]) : null;
    if (!targetRec && msg.reply_to_message.message_id) {
      targetRec = await getReportByTelegramMessageId(
        env.DB,
        Number(msg.reply_to_message.message_id)
      );
    }

    if (targetRec) {
      const resolveMode = repliedText.includes("Çözüm cevabını yazın");
      const nextStatus = resolveMode ? "resolved" : targetRec.status || "new";
      const updated = await updateReportStatus(env.DB, targetRec.report_id, nextStatus, rawText);
      if (updated) {
        if (updated.telegram_message_id) {
          await editTelegramReportCard(env, chatId, updated.telegram_message_id, updated).catch(
            () => {}
          );
        }
        ctx.waitUntil(
          syncGithubIssueStatus(env, updated, updated.resolution_note).catch((err) =>
            logError("github sync failed", {
              report_id: updated.report_id,
              error: err instanceof Error ? err.message : String(err),
            })
          )
        );
        const st = STATUS_META[updated.status] || STATUS_META.new;
        await sendTelegramText(
          env,
          chatId,
          `✅ <b>Cevap kaydedildi</b> (<code>${escapeHtml(updated.report_id)}</code> · ${st.icon} ${st.label})\n\n` +
            `<i>${escapeHtml(clip(updated.resolution_note, 400))}</i>`
        );
      }
      return jsonResp({ ok: true });
    }
  }

  const [rawCmd, ...argParts] = rawText.split(/\s+/);
  const cmd = rawCmd.toLowerCase().replace(/@[a-z0-9_]+$/i, "");
  const argStr = argParts.join(" ").trim();

  if (cmd === "/start" || cmd === "/help") {
    await sendTelegramText(env, chatId, formatTelegramHelpHtml());
    return jsonResp({ ok: true });
  }

  if (cmd === "/stats") {
    const stats = await queryStats(env.DB);
    await sendTelegramText(env, chatId, formatStatsHtml(stats));
    return jsonResp({ ok: true });
  }

  if (cmd === "/open" || cmd === "/list") {
    const requested = cmd === "/open" ? "open" : argParts[0]?.toLowerCase() || "open";
    const allowedFilters = ["open", "all", ...VALID_STATUSES];
    const filter = allowedFilters.includes(requested) ? requested : "open";
    const rows = await queryReports(env.DB, {
      status: filter === "all" ? undefined : filter,
      limit: PAGE_SIZE + 1,
      offset: 0,
    });
    const hasMore = rows.length > PAGE_SIZE;
    const pageRows = rows.slice(0, PAGE_SIZE);
    await sendTelegramText(
      env,
      chatId,
      formatReportListHtml(pageRows, filter, 0),
      buildListKeyboard(pageRows, filter, 0, hasMore)
    );
    return jsonResp({ ok: true });
  }

  if (cmd === "/report") {
    const id = argParts[0]?.trim();
    if (!id) {
      await sendTelegramText(env, chatId, "Kullanım: <code>/report CRABDL-...</code>");
      return jsonResp({ ok: true });
    }
    const rec = await getReportById(env.DB, id);
    if (!rec) {
      await sendTelegramText(env, chatId, `Rapor bulunamadı: <code>${escapeHtml(id)}</code>`);
      return jsonResp({ ok: true });
    }
    await sendTelegramReportCard(env, chatId, rec);
    return jsonResp({ ok: true });
  }

  if (cmd === "/json") {
    const id = argParts[0]?.trim();
    if (!id) {
      await sendTelegramText(env, chatId, "Kullanım: <code>/json CRABDL-...</code>");
      return jsonResp({ ok: true });
    }
    const rec = await getReportById(env.DB, id);
    if (!rec) {
      await sendTelegramText(env, chatId, `Rapor bulunamadı: <code>${escapeHtml(id)}</code>`);
      return jsonResp({ ok: true });
    }
    await sendTelegramJsonDocument(env, chatId, rec);
    return jsonResp({ ok: true });
  }

  if (cmd === "/search") {
    if (argStr.length < 2) {
      await sendTelegramText(env, chatId, "Kullanım: <code>/search 4K</code> veya <code>/search spotify</code>");
      return jsonResp({ ok: true });
    }
    const rows = await queryReports(env.DB, { q: argStr, limit: PAGE_SIZE, offset: 0 });
    const header = `🔎 <b>Arama:</b> <code>${escapeHtml(argStr)}</code> (${rows.length} sonuç)`;
    if (!rows.length) {
      await sendTelegramText(env, chatId, `${header}\nEşleşen rapor bulunamadı.`);
      return jsonResp({ ok: true });
    }
    const lines = [header, ""];
    rows.forEach((r, idx) => {
      const st = STATUS_META[r.status] || STATUS_META.new;
      lines.push(
        `${idx + 1}. ${st.icon} <b>${escapeHtml(clip(r.title, 70))}</b>\n` +
          `   <code>${escapeHtml(r.report_id)}</code> · v${escapeHtml(r.app_version)}`
      );
    });
    await sendTelegramText(env, chatId, lines.join("\n"), buildListKeyboard(rows, "all", 0, false));
    return jsonResp({ ok: true });
  }

  if (
    cmd === "/resolve" ||
    cmd === "/reopen" ||
    cmd === "/triage" ||
    cmd === "/wontfix" ||
    cmd === "/note"
  ) {
    const id = argParts[0]?.trim();
    const note = argParts.slice(1).join(" ").trim();
    if (!id || (cmd === "/note" && !note)) {
      const usageMap = {
        "/resolve": "Kullanım: <code>/resolve CRABDL-... [isteğe bağlı not]</code>",
        "/reopen": "Kullanım: <code>/reopen CRABDL-...</code>",
        "/triage": "Kullanım: <code>/triage CRABDL-... [isteğe bağlı not]</code>",
        "/wontfix": "Kullanım: <code>/wontfix CRABDL-... [isteğe bağlı not]</code>",
        "/note": "Kullanım: <code>/note CRABDL-... İncelemeye alındı, yama hazırlanıyor</code>",
      };
      await sendTelegramText(env, chatId, usageMap[cmd]);
      return jsonResp({ ok: true });
    }

    const existingRec = await getReportById(env.DB, id);
    if (!existingRec) {
      await sendTelegramText(env, chatId, `Rapor bulunamadı: <code>${escapeHtml(id)}</code>`);
      return jsonResp({ ok: true });
    }

    const nextStatus =
      cmd === "/resolve"
        ? "resolved"
        : cmd === "/reopen"
          ? "new"
          : cmd === "/triage"
            ? "triaging"
            : cmd === "/wontfix"
              ? "wontfix"
              : existingRec.status || "triaging";

    const nextNote = cmd === "/reopen" ? "" : note ? note : null;
    const updated = await updateReportStatus(env.DB, id, nextStatus, nextNote);
    if (!updated) {
      await sendTelegramText(env, chatId, `Rapor bulunamadı: <code>${escapeHtml(id)}</code>`);
      return jsonResp({ ok: true });
    }
    ctx.waitUntil(
      syncGithubIssueStatus(env, updated, note).catch((err) =>
        logError("github sync failed", {
          report_id: updated.report_id,
          error: err instanceof Error ? err.message : String(err),
        })
      )
    );
    await sendTelegramReportCard(env, chatId, updated);
    return jsonResp({ ok: true });
  }

  await sendTelegramText(env, chatId, formatTelegramHelpHtml());
  return jsonResp({ ok: true });
}

// ========================
// Yönetici REST API (/v1/admin/*)
// ========================

async function authorizeAdmin(request, env) {
  const adminToken = secret(env, "ADMIN_TOKEN");
  if (!adminToken) return false;
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  return timingSafeEqualStr(auth.slice(7).trim(), adminToken);
}

async function handleAdminRoutes(request, url, env, ctx) {
  if (!(await authorizeAdmin(request, env))) {
    return jsonResp({ ok: false, error: "Yetkisiz istek." }, 401);
  }

  const path = url.pathname;

  if (request.method === "GET" && path === "/v1/admin/stats") {
    const stats = await queryStats(env.DB);
    return jsonResp({
      ok: true,
      stats,
      integrations: {
        d1: Boolean(env.DB),
        github: Boolean(secret(env, "GITHUB_TOKEN") && secret(env, "GITHUB_REPO")),
        telegram: Boolean(
          secret(env, "TELEGRAM_BOT_TOKEN") &&
            secret(env, "TELEGRAM_CHAT_ID") &&
            secret(env, "TELEGRAM_WEBHOOK_SECRET")
        ),
        encryption: Boolean(secret(env, "REPORT_ENC_PRIVATE_KEY")),
      },
    });
  }

  if (request.method === "GET" && path === "/v1/admin/reports") {
    const rows = await queryReports(env.DB, {
      status: url.searchParams.get("status") || undefined,
      category: url.searchParams.get("category") || undefined,
      severity: url.searchParams.get("severity") || undefined,
      version: url.searchParams.get("version") || undefined,
      q: url.searchParams.get("q") || undefined,
      limit: url.searchParams.get("limit") || 25,
      offset: url.searchParams.get("offset") || 0,
    });
    return jsonResp({ ok: true, count: rows.length, reports: rows });
  }

  if (request.method === "POST" && path === "/v1/admin/telegram/setup") {
    const tgToken = secret(env, "TELEGRAM_BOT_TOKEN");
    const webhookSecret = secret(env, "TELEGRAM_WEBHOOK_SECRET");
    if (!tgToken || !webhookSecret) {
      return jsonResp(
        { ok: false, error: "TELEGRAM_BOT_TOKEN ve TELEGRAM_WEBHOOK_SECRET tanımlı olmalıdır." },
        400
      );
    }
    const webhookUrl = `${url.origin}/telegram/webhook`;
    await telegramCall(env, "setWebhook", {
      url: webhookUrl,
      secret_token: webhookSecret,
      allowed_updates: ["message", "callback_query"],
    });
    await telegramCall(env, "setMyCommands", {
      commands: [
        { command: "stats", description: "Rapor istatistikleri ve sürüm özeti" },
        { command: "open", description: "Açık raporları listele" },
        { command: "list", description: "Duruma göre raporları listele" },
        { command: "report", description: "Rapor detay kartını aç" },
        { command: "json", description: "Raporun ham JSON dosyasını indir" },
        { command: "search", description: "Raporlarda arama yap" },
        { command: "triage", description: "Raporu incelemeye al ve not ekle" },
        { command: "note", description: "Kullanıcının göreceği durum notunu yaz" },
        { command: "resolve", description: "Raporu çözüldü olarak kapat" },
        { command: "wontfix", description: "Raporu reddet / kapat" },
        { command: "reopen", description: "Raporu yeniden aç" },
        { command: "help", description: "Komut listesini göster" },
      ],
    });
    return jsonResp({ ok: true, webhook_url: webhookUrl, commands_registered: 12 });
  }

  const jsonMatch = path.match(/^\/v1\/admin\/reports\/([A-Za-z0-9_-]+)\/json$/);
  if (request.method === "GET" && jsonMatch) {
    const rec = await getReportById(env.DB, jsonMatch[1]);
    if (!rec) return jsonResp({ ok: false, error: "Rapor bulunamadı." }, 404);
    return new Response(rec.payload_json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${rec.report_id}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const singleMatch = path.match(/^\/v1\/admin\/reports\/([A-Za-z0-9_-]+)$/);
  if (singleMatch) {
    const reportId = singleMatch[1];
    if (request.method === "GET") {
      const rec = await getReportById(env.DB, reportId);
      if (!rec) return jsonResp({ ok: false, error: "Rapor bulunamadı." }, 404);
      return jsonResp({ ok: true, report: rec });
    }
    if (request.method === "PATCH") {
      const parsed = await readBoundedJson(request, 8192);
      if (!parsed.ok) return jsonResp({ ok: false, error: parsed.error }, parsed.status);
      const nextStatus = parsed.data?.status;
      const note =
        typeof parsed.data?.resolution_note === "string"
          ? parsed.data.resolution_note
          : null;
      if (!VALID_STATUSES.includes(nextStatus)) {
        return jsonResp({ ok: false, error: "Geçersiz durum değeri." }, 400);
      }
      const updated = await updateReportStatus(env.DB, reportId, nextStatus, note);
      if (!updated) return jsonResp({ ok: false, error: "Rapor bulunamadı." }, 404);

      ctx.waitUntil(
        syncGithubIssueStatus(env, updated, note || "").catch((err) =>
          logError("github sync failed", {
            report_id: updated.report_id,
            error: err instanceof Error ? err.message : String(err),
          })
        )
      );
      const tgChatId = secret(env, "TELEGRAM_CHAT_ID");
      if (secret(env, "TELEGRAM_BOT_TOKEN") && tgChatId && updated.telegram_message_id) {
        ctx.waitUntil(
          editTelegramReportCard(
            env,
            tgChatId,
            updated.telegram_message_id,
            updated
          ).catch(() => {})
        );
      }
      return jsonResp({ ok: true, report: updated });
    }
  }

  return jsonResp({ ok: false, error: "Bulunamadı." }, 404);
}

// ========================
// Ana Worker Giriş Noktası
// ========================

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
        return jsonResp({ ok: true });
      }

      if (request.method === "POST" && url.pathname === "/v1/reports") {
        return await handleIngestReport(request, env, ctx);
      }

      if (request.method === "POST" && url.pathname === "/v1/reports/status") {
        return await handleReportStatusLookup(request, env, ctx);
      }

      if (request.method === "POST" && url.pathname === "/telegram/webhook") {
        return await handleTelegramWebhook(request, env, ctx);
      }

      if (url.pathname.startsWith("/v1/admin/")) {
        return await handleAdminRoutes(request, url, env, ctx);
      }

      return jsonResp({ ok: false, error: "Bulunamadı." }, 404);
    } catch (error) {
      logError("unhandled worker error", {
        path: url.pathname,
        method: request.method,
        error: error instanceof Error ? error.message : String(error),
      });
      return jsonResp({ ok: false, error: "Sunucu hatası." }, 500);
    }
  },
};
