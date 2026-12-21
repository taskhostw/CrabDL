import { describe, expect, it } from "vitest";
import {
  NAMING_PRESETS,
  NAMING_TOKENS,
  buildBatchNaming,
  buildNamingContext,
  buildTemplateFromVisual,
  estimateLocalNamingPreview,
  insertToken,
  localDateString,
  parseTemplateToVisual,
  pickTemplate,
} from "@/lib/naming";
import { i18n } from "@/lib/i18n";
import type { VideoInfo } from "@/types";

function video(id: string, overrides: Partial<VideoInfo> = {}): VideoInfo {
  return {
    id,
    title: `Şarkı ${id}`,
    thumbnail: "",
    duration: 245.4,
    channel: "Kanal",
    url: `https://www.youtube.com/watch?v=${id}`,
    ...overrides,
  };
}

describe("dosya adlandırma yardımcıları", () => {
  it("sıra numarasını listenin tamamına göre verir (seçim alt kümesinden bağımsız)", () => {
    const all = [video("a"), video("b"), video("c"), video("d")];
    const batch = buildBatchNaming(all, "Yaz Listesi", true);
    expect(batch.total).toBe(4);
    expect(buildNamingContext(all[2], "youtube", batch).index).toBe(3);
    expect(buildNamingContext(all[0], "youtube", batch).playlist_title).toBe("Yaz Listesi");
    expect(buildNamingContext(all[0], "youtube", batch).use_playlist_folder).toBe(true);
  });

  it("tekil indirmede sıra ve toplam sıfırdır", () => {
    const ctx = buildNamingContext(video("x"), "spotify");
    expect(ctx.index).toBe(0);
    expect(ctx.total).toBe(0);
    expect(ctx.source).toBe("spotify");
    expect(ctx.duration).toBe(245);
    expect(ctx.media_id).toBe("x");
    expect(ctx.use_playlist_folder).toBe(false);
  });

  it("yinelenen kimliklerde ilk sırayı korur", () => {
    const batch = buildBatchNaming([video("a"), video("b"), video("a")], "L", false);
    expect(batch.indexById.get("a")).toBe(1);
    expect(batch.total).toBe(3);
  });

  it("yerel tarihi YYYY-MM-DD biçiminde üretir", () => {
    expect(localDateString(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(localDateString()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("tekil ve playlist şablonunu ayrı seçer, boşsa varsayılana döner", () => {
    const settings = { filename_template: "{title}", playlist_filename_template: "{index} - {title}" };
    expect(pickTemplate(settings, false)).toBe("{title}");
    expect(pickTemplate(settings, true)).toBe("{index} - {title}");
    expect(pickTemplate({ filename_template: " ", playlist_filename_template: "" }, true)).toBe("{title}");
  });

  it("alanı imleç konumuna veya seçili metnin yerine ekler", () => {
    expect(insertToken("{title}", "artist", 7, 7)).toEqual({
      value: "{title}{artist}",
      caret: 15,
    });
    expect(insertToken("a - b", "index", 0, 1)).toEqual({ value: "{index} - b", caret: 7 });
    expect(insertToken("x", "id", null, null).value).toBe("x{id}");
  });

  it("hazır şablonlar yalnızca bilinen alanları kullanır ve her biri çevrilidir", () => {
    const known = new Set<string>(NAMING_TOKENS);
    for (const preset of NAMING_PRESETS) {
      const used = [...preset.template.matchAll(/\{([a-z]+)/g)].map((m) => m[1]);
      expect(used.length).toBeGreaterThan(0);
      for (const name of used) expect(known.has(name)).toBe(true);
      expect(i18n.tr[`naming.preset.${preset.id}`]).toBeTruthy();
      expect(i18n.en[`naming.preset.${preset.id}`]).toBeTruthy();
    }
    for (const token of NAMING_TOKENS) {
      expect(i18n.tr[`naming.token.${token}`]).toBeTruthy();
      expect(i18n.en[`naming.token.${token}`]).toBeTruthy();
      expect(i18n.tr[`naming.block.${token}`]).toBeTruthy();
      expect(i18n.en[`naming.block.${token}`]).toBeTruthy();
    }
  });

  it("görsel blok dönüştürücü şablonu kayıpsız ayrıştırır ve yeniden oluşturur", () => {
    const parsed = parseTemplateToVisual("{playlist}/{index} - {artist} - {track}");
    expect(parsed).toEqual({
      folder: "playlist",
      separator: " - ",
      blocks: ["index", "artist", "track"],
      isSimple: true,
    });
    expect(
      buildTemplateFromVisual(parsed.folder, parsed.blocks, parsed.separator)
    ).toBe("{playlist}/{index} - {artist} - {track}");

    const custom = parseTemplateToVisual("{title} [{quality}]");
    expect(custom.isSimple).toBe(false);
    expect(custom.blocks).toEqual(["title", "quality"]);
  });

  it("yerel canlı önizleme klasör, sıra numarası ve sanatçı/şarkı ayrıştırmasını anlık üretir", () => {
    const preview = estimateLocalNamingPreview({
      template: "{index} - {artist} - {track} - {quality}",
      title: "Sezen Aksu - Gülpembe (Official Audio)",
      format_type: "audio",
      quality: "320K",
      ext: "mp3",
      output_dir: "C:\\Downloads",
      naming: {
        index: 7,
        total: 24,
        playlist_title: "Yaz Listesi",
        channel: "Sezen Aksu Official",
        media_id: "abc123",
        source: "spotify",
        duration: 245,
        date: "2026-12-21",
        use_playlist_folder: true,
      },
    });
    expect(preview.issues).toEqual([]);
    expect(preview.path).toBe(
      "C:\\Downloads\\Yaz Listesi\\07 - Sezen Aksu - Gülpembe - 320K.mp3"
    );
  });

  it("şablon hata kodlarının ve altyazı uyarılarının çevirisi vardır", () => {
    const codes = [
      "unknown_token",
      "unknown_modifier",
      "unclosed_brace",
      "stray_brace",
      "empty_token",
      "empty",
      "too_long",
    ];
    for (const code of codes) {
      expect(i18n.tr[`naming.issue.${code}`]).toBeTruthy();
      expect(i18n.en[`naming.issue.${code}`]).toBeTruthy();
    }
    for (const w of ["subtitles_skipped", "subtitles_manual_only"]) {
      expect(i18n.tr[`queue.warning.${w}`]).toBeTruthy();
      expect(i18n.tr[`queue.warning.${w}.desc`]).toBeTruthy();
      expect(i18n.en[`queue.warning.${w}`]).toBeTruthy();
    }
  });
});
