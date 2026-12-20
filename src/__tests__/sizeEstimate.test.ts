import { describe, expect, it } from "vitest";
import {
  audioBytes,
  calibrationFactor,
  estimateTotalBytes,
  estimateVideoBytes,
  formatBytesApprox,
  hintedVideoBytes,
  tableVideoBytes,
} from "@/lib/sizeEstimate";
import type { SizeHints } from "@/types";

const hints: SizeHints = {
  video: [
    { height: 360, bytes: 20_000_000 },
    { height: 720, bytes: 60_000_000 },
    { height: 1080, bytes: 140_000_000 },
    { height: 2160, bytes: 700_000_000 },
  ],
  audio_bytes: 10_000_000,
};

describe("boyut tahmini", () => {
  it("ses dönüştürme boyutu bit hızından kesin hesaplanır", () => {
    // 320 kbps * 10 dk = 24 MB
    expect(audioBytes(600, "320K", "mp3")).toBe(24_000_000);
    expect(audioBytes(600, "128K", "mp3")).toBe(9_600_000);
    // WAV bit hızına değil formata göre: 1411 kbps
    expect(audioBytes(600, "320K", "wav")).toBe(105_840_000);
    expect(audioBytes(0, "320K", "mp3")).toBe(0);
  });

  it("tablo çözünürlükle artar ve en iyi kalite sınırsızdır", () => {
    const q = ["360", "720", "1080", "2160", "best"].map((x) => tableVideoBytes(600, x));
    expect([...q].sort((a, b) => a - b)).toEqual(q);
    expect(tableVideoBytes(600, "1080")).toBe(Math.round((9.5 + 1) * 10 * 1_000_000));
    expect(tableVideoBytes(0, "1080")).toBe(0);
  });

  it("gerçek formatlardan sınırın altındaki en yüksek çözünürlüğü seçer", () => {
    expect(hintedVideoBytes(hints, "1080")).toBe(150_000_000);
    expect(hintedVideoBytes(hints, "best")).toBe(710_000_000);
    expect(hintedVideoBytes(hints, "900")).toBe(70_000_000);
    // Hiçbiri sığmıyorsa en küçüğü
    expect(hintedVideoBytes(hints, "144")).toBe(30_000_000);
    expect(hintedVideoBytes({ video: [], audio_bytes: 5 }, "720")).toBe(0);
  });

  it("ilk ölçümden kalibrasyon katsayısı çıkarır ve sınırlar", () => {
    const sample = { duration: 600, size_hints: hints };
    const f = calibrationFactor(sample, "1080");
    expect(f).toBeCloseTo(150_000_000 / tableVideoBytes(600, "1080"), 5);
    expect(calibrationFactor(undefined, "1080")).toBe(1);
    expect(calibrationFactor({ duration: 600, size_hints: null }, "1080")).toBe(1);
    const huge: SizeHints = { video: [{ height: 1080, bytes: 9e12 }], audio_bytes: 0 };
    expect(calibrationFactor({ duration: 600, size_hints: huge }, "1080")).toBe(4);
    const tiny: SizeHints = { video: [{ height: 1080, bytes: 1 }], audio_bytes: 0 };
    expect(calibrationFactor({ duration: 600, size_hints: tiny }, "1080")).toBe(0.25);
  });

  it("gerçek veri tabloya ve kalibrasyona önceliklidir", () => {
    const opts = { type: "video" as const, quality: "1080", ext: "mp4" };
    expect(estimateVideoBytes({ duration: 600, size_hints: hints }, opts, 3)).toBe(150_000_000);
    expect(estimateVideoBytes({ duration: 600 }, opts, 0.5)).toBe(
      Math.round(tableVideoBytes(600, "1080") * 0.5)
    );
  });

  it("toplam, seçili videoların tahminlerinin toplamıdır", () => {
    const opts = { type: "audio" as const, quality: "320K", ext: "mp3" };
    const total = estimateTotalBytes([{ duration: 600 }, { duration: 300 }], opts);
    expect(total).toBe(24_000_000 + 12_000_000);
  });

  it("boyutu okunaklı yazar", () => {
    expect(formatBytesApprox(0)).toBe("");
    expect(formatBytesApprox(5_500_000)).toBe("5.5 MB");
    expect(formatBytesApprox(640_000_000)).toBe("640 MB");
    expect(formatBytesApprox(1_100_000_000)).toBe("1.1 GB");
  });
});
