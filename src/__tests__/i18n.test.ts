import { describe, expect, it } from "vitest";
import { i18n, translate } from "@/lib/i18n";

describe("i18n: Dil Bütünlüğü, Duru Türkçe ve Çeviri Testleri", () => {
  it("en ve tr sözlükleri birebir aynı anahtarlara sahiptir", () => {
    const enKeys = Object.keys(i18n.en).sort();
    const trKeys = Object.keys(i18n.tr).sort();
    expect(trKeys).toEqual(enKeys);
  });

  it("hiçbir çeviri değeri boş değildir ve şablon değişkenleri ({n} vb.) eşleşir", () => {
    const placeholderRegex = /\{[a-zA-Z0-9_]+\}/g;

    for (const key of Object.keys(i18n.en)) {
      const enVal = i18n.en[key];
      const trVal = i18n.tr[key];
      expect(enVal.trim().length, `en:${key}`).toBeGreaterThan(0);
      expect(trVal.trim().length, `tr:${key}`).toBeGreaterThan(0);

      const enVars = (enVal.match(placeholderRegex) ?? []).sort();
      const trVars = (trVal.match(placeholderRegex) ?? []).sort();
      expect(trVars, `placeholder mismatch on ${key}`).toEqual(enVars);
    }
  });

  it("Türkçe sözlükte uzun tire (em-dash / en-dash) bulunmaz", () => {
    for (const [key, value] of Object.entries(i18n.tr)) {
      expect(value, `em-dash found in tr:${key}`).not.toContain("\u2014");
      expect(value, `en-dash found in tr:${key}`).not.toContain("\u2013");
    }
  });

  it("değişken yerleştirmeyi ve eksik anahtar fallback'ini doğru uygular", () => {
    expect(translate("tr", "playlist.btn.downloadV", { n: 5 })).toBe(
      "5 videoyu indir"
    );
    expect(translate("en", "update.available", { version: "0.3.0" })).toBe(
      "Version v0.3.0 is available"
    );
    expect(translate("tr", "non.existent.key")).toBe("non.existent.key");
  });
});
