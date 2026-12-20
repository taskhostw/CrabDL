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
    expect(body).toEqual({
      ok: true,
      report_id: "CRABDL-1797800001000",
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

    // 4. Hız sınırı (max 2) aşıldığında 429 dönmeli
    await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "1.2.3.4" },
        body: JSON.stringify({ ...sampleSubmission, report_id: "CRABDL-1797800002000" }),
      }),
      env,
      ctx
    );
    const rlRes = await worker.fetch(
      new Request("https://crabdl-reports.crabdl-edge.workers.dev/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "1.2.3.4" },
        body: JSON.stringify({ ...sampleSubmission, report_id: "CRABDL-1797800003000" }),
      }),
      env,
      ctx
    );
    expect(rlRes.status).toBe(429);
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
    expect(await encRes.json()).toEqual({ ok: true, report_id: "CRABDL-ENC-1001" });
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
