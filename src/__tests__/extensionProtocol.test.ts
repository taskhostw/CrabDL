import { describe, expect, it } from "vitest";
import manifest from "../../browser-extension/manifest.json";
import pkg from "../../package.json";
// @ts-expect-error Pure JS ESM shared extension module
import * as extProtocol from "../../browser-extension/shared/protocol.js";
// Klasik betik: yan etki olarak globalThis.UPDWidgetCore tanımlar
import "../../browser-extension/shared/widget-core.js";

describe("browser-extension/shared/protocol.js — Eklenti Protokol & Manifest Testleri", () => {
  it("YouTube, YouTube Music ve Spotify URL'lerini eksiksiz sınıflandırır", () => {
    const ytWatch = extProtocol.detectMediaUrl(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123"
    );
    expect(ytWatch).toMatchObject({
      source: "youtube",
      kind: "video",
      id: "dQw4w9WgXcQ",
      hasPlaylist: true,
    });

    const ytShort = extProtocol.detectMediaUrl("https://youtu.be/dQw4w9WgXcQ");
    expect(ytShort).toMatchObject({
      source: "youtube",
      kind: "video",
      id: "dQw4w9WgXcQ",
      normalizedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });

    const ytShorts = extProtocol.detectMediaUrl(
      "https://www.youtube.com/shorts/abc123XYZ00"
    );
    expect(ytShorts).toMatchObject({
      source: "youtube",
      kind: "shorts",
      id: "abc123XYZ00",
    });

    const spTrack = extProtocol.detectMediaUrl(
      "https://open.spotify.com/intl-tr/track/4cOdK2wGLETKBW3PvgPWqT?si=123"
    );
    expect(spTrack).toMatchObject({
      source: "spotify",
      kind: "track",
      id: "4cOdK2wGLETKBW3PvgPWqT",
      normalizedUrl: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
    });

    const spPlaylist = extProtocol.detectMediaUrl(
      "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
    );
    expect(spPlaylist).toMatchObject({
      source: "spotify",
      kind: "playlist",
      hasPlaylist: true,
    });

    const spLiked = extProtocol.detectMediaUrl(
      "https://open.spotify.com/collection/tracks"
    );
    expect(spLiked).toMatchObject({
      source: "spotify",
      kind: "collection",
      id: "liked",
      normalizedUrl: "https://open.spotify.com/collection/tracks",
      hasPlaylist: true,
    });

    const spNowPlaying = extProtocol.detectMediaUrl(
      "https://open.spotify.com/search/3%20H%C3%BCrel%20-%20Sana%20De%C4%9Fmez"
    );
    expect(spNowPlaying).toMatchObject({
      source: "spotify",
      kind: "track",
      hasPlaylist: false,
    });
    expect(spNowPlaying?.id.startsWith("np_")).toBe(true);

    // YouTube Music: albüm, küratörlü liste ve sonsuz radyo ayrımı
    const ytmBrowseAlbum = extProtocol.detectMediaUrl(
      "https://music.youtube.com/browse/MPREb_VceAEe91Du9"
    );
    expect(ytmBrowseAlbum).toMatchObject({
      source: "youtube",
      kind: "album",
      id: "MPREb_VceAEe91Du9",
      hasPlaylist: true,
    });
    expect(extProtocol.defaultThumbnailFor(ytmBrowseAlbum)).toBe("");

    const ytmAlbumList = extProtocol.detectMediaUrl(
      "https://music.youtube.com/playlist?list=OLAK5uy_k1234567890"
    );
    expect(ytmAlbumList).toMatchObject({
      source: "youtube",
      kind: "album",
      id: "OLAK5uy_k1234567890",
      hasPlaylist: true,
    });

    const ytmRadioWatch = extProtocol.detectMediaUrl(
      "https://music.youtube.com/watch?v=WKCaISQphBI&list=RDAMVMWKCaISQphBI"
    );
    expect(ytmRadioWatch).toMatchObject({
      source: "youtube",
      kind: "video",
      id: "WKCaISQphBI",
      normalizedUrl: "https://music.youtube.com/watch?v=WKCaISQphBI",
      hasPlaylist: false,
    });

    const ytmCuratedWatch = extProtocol.detectMediaUrl(
      "https://music.youtube.com/watch?v=WKCaISQphBI&list=RDCLAK5uy_kset8DisdE7LSD4TNjEVvrKRTmG7a56sY"
    );
    expect(ytmCuratedWatch).toMatchObject({
      source: "youtube",
      kind: "video",
      id: "WKCaISQphBI",
      normalizedUrl: "https://music.youtube.com/watch?v=WKCaISQphBI",
      playlistUrl:
        "https://music.youtube.com/playlist?list=RDCLAK5uy_kset8DisdE7LSD4TNjEVvrKRTmG7a56sY",
      hasPlaylist: true,
    });

    expect(extProtocol.isAutoMixListId("RDAMVMWKCaISQphBI")).toBe(true);
    expect(extProtocol.isAutoMixListId("RDEMabc")).toBe(true);
    expect(extProtocol.isAutoMixListId("RDMM")).toBe(true);
    expect(extProtocol.isAutoMixListId("RDCLAK5uy_xyz")).toBe(false);
    expect(extProtocol.isAutoMixListId("OLAK5uy_xyz")).toBe(false);
    expect(extProtocol.isAutoMixListId("PL12345")).toBe(false);

    expect(extProtocol.parseDurationText("2:54")).toBe(174);
    expect(extProtocol.parseDurationText("1:02:15")).toBe(3735);
    expect(extProtocol.parseDurationText("gecersiz")).toBe(0);

    expect(
      extProtocol.upgradeSpotifyThumbnail(
        "https://i.scdn.co/image/ab67616d00004851abcdef123456"
      )
    ).toBe("https://i.scdn.co/image/ab67616d00001e02abcdef123456");

    expect(extProtocol.detectMediaUrl("https://example.com/watch")).toBeNull();
    expect(extProtocol.detectMediaUrl("javascript:alert(1)")).toBeNull();
  });

  it("1-Tık Eşleştirme kodlarını (crabdl-pair, eski upd-pair, JSON ve düz token) güvenli biçimde ayrıştırır", () => {
    expect(
      extProtocol.parsePairCode(
        'crabdl-pair:{"port":48000,"token":"abcdef0123456789abcdef"}'
      )
    ).toEqual({
      port: 48000,
      token: "abcdef0123456789abcdef",
    });

    expect(
      extProtocol.parsePairCode(
        'upd-pair:{"port":48000,"token":"abcdef0123456789abcdef"}'
      )
    ).toEqual({
      port: 48000,
      token: "abcdef0123456789abcdef",
    });

    expect(
      extProtocol.parsePairCode("abcdef0123456789abcdef0123456789")
    ).toEqual({
      port: null,
      token: "abcdef0123456789abcdef0123456789",
    });

    expect(extProtocol.parsePairCode("short")).toBeNull();
    expect(extProtocol.parsePairCode("crabdl-pair:{bad-json")).toBeNull();
    expect(extProtocol.parsePairCode("upd-pair:{bad-json")).toBeNull();
  });

  it("toplu indirme sepetinde farklı URL biçimlerindeki aynı medyayı tekilleştirir", () => {
    const first = extProtocol.addItemToBasket([], {
      url: "https://youtu.be/dQw4w9WgXcQ",
      title: "Demo",
    });
    expect(first.added).toBe(true);
    expect(first.basket).toHaveLength(1);

    const dup = extProtocol.addItemToBasket(first.basket, {
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "Demo Again",
    });
    expect(dup.added).toBe(false);
    expect(dup.basket).toHaveLength(1);

    const second = extProtocol.addItemToBasket(dup.basket, {
      url: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
      title: "Spotify Track",
    });
    expect(second.added).toBe(true);
    expect(second.basket).toHaveLength(2);
    expect(first.basket[0].thumbnail).toBe(
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg"
    );
  });

  it("sepette liste içi parça sayısını, parça adlarını, tekil parça silmeyi ve indirme açılımını doğru yönetir", () => {
    // Önce eski biçimde parçasız eklenen albüm
    const initial = extProtocol.addItemToBasket([], {
      url: "https://music.youtube.com/playlist?list=OLAK5uy_abc12345",
      title: "Türk Valsleri",
      channel: "Cihat Aşkın",
    });
    expect(initial.added).toBe(true);
    expect(extProtocol.countBasketTracks(initial.basket)).toBe(1);

    // Aynı albüm gerçek parça listesiyle eklendiğinde mevcut kaydı yükseltir
    const upgraded = extProtocol.addItemToBasket(initial.basket, {
      url: "https://music.youtube.com/playlist?list=OLAK5uy_abc12345",
      title: "Türk Valsleri",
      channel: "Cihat Aşkın",
      isMusic: true,
      tracks: [
        { url: "https://music.youtube.com/watch?v=aaaaaaaaaaa", title: "Vals 1", duration: 185 },
        { url: "https://music.youtube.com/watch?v=bbbbbbbbbbb", title: "Vals 2", duration: 210 },
        { url: "https://music.youtube.com/watch?v=aaaaaaaaaaa", title: "Vals 1 (kopya)", duration: 185 },
      ],
    });
    expect(upgraded.added).toBe(false);
    expect(upgraded.updated).toBe(true);
    expect(upgraded.basket).toHaveLength(1);
    expect(upgraded.basket[0].tracks).toHaveLength(2);
    expect(upgraded.basket[0].isMusic).toBe(true);
    expect(extProtocol.countBasketTracks(upgraded.basket)).toBe(2);

    // Tekil bir şarkı daha eklenince toplam 3 müzik sayılır
    const withSingle = extProtocol.addItemToBasket(upgraded.basket, {
      url: "https://music.youtube.com/watch?v=ccccccccccc",
      title: "Tekli Parça",
    });
    expect(extProtocol.countBasketTracks(withSingle.basket)).toBe(3);

    // İndirme açılımı yalnızca listedeki parçaları ve tekli şarkıyı döndürür
    const expanded = extProtocol.expandBasketItemsForDownload(withSingle.basket);
    expect(expanded.map((x: { title: string }) => x.title)).toEqual([
      "Tekli Parça",
      "Vals 1",
      "Vals 2",
    ]);

    // Listeden tek parça çıkarılınca sayaç düşer; son parça da çıkarsa liste kartı silinir
    const listKey = upgraded.basket[0].key;
    const afterOneRemoved = extProtocol.removeTrackFromBasketItem(withSingle.basket, listKey, 0);
    expect(extProtocol.countBasketTracks(afterOneRemoved)).toBe(2);
    const afterAllRemoved = extProtocol.removeTrackFromBasketItem(afterOneRemoved, listKey, 0);
    expect(afterAllRemoved).toHaveLength(1);
    expect(extProtocol.countBasketTracks(afterAllRemoved)).toBe(1);
  });

  it("sepet etiketlerini seçili çıktı biçimine ve içerik türüne göre doğru üretir", () => {
    const ytVideo = {
      key: "youtube:video:abc123XYZ00",
      source: "youtube",
      isMusic: false,
      url: "https://www.youtube.com/watch?v=abc123XYZ00",
    };
    const spTrack = {
      key: "spotify:track:4cOdK2wGLETKBW3PvgPWqT",
      source: "spotify",
      isMusic: true,
      url: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
    };
    const p1080 = extProtocol.getPresetById("video_1080_mp4");
    const pMp3 = extProtocol.getPresetById("audio_320_mp3");

    // YouTube videosu + 1080p -> asla "müzik" demez
    expect(extProtocol.describeBasketSelection([ytVideo], [ytVideo], p1080)).toEqual({
      contentUnitLower: "video",
      contentUnitTitle: "Video",
      actionUnitLower: "video",
      actionUnitTitle: "Video",
      searchPlaceholder: "Sepette video veya kanal ara...",
    });

    // YouTube videosu + MP3 -> içerik "video", indirilecek çıktı "Ses"
    expect(extProtocol.describeBasketSelection([ytVideo], [ytVideo], pMp3)).toEqual({
      contentUnitLower: "video",
      contentUnitTitle: "Video",
      actionUnitLower: "ses",
      actionUnitTitle: "Ses",
      searchPlaceholder: "Sepette video veya kanal ara...",
    });

    // Spotify/YT Music + MP3 -> "parça" / "Parça"
    expect(extProtocol.describeBasketSelection([spTrack], [spTrack], pMp3)).toEqual({
      contentUnitLower: "parça",
      contentUnitTitle: "Parça",
      actionUnitLower: "parça",
      actionUnitTitle: "Parça",
      searchPlaceholder: "Sepette parça veya sanatçı ara...",
    });

    // Karışık sepet + MP3 -> içerik "öğe", çıktı "Ses"; 1080p -> "öğe" / "Öğe"
    expect(extProtocol.describeBasketSelection([ytVideo, spTrack], [ytVideo, spTrack], pMp3)).toMatchObject({
      contentUnitLower: "öğe",
      actionUnitTitle: "Ses",
    });
    expect(extProtocol.describeBasketSelection([ytVideo, spTrack], [ytVideo, spTrack], p1080)).toMatchObject({
      contentUnitLower: "öğe",
      actionUnitTitle: "Öğe",
    });
  });

  it("ham video kimliklerini tanır, oEmbed meta verisini birleştirir ve metinden çoklu URL ayıklar", () => {
    expect(extProtocol.isLikelyRawId("mlDwZ-Dx-FI", "mlDwZ-Dx-FI")).toBe(true);
    expect(extProtocol.isLikelyRawId("mlDwZ-Dx-FI")).toBe(true);
    expect(extProtocol.isLikelyRawId("Gerçek Video Başlığı", "mlDwZ-Dx-FI")).toBe(false);

    const added = extProtocol.addItemToBasket([], {
      url: "https://www.youtube.com/watch?v=mlDwZ-Dx-FI",
      title: "mlDwZ-Dx-FI",
    });
    expect(added.basket[0].thumbnail).toBe(
      "https://i.ytimg.com/vi/mlDwZ-Dx-FI/mqdefault.jpg"
    );

    const enriched = extProtocol.mergeBasketMetadata(
      added.basket,
      added.basket[0].key,
      {
        title: "Harika Canlı Performans",
        channel: "Müzik Kanalı",
        thumbnail: "https://i.ytimg.com/vi/mlDwZ-Dx-FI/mqdefault.jpg",
      }
    );
    expect(enriched[0].title).toBe("Harika Canlı Performans");
    expect(enriched[0].channel).toBe("Müzik Kanalı");

    const extracted = extProtocol.extractMediaUrlsFromText(`
      https://youtu.be/mlDwZ-Dx-FI
      https://www.youtube.com/watch?v=mlDwZ-Dx-FI
      https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT,
      https://example.com/not-media
    `);
    expect(extracted).toHaveLength(2);
    expect(extracted.map((x: { id: string }) => x.id)).toEqual([
      "mlDwZ-Dx-FI",
      "4cOdK2wGLETKBW3PvgPWqT",
    ]);
  });

  it("aktif indirme hızlarını doğru toplar ve duraklatılmışları dışarıda bırakır", () => {
    const summary = extProtocol.formatAggregateSpeed([
      { status: "downloading", speed: "2.0MiB/s" },
      { status: "downloading", speed: "512KiB/s" },
      { status: "paused", speed: "9.0MiB/s" },
      { status: "completed", speed: "" },
    ]);
    expect(summary).toBe("2.5 MB/s");
  });

  it("manifest.json geçerli MV3 yapısına, senkron sürüme ve izinlere sahiptir", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.background.service_worker).toBe("background/service-worker.js");
    expect(manifest.action.default_popup).toBe("popup/popup.html");
    expect(Object.keys(manifest.icons)).toEqual(["16", "32", "48", "128"]);
    expect(manifest.host_permissions).toContain("http://127.0.0.1/*");
    expect(manifest.content_scripts[0].js).toContain("content/floating-injector.js");
    // Çekirdek yardımcılar enjektörden önce yüklenmelidir
    expect(manifest.content_scripts[0].js).toEqual([
      "shared/widget-core.js",
      "content/floating-injector.js",
    ]);
    expect(manifest.name).toBe("CrabDL");
    expect(manifest.short_name).toBe("CrabDL");
    expect(manifest.name).not.toContain("\u2014");
    for (const preset of extProtocol.QUALITY_PRESETS) {
      expect(preset.labelTr).not.toContain("\u2014");
      expect(preset.labelTr).not.toContain("\u2013");
    }
  });
});

type WidgetCore = {
  PRESETS: { id: string; type: string; quality: string; ext: string; label: string }[];
  DICT: Record<"tr" | "en", Record<string, string>>;
  getPreset: (id: string | null) => { id: string; type: string };
  resolvePreset: (media: unknown, id: string | null, config?: unknown) => { id: string; type: string };
  formatLabel: (p: unknown) => string;
  normalizePrefs: (raw: unknown) => { presetId: string | null; side: string; bottom: number };
  clampBottom: (b: number, vh: number, size?: number, margin?: number) => number;
  computeDockLayout: (
    rawBottom: number,
    vh: number,
    size?: number,
    margin?: number
  ) => {
    bottom: number;
    top: number;
    openDown: boolean;
    anchorProp: string;
    anchorValue: number;
    maxPanelHeight: number;
  };
  snapSide: (x: number, w: number) => string;
  ringOffset: (pct: number, c: number) => number;
  summarizeTasks: (tasks: unknown) => {
    activeCount: number;
    downloadingCount: number;
    percent: number;
    allPaused: boolean;
  };
  thumbTarget: (href: string) => { id: string; kind: string; url: string; key: string } | null;
  isAutoMixListId: (listId: string) => boolean;
  parseDurationText: (text: string) => number;
  hashText: (text: string) => string;
  buildSpotifyNowPlayingTarget: (
    title: string,
    channel: string
  ) => { id: string; url: string } | null;
  upgradeSpotifyThumbnail: (url: string) => string;
  upgradeYtMusicThumb: (url: string) => string;
  extractVideoId: (raw: string) => string;
  isLightSurface: (host: string, dark: boolean) => boolean;
  t: (lang: string, key: string, vars?: Record<string, string | number>) => string;
};

const core = (globalThis as unknown as { UPDWidgetCore: WidgetCore }).UPDWidgetCore;

describe("browser-extension/shared/widget-core.js: Minimal Dock yardımcıları", () => {
  it("hazır biçimleri ve okunur etiketleri üretir", () => {
    expect(core.PRESETS.map((p) => p.id)).toEqual(["v-best", "v-1080", "v-720", "a-mp3", "a-m4a", "a-wav"]);
    expect(core.formatLabel(core.getPreset("v-1080"))).toBe("1080p MP4");
    expect(core.formatLabel(core.getPreset("a-mp3"))).toBe("MP3 320K");
    expect(core.formatLabel(core.getPreset("a-m4a"))).toBe("M4A");
    expect(core.getPreset("bilinmeyen").id).toBe("v-1080");
  });

  it("müzik sayfalarında video biçimini MP3'e düşürür, video sayfalarında hatırlananı korur", () => {
    const music = { source: "spotify", theme: "spotify" };
    const ytm = { source: "youtube", theme: "ytmusic" };
    const yt = { source: "youtube", theme: "youtube" };
    expect(core.resolvePreset(music, "v-best").id).toBe("a-mp3");
    expect(core.resolvePreset(ytm, "a-m4a").id).toBe("a-m4a");
    expect(core.resolvePreset(yt, "a-wav").id).toBe("a-wav");
    expect(core.resolvePreset(yt, null).id).toBe("v-1080");
    expect(core.resolvePreset(null, "geçersiz").id).toBe("v-1080");

    // Ayrı varsayılan ses ve video ön ayarlarını dikkate alır
    const customCfg = {
      defaultPresetId: "video_720_mp4",
      defaultAudioPresetId: "audio_0_wav",
    };
    expect(core.resolvePreset(music, "v-best", customCfg).id).toBe("a-wav");
    expect(core.resolvePreset(yt, null, customCfg).id).toBe("v-720");
    expect(extProtocol.resolveDefaultPresetId(customCfg, true)).toBe("audio_0_wav");
    expect(extProtocol.resolveDefaultPresetId(customCfg, false)).toBe("video_720_mp4");
    expect(extProtocol.getVideoPresets().every((p: { format_type: string }) => p.format_type === "video")).toBe(true);
    expect(extProtocol.getAudioPresets().every((p: { format_type: string }) => p.format_type === "audio")).toBe(true);
  });

  it("bozuk depolama verisini güvenli varsayılanlara çevirir", () => {
    expect(core.normalizePrefs(null)).toEqual({ presetId: null, side: "right", bottom: 28 });
    expect(core.normalizePrefs({ presetId: "x", side: "yan", bottom: "a" })).toEqual({
      presetId: null,
      side: "right",
      bottom: 28,
    });
    expect(core.normalizePrefs({ presetId: "a-m4a", side: "left", bottom: 120.4 })).toEqual({
      presetId: "a-m4a",
      side: "left",
      bottom: 120,
    });
  });

  it("konumu görünür alana sıkıştırır ve en yakın kenara yapıştırır", () => {
    expect(core.clampBottom(-50, 800)).toBe(12);
    expect(core.clampBottom(5000, 800)).toBe(800 - 44 - 12);
    expect(core.clampBottom(300, 800)).toBe(300);
    expect(core.snapSide(100, 1200)).toBe("left");
    expect(core.snapSide(900, 1200)).toBe("right");
  });

  it("dock üst yarıdaysa paneli aşağıya (top sabitli), alt yarıdaysa yukarıya (bottom sabitli) açar", () => {
    // Ekranın üstüne yakın: aşağı doğru açılmalı ve top kenarına sabitlenmeli
    const nearTop = core.computeDockLayout(720, 800, 48, 12);
    expect(nearTop).toEqual({
      bottom: 720,
      top: 32,
      openDown: true,
      anchorProp: "top",
      anchorValue: 32,
      maxPanelHeight: 700,
    });

    // Ekranın altına yakın: yukarı doğru açılmalı ve bottom kenarına sabitlenmeli
    const nearBottom = core.computeDockLayout(28, 800, 48, 12);
    expect(nearBottom).toEqual({
      bottom: 28,
      top: 724,
      openDown: false,
      anchorProp: "bottom",
      anchorValue: 28,
      maxPanelHeight: 704,
    });

    // Küçük pencere (460px): taşma olmadan kullanılabilir alana sığar
    const smallTop = core.computeDockLayout(400, 460, 48, 12);
    expect(smallTop.openDown).toBe(true);
    expect(smallTop.top).toBe(12);
    expect(smallTop.maxPanelHeight).toBe(380);
  });

  it("ilerleme halkası ofsetini 0-100 aralığında hesaplar", () => {
    expect(core.ringOffset(0, 100)).toBe(100);
    expect(core.ringOffset(50, 100)).toBe(50);
    expect(core.ringOffset(100, 100)).toBe(0);
    expect(core.ringOffset(250, 100)).toBe(0);
    expect(core.ringOffset(-5, 100)).toBe(100);
    expect(core.ringOffset(Number.NaN, 100)).toBe(100);
  });

  it("kuyruğu özetler: etkin sayısı, ortalama yüzde ve tümü duraklatıldı bilgisi", () => {
    const empty = core.summarizeTasks([]);
    expect(empty).toMatchObject({ activeCount: 0, percent: 0, allPaused: false });

    const mixed = core.summarizeTasks([
      { id: "a", status: "downloading", percent: 40 },
      { id: "b", status: "queued", percent: 0 },
      { id: "c", status: "completed", percent: 100 },
      { id: "d", status: "error", percent: 10 },
    ]);
    expect(mixed).toMatchObject({ activeCount: 2, downloadingCount: 1, percent: 20, allPaused: false });

    const paused = core.summarizeTasks([{ id: "a", status: "paused", percent: 30 }]);
    expect(paused.allPaused).toBe(true);
    expect(core.summarizeTasks(undefined).activeCount).toBe(0);
  });

  it("küçük resim bağlantılarını sepet anahtarıyla çözer ve diğerlerini reddeder", () => {
    expect(core.thumbTarget("/watch?v=dQw4w9WgXcQ&list=PL1&t=3")).toEqual({
      id: "dQw4w9WgXcQ",
      kind: "video",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      key: "youtube:video:dQw4w9WgXcQ",
    });
    expect(core.thumbTarget("https://www.youtube.com/shorts/abc123XYZ00")?.key).toBe("youtube:shorts:abc123XYZ00");
    expect(core.thumbTarget("https://youtu.be/dQw4w9WgXcQ")?.id).toBe("dQw4w9WgXcQ");
    expect(core.thumbTarget("/playlist?list=PLabc")?.kind).toBe("playlist");
    expect(core.thumbTarget("/@kanal")).toBeNull();
    expect(core.thumbTarget("https://evil.example/watch?v=abc")).toBeNull();
    expect(core.thumbTarget("")).toBeNull();
  });

  it("sepet anahtarları protokoldeki addItemToBasket anahtarıyla birebir uyuşur", () => {
    const target = core.thumbTarget("/watch?v=dQw4w9WgXcQ");
    const { basket } = extProtocol.addItemToBasket([], { url: target?.url, title: "x" });
    expect(basket[0].key).toBe(target?.key);
  });

  it("yüzeyi doğru seçer: Spotify ve YT Music koyu, YouTube sayfa temasını izler", () => {
    expect(core.isLightSurface("open.spotify.com", false)).toBe(false);
    expect(core.isLightSurface("music.youtube.com", false)).toBe(false);
    expect(core.isLightSurface("www.youtube.com", false)).toBe(true);
    expect(core.isLightSurface("www.youtube.com", true)).toBe(false);
  });

  it("Spotify ve YouTube Music yardımcılarını doğru hesaplar", () => {
    expect(core.isAutoMixListId("RDAMVMWKCaISQphBI")).toBe(true);
    expect(core.isAutoMixListId("RDCLAK5uy_abc")).toBe(false);
    expect(core.parseDurationText("3:19")).toBe(199);
    expect(core.parseDurationText("1:05:00")).toBe(3900);
    expect(
      core.upgradeSpotifyThumbnail("https://i.scdn.co/image/ab67616d000048511234")
    ).toBe("https://i.scdn.co/image/ab67616d00001e021234");
    expect(
      core.upgradeYtMusicThumb(
        "https://yt3.googleusercontent.com/abc=w60-h60-l90-rj"
      )
    ).toBe("https://yt3.googleusercontent.com/abc=w300-h300-l90-rj");
    // list= parametresi v='den önce geldiğinde bile (YT Music mini oynatıcı) kimliği ayıklar
    expect(
      core.extractVideoId(
        "https://music.youtube.com/watch?list=OLAK5uy_abc&t=0&v=FHMxgJVSjbY"
      )
    ).toBe("FHMxgJVSjbY");
    expect(core.extractVideoId("https://youtu.be/dQw4w9WgXcQ?t=12")).toBe("dQw4w9WgXcQ");
    expect(core.extractVideoId("https://i.ytimg.com/vi/WKCaISQphBI/mqdefault.jpg")).toBe(
      "WKCaISQphBI"
    );
    expect(core.extractVideoId("https://music.youtube.com/")).toBe("");

    // Spotify alt çubuğu hedef üretimi protocol.js ile birebir aynı kimliği üretir
    const spTarget = core.buildSpotifyNowPlayingTarget("Sana Değmez", "3 Hürel");
    expect(spTarget).not.toBeNull();
    const detectedTarget = extProtocol.detectMediaUrl(spTarget?.url);
    expect(detectedTarget?.id).toBe(spTarget?.id);
    expect(detectedTarget?.source).toBe("spotify");
    expect(detectedTarget?.kind).toBe("track");
  });

  it("tr ve en sözlükleri aynı anahtarlara ve {yer tutuculara} sahiptir", () => {
    const tr = core.DICT.tr;
    const en = core.DICT.en;
    expect(Object.keys(en).sort()).toEqual(Object.keys(tr).sort());
    const vars = (v: string) => (v.match(/\{[a-zA-Z]+\}/g) ?? []).sort();
    for (const key of Object.keys(tr)) {
      expect(vars(en[key]), key).toEqual(vars(tr[key]));
      expect(tr[key].trim().length, key).toBeGreaterThan(0);
    }
  });

  it("Türkçe dock metinlerinde uzun tire kullanılmaz ve yer tutucu doldurulur", () => {
    for (const value of Object.values(core.DICT.tr)) {
      expect(value).not.toMatch(/[\u2014\u2013]/);
    }
    expect(core.t("tr", "toast.basketAdded", { n: 3 })).toBe("Sepete eklendi (3)");
    expect(core.t("en", "toast.basketAdded", { n: 3 })).toBe("Added to basket (3)");
    expect(core.t("fr", "dock.quick")).toBe("Hemen indir");
    expect(core.t("tr", "olmayan.anahtar")).toBe("olmayan.anahtar");
  });
});
