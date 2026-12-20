import { describe, expect, it } from "vitest";
import {
  detectUrlType,
  estimateSizeMB,
  formatDuration,
  formatFileSize,
  formatSpeed,
  formatTimestamp,
  parseSpeedToBytesPerSec,
  parseTimestamp,
  sanitizeFilename,
  sanitizeFolderName,
} from "@/lib/utils";

describe("utils — URL Algılama, Sanitizasyon ve Zaman Yardımcıları", () => {
  it("YouTube ve Spotify URL çeşitlerini doğru sınıflandırır", () => {
    expect(detectUrlType("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "youtube"
    );
    expect(detectUrlType("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube");
    expect(detectUrlType("https://www.youtube.com/shorts/abc123")).toBe(
      "youtube"
    );
    expect(
      detectUrlType("https://music.youtube.com/playlist?list=PL123")
    ).toBe("youtube");
    expect(
      detectUrlType("https://music.youtube.com/browse/MPREb_VceAEe91Du9")
    ).toBe("youtube");
    expect(
      detectUrlType("https://music.youtube.com/browse/VLPL123456")
    ).toBe("youtube");

    expect(
      detectUrlType("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M")
    ).toBe("spotify");
    expect(
      detectUrlType("https://open.spotify.com/intl-tr/track/4cOdK2wGLETKBW3PvgPWqT")
    ).toBe("spotify");
    expect(
      detectUrlType("https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3")
    ).toBe("spotify");
    expect(
      detectUrlType("https://open.spotify.com/collection/tracks")
    ).toBe("spotify");
    expect(
      detectUrlType("https://open.spotify.com/search/3%20H%C3%BCrel%20-%20Sana%20De%C4%9Fmez")
    ).toBe("spotify");

    expect(detectUrlType("https://example.com/video")).toBeNull();
    expect(detectUrlType("   ")).toBeNull();
  });

  it("Windows dosya ve klasör adlarını güvenli biçimde temizler", () => {
    expect(sanitizeFilename('Test: "Video" / <1>?*...')).toBe(
      "Test- -Video- - -1---"
    );
    expect(sanitizeFilename("CON")).toBe("_CON");
    expect(sanitizeFilename("nul.mp4")).toBe("_nul.mp4");
    expect(sanitizeFilename("   ...  ")).toBe("untitled");
    expect(sanitizeFolderName("...")).toBe("Playlist");
    expect(sanitizeFilename("A".repeat(200), 80).length).toBeLessThanOrEqual(80);
  });

  it("süre ve zaman damgası dönüşümlerini doğru yapar", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(3661)).toBe("1:01:01");
    expect(formatDuration(-5)).toBe("0:00");

    expect(formatTimestamp(65)).toBe("01:05");
    expect(formatTimestamp(3661)).toBe("01:01:01");

    expect(parseTimestamp("90")).toBe(90);
    expect(parseTimestamp("01:30")).toBe(90);
    expect(parseTimestamp("01:02:03")).toBe(3723);
    expect(parseTimestamp("invalid")).toBeNull();
    expect(parseTimestamp("")).toBeNull();
  });

  it("dosya boyutu ve tahmini indirme boyutunu doğru hesaplar", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(1024)).toBe("1.0 KB");
    expect(formatFileSize(1048576)).toBe("1.0 MB");

    expect(estimateSizeMB(0, "video", "1080")).toBe(0);
    expect(estimateSizeMB(600, "video", "1080")).toBeGreaterThan(100);
    expect(estimateSizeMB(600, "audio", "320K")).toBeCloseTo(24, 1);
  });

  it("yt-dlp hız metinlerini ayrıştırıp toplu hız formatına çevirir", () => {
    expect(parseSpeedToBytesPerSec("2.5MiB/s")).toBeCloseTo(
      2.5 * 1024 * 1024,
      0
    );
    expect(parseSpeedToBytesPerSec("500KiB/s")).toBe(500 * 1024);
    expect(parseSpeedToBytesPerSec("NA")).toBe(0);
    expect(formatSpeed(3 * 1024 * 1024)).toBe("3.0 MB/s");
    expect(formatSpeed(0)).toBe("");
  });
});
