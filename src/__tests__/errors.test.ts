import { describe, expect, it } from "vitest";
import {
  AppError,
  describeError,
  formatError,
  inferCodeFromText,
  normalizeError,
  toAppError,
} from "@/lib/errors";

describe("normalizeError", () => {
  it("Rust ApiError nesnesini kod ve ayrıntıya çevirir", () => {
    const n = normalizeError({ code: "private", message: "Private video", needs_cookies: true });
    expect(n).toEqual({ code: "private", detail: "Private video", needsCookies: true });
  });

  it("düz metin hatalarında kodu metinden çıkarır", () => {
    expect(normalizeError("Access is denied. (os error 5)").code).toBe("permission");
    expect(normalizeError("No space left on device").code).toBe("disk_full");
    expect(normalizeError("The process cannot access the file because it is being used by another process. (os error 32)").code).toBe("file_in_use");
    expect(normalizeError("connection reset by peer").code).toBe("network");
    expect(normalizeError("yt-dlp çalıştırılamadı: dosya yok").code).toBe("engine_missing");
    expect(normalizeError("tamamen bilinmeyen bir şey").code).toBe("unknown");
  });

  it("Error, AppError ve garip değerleri çökmeden işler", () => {
    expect(normalizeError(new Error("timed out")).code).toBe("network");
    expect(normalizeError(new AppError("parse", "x", false)).code).toBe("parse");
    expect(normalizeError(null).detail).toBe("null");
    expect(normalizeError(undefined).code).toBe("unknown");
    expect(normalizeError({ foo: 1 }).detail).toContain("foo");
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => normalizeError(circular)).not.toThrow();
  });

  it("toAppError yeniden sarmalamaz", () => {
    const e = new AppError("empty", "x");
    expect(toAppError(e)).toBe(e);
    expect(toAppError("Access is denied").code).toBe("permission");
  });
});

describe("describeError / formatError", () => {
  it("yt-dlp kodlarını queue.err, uygulama kodlarını err anahtarlarıyla çözer", () => {
    expect(describeError({ code: "private", message: "m" }, "tr").title).toBe("Gizli video");
    const app = describeError({ code: "permission", message: "m" }, "tr");
    expect(app.title).not.toMatch(/^err\./);
    expect(app.hint).not.toMatch(/^err\./);
  });

  it("bilinmeyen kodda genel mesaja düşer ve anahtar sızdırmaz", () => {
    const d = describeError({ code: "yok_boyle_kod", message: "m" }, "en");
    expect(d.title).not.toContain("err.");
    expect(formatError("garip", "tr")).not.toContain("err.");
  });

  it("tr ve en için dolu başlık üretir", () => {
    for (const code of ["invalid_url", "engine_missing", "file_missing", "internal", "unknown", "network"]) {
      for (const lang of ["tr", "en"] as const) {
        const d = describeError({ code, message: "m" }, lang);
        expect(d.title.length).toBeGreaterThan(3);
        expect(d.title).not.toMatch(/^(queue\.)?err\./);
      }
    }
  });
});

describe("inferCodeFromText", () => {
  it("boş metinde unknown döner", () => {
    expect(inferCodeFromText("")).toBe("unknown");
  });
});
