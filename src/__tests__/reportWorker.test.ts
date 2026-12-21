import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error Pure JS ESM Cloudflare Worker core module
import * as core from "../../backend/report-worker/src/core.js";
// @ts-expect-error Pure JS ESM Cloudflare Worker entrypoint
import worker from "../../backend/report-worker/src/worker.js";

/** Hafif bellek içi D1 taklidi (reports + rate_limits sorgularını çalıştırır). */
function createMockD1() {
  const reports = new Map<string, Record<string, unknown>>();
  const rateLimits = new Map<string, { hits: number; expires_at: number }>();

  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind: (...args: unknown[]) => {
        params = args;
        return stmt;
      },
      run: async () => {
        if (sql.includes("INSERT INTO rate_limits")) {
          const [key, expiresAt] = params as [string, number];
          const cur = rateLimits.get(key);
          rateLimits.set(key, { hits: (cur?.hits ?? 0) + 1, expires_at: expiresAt });
          return { success: true };
        }
        if (sql.includes("DELETE FROM rate_limits")) {
          const [now] = params as [number];
          for (const [k, v] of rateLimits.entries()) {
            if (v.expires_at < now) rateLimits.delete(k);
          }
          return { success: true };
        }
        if (sql.includes("INSERT INTO reports")) {
          const cols = [
            "report_id",
            "status",
            "category",
            "severity",
            "title",
            "description",
            "steps_to_reproduce",
            "app_version",
            "os",
            "arch",
            "ytdlp_version",
            "ffmpeg_version",
            "recent_error_count",
            "payload_json",
            "markdown",
            "github_issue_number",
            "github_issue_url",
            "telegram_message_id",
            "resolution_note",
            "ip_hash",
            "client_hash",
            "content_hash",
            "tracking_token_hash",
            "created_at",
            "updated_at",
          ];
          const row: Record<string, unknown> = {};
          cols.forEach((c, idx) => {
            row[c] = params[idx];
          });
          reports.set(String(row.report_id), row);
          return { success: true };
        }
        if (sql.includes("UPDATE reports SET status = ?1, resolution_note = ?2")) {
          const [status, note, updatedAt, id] = params as [string, string, number, string];
          const row = reports.get(id);
          if (row) {
            row.status = status;
            row.resolution_note = note;
            row.updated_at = updatedAt;
          }
          return { success: true };
        }
        if (sql.includes("UPDATE reports SET status = ?1, updated_at = ?2")) {
          const [status, updatedAt, id] = params as [string, number, string];
          const row = reports.get(id);
          if (row) {
            row.status = status;
            row.updated_at = updatedAt;
          }
          return { success: true };
        }
        if (sql.startsWith("UPDATE reports SET ")) {
          const id = String(params[params.length - 1]);
          const row = reports.get(id);
          if (row) {
            const setPart = sql.slice("UPDATE reports SET ".length, sql.indexOf(" WHERE "));
            setPart.split(",").forEach((assign, i) => {
              const col = assign.trim().split("=")[0].trim();
              row[col] = params[i];
            });
          }
          return { success: true };
        }
        return { success: true };
      },
      first: async () => {
        if (sql.includes("SELECT hits FROM rate_limits")) {
          const rec = rateLimits.get(String(params[0]));
          return rec ? { hits: rec.hits } : null;
        }
        if (sql.includes("SELECT * FROM reports WHERE report_id = ?1")) {
          const rec = reports.get(String(params[0]));
          return rec ? { ...rec } : null;
        }
        if (sql.includes("SELECT * FROM reports WHERE telegram_message_id = ?1")) {
          const msgId = Number(params[0]);
          const found = Array.from(reports.values()).find(
            (r) => Number(r.telegram_message_id) === msgId
          );
          return found ? { ...found } : null;
        }
        if (sql.includes("WHERE content_hash = ?1 AND created_at >= ?2")) {
          const [contentHash, sinceMs, p3, p4] = params as [string, number, string, string?];
          const matches = Array.from(reports.values())
            .filter((r) => {
              if (r.content_hash !== contentHash || Number(r.created_at) < sinceMs) return false;
              if (sql.includes("client_hash = ?3 OR ip_hash = ?4")) {
                return r.client_hash === p3 || r.ip_hash === p4;
              }
              return r.ip_hash === p3;
            })
            .sort((a, b) => Number(b.created_at) - Number(a.created_at));
          return matches[0] ? { ...matches[0] } : null;
        }
        if (sql.includes("SELECT MAX(created_at) AS last_at FROM reports")) {
          const [p1, p2] = params as [string, string?];
          const matches = Array.from(reports.values()).filter((r) =>
            sql.includes("client_hash = ?1 OR ip_hash = ?2")
              ? r.client_hash === p1 || r.ip_hash === p2
              : r.ip_hash === p1
          );
          const lastAt = matches.reduce((max, r) => Math.max(max, Number(r.created_at || 0)), 0);
          return { last_at: lastAt || null };
        }
        if (sql.includes("SELECT COUNT(*) AS count, MIN(created_at) AS oldest FROM reports")) {
          const [hashVal, sinceMs] = params as [string, number];
          const col = sql.includes("WHERE client_hash = ?1") ? "client_hash" : "ip_hash";
          const matches = Array.from(reports.values()).filter(
            (r) => r[col] === hashVal && Number(r.created_at) >= sinceMs
          );
          const oldest = matches.reduce(
            (min, r) => Math.min(min, Number(r.created_at || Number.MAX_SAFE_INTEGER)),
            Number.MAX_SAFE_INTEGER
          );
          return {
            count: matches.length,
            oldest: matches.length ? oldest : null,
          };
        }
        if (sql.includes("SELECT COUNT(*) AS total FROM reports")) {
          return { total: reports.size };
        }
        return null;
      },
      all: async () => {
        const list = Array.from(reports.values());
        if (sql.includes("GROUP BY status")) {
          const m = new Map<string, number>();
          list.forEach((r) => m.set(String(r.status), (m.get(String(r.status)) || 0) + 1));
          return { results: Array.from(m, ([status, count]) => ({ status, count })) };
        }
        if (sql.includes("GROUP BY category")) {
          const m = new Map<string, number>();
          list.forEach((r) => m.set(String(r.category), (m.get(String(r.category)) || 0) + 1));
          return { results: Array.from(m, ([category, count]) => ({ category, count })) };
        }
        if (sql.includes("GROUP BY severity")) {
          const m = new Map<string, number>();
          list.forEach((r) => m.set(String(r.severity), (m.get(String(r.severity)) || 0) + 1));
          return { results: Array.from(m, ([severity, count]) => ({ severity, count })) };
        }
        if (sql.includes("GROUP BY app_version")) {
          const m = new Map<string, number>();
          list.forEach((r) =>
            m.set(String(r.app_version), (m.get(String(r.app_version)) || 0) + 1)
          );
          return {
            results: Array.from(m, ([app_version, count]) => ({ app_version, count })),
          };
        }
        // Filtered report list
        let out = [...list].sort((a, b) => Number(b.created_at) - Number(a.created_at));
        if (sql.includes("status IN ('new', 'triaging')")) {
          out = out.filter((r) => r.status === "new" || r.status === "triaging");
        }
        const likeParam = params.find((p) => typeof p === "string" && p.startsWith("%"));
        if (typeof likeParam === "string") {
          const q = likeParam.slice(1, -1).toLowerCase();
          out = out.filter(
            (r) =>
              String(r.report_id).toLowerCase().includes(q) ||
              String(r.title).toLowerCase().includes(q) ||
              String(r.description).toLowerCase().includes(q) ||
              String(r.payload_json).toLowerCase().includes(q)
          );
        }
        const limit = Number(params[params.length - 2]) || 20;
        const offset = Number(params[params.length - 1]) || 0;
        return { results: out.slice(offset, offset + limit).map((r) => ({ ...r })) };
      },
    };
    return stmt;
  };

  return { prepare, _reports: reports, _rateLimits: rateLimits };
}

function createCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
    async flush() {
      await Promise.allSettled(pending);
    },
  };
}

const sampleSubmission = {
  report_id: "CRABDL-1797800001000",
  category: "download",
  severity: "high",
  title: "4K video indirirken hata oluşuyor",
  description:
    "C:\\Users\\Mehmet\\Downloads\\video.mp4 kaydı sırasında http://ali:sifre123@proxy.local:8080 üzerinden kesildi.",
  steps_to_reproduce: "1. Linki yapıştır\n2. 4K seç\n3. İndir",
  diagnostics: {
    app_version: "0.3.1",
    os: "windows",
    arch: "x86_64",
    cpu_cores: 8,
    ytdlp_version: "2026.03.13",
    ffmpeg_version: "ffmpeg version 8.1",
    recent_logs: [
      {
        level: "error",
        module: "download",
        message: "Token a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 geçersiz",
      },
    ],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("backend/report-worker: PII temizliği, D1, GitHub ve Telegram Bot", () => {
  it("kişisel verileri ikinci katmanda temizler ve Türkçe metinlerde uzun tire içermez", () => {
    const scrubbed = core.scrubPii(
      "C:\\Users\\Ayse\\Desktop test /home/veli/a user@example.com http://u:p@host:8080 0123456789abcdef0123456789abcdef"
    );
    expect(scrubbed).not.toContain("Ayse");
    expect(scrubbed).not.toContain("veli");
    expect(scrubbed).not.toContain("user@example.com");
    expect(scrubbed).not.toContain("u:p@");
    expect(scrubbed).not.toContain("0123456789abcdef0123456789abcdef");
    expect(scrubbed).toContain("<USER>");
    expect(scrubbed).toContain("<EMAIL>");
    expect(scrubbed).toContain("<REDACTED>");
    expect(scrubbed).toContain("<TOKEN>");

    const help = core.formatTelegramHelpHtml();
    expect(help).not.toMatch(/[\u2014\u2013]/);
  });

  it("POST /v1/reports raporu D1, GitHub Issue ve Telegram kartına iletir, hız sınırını ve boyut sınırını korur", async () => {
    const db = createMockD1();
    const ctx = createCtx();
    const calls: { url: string; method: string; body: unknown }[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || "GET";
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
        calls.push({ url, method, body });

        if (url.includes("api.github.com") && method === "POST") {
          return new Response(
            JSON.stringify({ number: 42, html_url: "https://github.com/taskhostw/CrabDL/issues/42" }),
            { status: 201 }
          );
        }
        if (url.includes("api.telegram.org") && url.endsWith("/sendMessage")) {
          return new Response(JSON.stringify({ ok: true, result: { message_id: 901 } }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      })
    );

    const env = {
      DB: db,
      GITHUB_REPO: "taskhostw/CrabDL",
      GITHUB_TOKEN: "ghp_test_secret",
      TELEGRAM_BOT_TOKEN: "123456:TEST",
      TELEGRAM_CHAT_ID: "998877",
      TELEGRAM_WEBHOOK_SECRET: "whsec_test_1234567890",
      ADMIN_TOKEN: "admin_secret_1234567890",
      RATE_LIMIT_MAX_HITS: "2",
      RATE_LIMIT_WINDOW_SEC: "600",
    };

    // 1. Genel /health yalnızca minimal ok döner (iç entegrasyonları ifşa etmez)
    const healthRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/health"),
      env,
      ctx
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });

    // 2. Geçerli rapor gönderimi (şifreleme anahtarı yoksa düz JSON)
    const res = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "1.2.3.4" },
        body: JSON.stringify(sampleSubmission),
      }),
      env,
      ctx
    );
    await ctx.flush();

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      report_id: "CRABDL-1797800001000",
      status: "new",
    });

    // D1 kaydı PII'siz ve GitHub/Telegram bağlantılı olmalı
    const stored = db._reports.get("CRABDL-1797800001000");
    expect(stored).toBeDefined();
    expect(String(stored?.description)).not.toContain("Mehmet");
    expect(String(stored?.description)).not.toContain("sifre123");
    expect(String(stored?.payload_json)).not.toContain("a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4");
    expect(stored?.github_issue_number).toBe(42);
    expect(stored?.telegram_message_id).toBe(901);

    // GitHub ve Telegram çağrıları yapılmış olmalı
    const ghCall = calls.find((c) => c.url.includes("api.github.com/repos/taskhostw/CrabDL/issues"));
    expect(ghCall).toBeDefined();
    const tgCall = calls.find((c) => c.url.endsWith("/sendMessage"));
    expect(tgCall).toBeDefined();
    expect(JSON.stringify(tgCall?.body)).toContain("JSON İndir");
    expect(JSON.stringify(tgCall?.body)).toContain("Issue #42");

    // 3. Boyut sınırı (96 KB üstü) 413 dönmeli
    const hugeRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "9.9.9.9" },
        body: JSON.stringify({ title: "test", description: "x".repeat(100_000) }),
      }),
      env,
      ctx
    );
    expect(hugeRes.status).toBe(413);

    // 4. Farklı içerik ama cooldown süresi dolmadığı için 429 cooldown dönmeli
    const cooldownRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "1.2.3.4" },
        body: JSON.stringify({
          ...sampleSubmission,
          report_id: "CRABDL-1797800002000",
          title: "Farklı bir sorun başlığı",
          description: "Bu tamamen farklı bir test açıklamasıdır.",
        }),
      }),
      env,
      ctx
    );
    expect(cooldownRes.status).toBe(429);
    const cooldownJson = await cooldownRes.json();
    expect(cooldownJson.code).toBe("cooldown");
    expect(cooldownJson.retry_after_sec).toBeGreaterThan(0);

    // 5. Hız sınırı (max 2) aşıldığında 429 dönmeli
    const rlRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "1.2.3.4" },
        body: JSON.stringify({
          ...sampleSubmission,
          report_id: "CRABDL-1797800003000",
          title: "Üçüncü deneme başlığı",
          description: "Üçüncü deneme açıklaması uzun metin.",
        }),
      }),
      env,
      ctx
    );
    expect(rlRes.status).toBe(429);
  });

  it("aynı rapor tekrarını (409), kullanıcı ID günlük kotasını (429) ve şifreli durum takibini (/v1/reports/status) doğrular", async () => {
    const db = createMockD1();
    const ctx = createCtx();
    const kp = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"]
    );
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
    const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    const toB64 = (u: Uint8Array) => {
      let bin = "";
      for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
      return btoa(bin);
    };
    const privB64 = toB64(pkcs8);
    const pubB64 = toB64(rawPub);

    const env = {
      DB: db,
      REPORT_ENC_PRIVATE_KEY: `${privB64}\r\n`,
      RATE_LIMIT_MAX_HITS: "20",
      RATE_LIMIT_WINDOW_SEC: "600",
      CLIENT_COOLDOWN_SEC: "60",
      CLIENT_DAILY_LIMIT: "2",
      IP_DAILY_LIMIT: "10",
    };

    const clientId = "client_user_alpha_1234567890";
    const trackingToken = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

    // 1. İlk şifreli rapor başarılı
    const env1 = await core.encryptReportEnvelope(
      {
        ...sampleSubmission,
        report_id: "CRABDL-TRK-0001",
        client_id: clientId,
        tracking_token: trackingToken,
      },
      pubB64
    );
    const r1 = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "10.0.0.1" },
        body: JSON.stringify(env1),
      }),
      env,
      ctx
    );
    expect(r1.status).toBe(201);
    const r1Json = await r1.json();
    expect(r1Json).toMatchObject({
      ok: true,
      report_id: "CRABDL-TRK-0001",
      status: "new",
      daily_limit: 2,
      daily_remaining: 1,
    });
    // Ham payload_json içinde client_id veya tracking_token bulunmamalı
    const stored1 = db._reports.get("CRABDL-TRK-0001");
    expect(String(stored1?.payload_json)).not.toContain(clientId);
    expect(String(stored1?.payload_json)).not.toContain(trackingToken);

    // 2. Aynı içerik farklı report_id ve farklı IP'den bile gelse client_id eşleşmesiyle 409 duplicate_report dönmeli
    const dupEnv = await core.encryptReportEnvelope(
      {
        ...sampleSubmission,
        report_id: "CRABDL-TRK-0002",
        title: "  4K VIDEO   İNDİRİRKEN HATA OLUŞUYOR  ",
        client_id: clientId,
        tracking_token: "1111222233334444555566667777888811112222333344445555666677778888",
      },
      pubB64
    );
    const rDup = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "10.0.0.2" },
        body: JSON.stringify(dupEnv),
      }),
      env,
      ctx
    );
    expect(rDup.status).toBe(409);
    const rDupJson = await rDup.json();
    expect(rDupJson.code).toBe("duplicate_report");
    expect(rDupJson.existing_report_id).toBe("CRABDL-TRK-0001");

    // 3. İlk raporun zamanını 2 dakika geriye çek -> 2. farklı rapor kabul edilmeli (limit 2/2)
    stored1!.created_at = Date.now() - 120_000;
    const env2 = await core.encryptReportEnvelope(
      {
        ...sampleSubmission,
        report_id: "CRABDL-TRK-0003",
        title: "İkinci farklı sorun",
        description: "Spotify playlist çözümlemede kapak resmi gecikiyor.",
        client_id: clientId,
        tracking_token: "9999888877776666555544443333222299998888777766665555444433332222",
      },
      pubB64
    );
    const r2 = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "10.0.0.3" },
        body: JSON.stringify(env2),
      }),
      env,
      ctx
    );
    expect(r2.status).toBe(201);
    expect((await r2.json()).daily_remaining).toBe(0);

    // 4. Cooldown geçse bile aynı client_id için 3. rapor günlük limitten (2) 429 daily_limit dönmeli
    const stored2 = db._reports.get("CRABDL-TRK-0003");
    stored2!.created_at = Date.now() - 120_000;
    const env3 = await core.encryptReportEnvelope(
      {
        ...sampleSubmission,
        report_id: "CRABDL-TRK-0004",
        title: "Üçüncü farklı sorun",
        description: "Kırpıcı ekranında GIF dışa aktarımı yavaş.",
        client_id: clientId,
        tracking_token: "aaaa1111bbbb2222cccc3333dddd4444aaaa1111bbbb2222cccc3333dddd4444",
      },
      pubB64
    );
    const r3 = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "10.0.0.4" },
        body: JSON.stringify(env3),
      }),
      env,
      ctx
    );
    expect(r3.status).toBe(429);
    expect((await r3.json()).code).toBe("daily_limit");

    // 5. Durum güncellendikten sonra /v1/reports/status yalnızca doğru tracking_token ile durumu dönmeli
    stored1!.status = "triaging";
    stored1!.resolution_note = "İncelemeye alındı, yama hazırlanıyor.";
    stored1!.updated_at = Date.now();

    const statusPayload = await core.encryptReportEnvelope(
      {
        items: [
          { report_id: "CRABDL-TRK-0001", tracking_token: trackingToken },
          {
            report_id: "CRABDL-TRK-0003",
            tracking_token: "0000000000000000000000000000000000000000000000000000000000000000",
          },
        ],
      },
      pubB64
    );
    const stRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "10.0.0.1" },
        body: JSON.stringify(statusPayload),
      }),
      env,
      ctx
    );
    expect(stRes.status).toBe(200);
    const stJson = await stRes.json();
    expect(stJson.ok).toBe(true);
    expect(stJson.reports).toHaveLength(1);
    expect(stJson.reports[0]).toMatchObject({
      report_id: "CRABDL-TRK-0001",
      status: "triaging",
      resolution_note: "İncelemeye alındı, yama hazırlanıyor.",
    });
  });

  it("REPORT_ENC_PRIVATE_KEY tanımlıyken yalnızca ECDH+AES-256-GCM şifreli zarfları kabul eder", async () => {
    const db = createMockD1();
    const ctx = createCtx();
    const kp = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"]
    );
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
    const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    const toB64 = (u: Uint8Array) => {
      let bin = "";
      for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
      return btoa(bin);
    };
    const privB64 = toB64(pkcs8);
    const pubB64 = toB64(rawPub);

    const env = {
      DB: db,
      REPORT_ENC_PRIVATE_KEY: `${privB64}\r\n`,
      RATE_LIMIT_MAX_HITS: "10",
      RATE_LIMIT_WINDOW_SEC: "600",
    };

    // Düz JSON reddedilmeli
    const plainRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "5.5.5.1" },
        body: JSON.stringify(sampleSubmission),
      }),
      env,
      ctx
    );
    expect(plainRes.status).toBe(400);

    // Geçerli şifreli zarf çözülmeli ve kaydedilmeli
    const encrypted = await core.encryptReportEnvelope(
      { ...sampleSubmission, report_id: "CRABDL-ENC-1001" },
      pubB64
    );
    const encRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "5.5.5.2" },
        body: JSON.stringify(encrypted),
      }),
      env,
      ctx
    );
    await ctx.flush();
    expect(encRes.status).toBe(201);
    expect(await encRes.json()).toMatchObject({ ok: true, report_id: "CRABDL-ENC-1001" });
    expect(db._reports.get("CRABDL-ENC-1001")).toBeDefined();

    // Bozulmuş şifreli zarf reddedilmeli
    const tampered = { ...encrypted, c: `${encrypted.c.slice(0, -4)}AAAA` };
    const badRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "5.5.5.3" },
        body: JSON.stringify(tampered),
      }),
      env,
      ctx
    );
    expect(badRes.status).toBe(400);
  });

  it("Telegram webhook doğrulamasını, JSON dosya indirmeyi, durum butonlarını ve GitHub kapatmayı yönetir", async () => {
    const db = createMockD1();
    const ctx = createCtx();
    const normalized = core.validateAndNormalizeReport(sampleSubmission, 1797800001000).record;
    normalized.github_issue_number = 42;
    normalized.github_issue_url = "https://github.com/taskhostw/CrabDL/issues/42";
    db._reports.set(normalized.report_id, { ...normalized });

    const tgMethods: string[] = [];
    const ghPatches: { url: string; method: string; body: unknown }[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (url.includes("api.telegram.org")) {
          const m = url.split("/").pop() || "";
          tgMethods.push(m);
          if (m === "sendDocument") {
            expect(init?.body).toBeInstanceOf(FormData);
          }
          return new Response(JSON.stringify({ ok: true, result: { message_id: 902 } }), {
            status: 200,
          });
        }
        if (url.includes("api.github.com")) {
          ghPatches.push({
            url,
            method,
            body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
          });
          return new Response(JSON.stringify({ number: 42 }), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      })
    );

    const env = {
      DB: db,
      GITHUB_REPO: "taskhostw/CrabDL",
      GITHUB_TOKEN: "ghp_test_secret\r\n",
      TELEGRAM_BOT_TOKEN: "123456:TEST\r\n",
      TELEGRAM_CHAT_ID: "998877\r\n",
      TELEGRAM_WEBHOOK_SECRET: "whsec_test_1234567890\r\n",
      ADMIN_TOKEN: "admin_secret_1234567890\r\n",
    };

    // Yanlış secret -> 401
    const unauth = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "wrong",
        },
        body: JSON.stringify({ message: { chat: { id: 998877 }, text: "/stats" } }),
      }),
      env,
      ctx
    );
    expect(unauth.status).toBe(401);

    // JSON İndir satır içi düğmesi -> sendDocument çağırır
    const jsonCb = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "whsec_test_1234567890",
        },
        body: JSON.stringify({
          callback_query: {
            id: "cq1",
            data: `cb:json:${normalized.report_id}`,
            message: { message_id: 901, chat: { id: 998877 } },
          },
        }),
      }),
      env,
      ctx
    );
    expect(jsonCb.status).toBe(200);
    expect(tgMethods).toContain("sendDocument");

    // /triage komutu durumu triaging yapar ve geliştirici notunu kaydeder
    const triageCmd = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "whsec_test_1234567890",
        },
        body: JSON.stringify({
          message: {
            chat: { id: 998877 },
            text: `/triage ${normalized.report_id} İncelemeye alındı, yama yolda`,
          },
        }),
      }),
      env,
      ctx
    );
    await ctx.flush();
    expect(triageCmd.status).toBe(200);
    expect(db._reports.get(normalized.report_id)?.status).toBe("triaging");
    expect(db._reports.get(normalized.report_id)?.resolution_note).toBe(
      "İncelemeye alındı, yama yolda"
    );

    // Cevapla & Çöz butonu ForceReply istemi gönderir, yanıtlanınca raporu çözer ve cevabı kaydeder
    const replyBtn = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "whsec_test_1234567890",
        },
        body: JSON.stringify({
          callback_query: {
            id: "cq_reply",
            data: `cb:reply:resolve:${normalized.report_id}`,
            message: { message_id: 901, chat: { id: 998877 } },
          },
        }),
      }),
      env,
      ctx
    );
    expect(replyBtn.status).toBe(200);
    expect(tgMethods).toContain("sendMessage");

    const replyMsg = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "whsec_test_1234567890",
        },
        body: JSON.stringify({
          message: {
            message_id: 950,
            chat: { id: 998877 },
            text: "v0.3.3 yamasında düzeltildi, güncelleyip tekrar deneyebilirsiniz.",
            reply_to_message: {
              message_id: 949,
              text: `💬 Çözüm cevabını yazın (${normalized.report_id})\nBu mesajı yanıtladığınızda rapor Çözüldü olarak kapatılır.`,
            },
          },
        }),
      }),
      env,
      ctx
    );
    await ctx.flush();
    expect(replyMsg.status).toBe(200);
    expect(db._reports.get(normalized.report_id)?.status).toBe("resolved");
    expect(db._reports.get(normalized.report_id)?.resolution_note).toBe(
      "v0.3.3 yamasında düzeltildi, güncelleyip tekrar deneyebilirsiniz."
    );

    // Doğrudan orijinal rapor kartına Telegram'da yanıt verilince cevabı günceller
    db._reports.get(normalized.report_id)!.telegram_message_id = 901;
    const directReply = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "whsec_test_1234567890",
        },
        body: JSON.stringify({
          message: {
            message_id: 951,
            chat: { id: 998877 },
            text: "Ek not: FFmpeg 8.1 ile de doğrulandı.",
            reply_to_message: {
              message_id: 901,
              text: "Rapor kartı metni",
            },
          },
        }),
      }),
      env,
      ctx
    );
    await ctx.flush();
    expect(directReply.status).toBe(200);
    expect(db._reports.get(normalized.report_id)?.resolution_note).toBe(
      "Ek not: FFmpeg 8.1 ile de doğrulandı."
    );

    // Çözüldü satır içi düğmesi -> D1 günceller, kartı düzenler ve GitHub Issue #42'yi kapatır
    const resolveCb = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "whsec_test_1234567890",
        },
        body: JSON.stringify({
          callback_query: {
            id: "cq2",
            data: `cb:st:resolved:${normalized.report_id}`,
            message: { message_id: 901, chat: { id: 998877 } },
          },
        }),
      }),
      env,
      ctx
    );
    await ctx.flush();
    expect(resolveCb.status).toBe(200);
    expect(db._reports.get(normalized.report_id)?.status).toBe("resolved");
    expect(tgMethods).toContain("editMessageText");
    expect(
      ghPatches.some(
        (p) =>
          p.method === "PATCH" &&
          p.url.endsWith("/issues/42") &&
          (p.body as { state?: string })?.state === "closed"
      )
    ).toBe(true);

    // Admin API Bearer doğrulaması ve ham JSON indirme
    const adminDenied = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/admin/stats"),
      env,
      ctx
    );
    expect(adminDenied.status).toBe(401);

    const adminStats = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/admin/stats", {
        headers: { Authorization: "Bearer admin_secret_1234567890" },
      }),
      env,
      ctx
    );
    expect(adminStats.status).toBe(200);
    const statsJson = await adminStats.json();
    expect(statsJson.integrations).toMatchObject({ d1: true, github: true, telegram: true });

    const adminJson = await worker.fetch(
      new Request(
        `https://crabdl-reports.crabdl-edge.workers.dev/v1/admin/reports/${normalized.report_id}/json`,
        { headers: { Authorization: "Bearer admin_secret_1234567890" } }
      ),
      env,
      ctx
    );
    expect(adminJson.status).toBe(200);
    expect(adminJson.headers.get("content-disposition")).toContain(`${normalized.report_id}.json`);
  });
});
