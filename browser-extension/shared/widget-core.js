/**
 * CrabDL: Yüzen Dock için saf yardımcılar (klasik betik, ES modülü değil).
 *
 * MV3 içerik betikleri `import` kullanamaz. Bu dosya `content/floating-injector.js` ile aynı
 * izole dünyada, ondan önce yüklenir ve `globalThis.UPDWidgetCore` nesnesini tanımlar.
 * DOM veya `chrome.*` kullanmaz, bu yüzden Vitest ile doğrudan test edilir.
 */
(() => {
  "use strict";

  /** Dock içinde tek tıkla seçilen hazır biçimler. */
  const PRESETS = [
    { id: "v-best", type: "video", quality: "best", ext: "mp4", label: "4K" },
    { id: "v-1080", type: "video", quality: "1080", ext: "mp4", label: "1080p" },
    { id: "v-720", type: "video", quality: "720", ext: "mp4", label: "720p" },
    { id: "a-mp3", type: "audio", quality: "320K", ext: "mp3", label: "MP3" },
    { id: "a-m4a", type: "audio", quality: "0", ext: "m4a", label: "M4A" },
    { id: "a-wav", type: "audio", quality: "0", ext: "wav", label: "WAV" },
  ];

  const DEFAULT_PRESET_ID = "v-1080";
  const DEFAULT_AUDIO_PRESET_ID = "a-mp3";
  const CONFIG_TO_DOCK_PRESET = {
    video_best_mp4: "v-best",
    video_1080_mp4: "v-1080",
    video_720_mp4: "v-720",
    video_1080_mkv: "v-1080",
    audio_320_mp3: "a-mp3",
    audio_0_m4a: "a-m4a",
    audio_0_wav: "a-wav",
  };

  function mapConfigPresetId(configPresetId) {
    const mapped = configPresetId ? CONFIG_TO_DOCK_PRESET[configPresetId] : null;
    return mapped && PRESETS.some((p) => p.id === mapped) ? mapped : null;
  }

  function getPreset(id) {
    return PRESETS.find((p) => p.id === id) || PRESETS.find((p) => p.id === DEFAULT_PRESET_ID);
  }

  /** Sayfaya uygun varsayılan biçim: müzik sayfaları varsayılan ses, diğerleri varsayılan video. */
  function defaultPresetFor(media, config = null) {
    if (media && (media.source === "spotify" || media.theme === "ytmusic")) {
      const mapped = config?.defaultAudioPresetId
        ? CONFIG_TO_DOCK_PRESET[config.defaultAudioPresetId]
        : null;
      const candidate = mapped ? PRESETS.find((p) => p.id === mapped && p.type === "audio") : null;
      return candidate || getPreset(DEFAULT_AUDIO_PRESET_ID);
    }
    const mapped = config?.defaultPresetId ? CONFIG_TO_DOCK_PRESET[config.defaultPresetId] : null;
    const candidate = mapped ? PRESETS.find((p) => p.id === mapped && p.type === "video") : null;
    return candidate || getPreset(DEFAULT_PRESET_ID);
  }

  /** Kısa, okunur biçim etiketi (ör. "1080p MP4", "MP3 320K"). */
  function formatLabel(preset) {
    if (!preset) return "";
    if (preset.type === "audio") {
      const q = preset.quality === "0" ? "" : ` ${preset.quality}`;
      return `${preset.ext.toUpperCase()}${q}`;
    }
    return `${preset.label} ${preset.ext.toUpperCase()}`;
  }

  /**
   * Hatırlanan biçimi sayfaya uyarlar: müzik sayfalarında video biçimi seçiliyse varsayılan ses biçimine düşer.
   */
  function resolvePreset(media, presetId, config = null) {
    const remembered = PRESETS.find((p) => p.id === presetId);
    const isMusic = Boolean(media && (media.source === "spotify" || media.theme === "ytmusic"));
    if (remembered && !(isMusic && remembered.type === "video")) return remembered;
    return defaultPresetFor(media, config);
  }

  /** Kullanıcı tercihlerini güvenli biçimde normalleştirir (bozuk depolama verisine dayanıklı). */
  function normalizePrefs(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const presetId = PRESETS.some((p) => p.id === r.presetId) ? r.presetId : null;
    const side = r.side === "left" ? "left" : "right";
    const bottom = Number.isFinite(r.bottom) ? Math.round(r.bottom) : 28;
    return { presetId, side, bottom };
  }

  /** Dock'un alt kenar boşluğunu görünür alana sıkıştırır. */
  function clampBottom(bottom, viewportHeight, dockSize = 44, margin = 12) {
    const max = Math.max(margin, viewportHeight - dockSize - margin);
    return Math.min(max, Math.max(margin, Math.round(bottom)));
  }

  /**
   * Dock'un ekrandaki dikey konumuna göre panelin açılış yönünü (yukarı / aşağı),
   * sabitleme kenarını (`top` / `bottom`) ve azami panel yüksekliğini hesaplar.
   */
  function computeDockLayout(rawBottom, viewportHeight, dockSize = 48, margin = 12) {
    const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;
    const bottom = clampBottom(rawBottom, vh, dockSize, margin);
    const top = Math.max(margin, vh - bottom - dockSize);
    const gap = 8;
    const spaceAbove = Math.max(0, top - margin - gap);
    const spaceBelow = Math.max(0, bottom - margin - gap);
    const openDown = spaceBelow > spaceAbove;
    const available = openDown ? spaceBelow : spaceAbove;
    const maxPanelHeight = Math.max(180, Math.floor(available));
    return {
      bottom,
      top,
      openDown,
      anchorProp: openDown ? "top" : "bottom",
      anchorValue: openDown ? top : bottom,
      maxPanelHeight,
    };
  }

  /** Bırakma noktasına göre en yakın yan kenarı seçer. */
  function snapSide(clientX, viewportWidth) {
    return clientX < viewportWidth / 2 ? "left" : "right";
  }

  /** Dairesel ilerleme halkası için `stroke-dashoffset` değeri. */
  function ringOffset(percent, circumference) {
    const p = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
    return circumference * (1 - p / 100);
  }

  const ACTIVE_STATES = ["downloading", "queued", "paused"];

  /** Kuyruk özeti: halka ve rozet için tek bakışta bilgi. */
  function summarizeTasks(tasks) {
    const list = Array.isArray(tasks) ? tasks : [];
    const active = list.filter((t) => ACTIVE_STATES.includes(t.status));
    const downloading = active.filter((t) => t.status === "downloading");
    const avg = active.length
      ? active.reduce((sum, t) => sum + (Number.isFinite(t.percent) ? t.percent : 0), 0) / active.length
      : 0;
    return {
      active,
      activeCount: active.length,
      downloadingCount: downloading.length,
      percent: Math.round(avg),
      allPaused: active.length > 0 && downloading.length === 0 && active.every((t) => t.status === "paused"),
    };
  }

  /**
   * Sayfadaki bir küçük resim bağlantısını (YouTube) sepete uygun hedefe çevirir.
   * @returns {{url: string, key: string, id: string, kind: string} | null}
   */
  function thumbTarget(href) {
    if (!href || typeof href !== "string") return null;
    let u;
    try {
      u = new URL(href, "https://www.youtube.com");
    } catch {
      return null;
    }
    const host = u.hostname.toLowerCase();
    if (!(host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be")) return null;

    if (host === "youtu.be") {
      const id = u.pathname.replace(/^\/+/, "").split("/")[0];
      return id ? { id, kind: "video", url: `https://www.youtube.com/watch?v=${id}`, key: `youtube:video:${id}` } : null;
    }
    if (u.pathname === "/watch") {
      const id = u.searchParams.get("v");
      return id ? { id, kind: "video", url: `https://www.youtube.com/watch?v=${id}`, key: `youtube:video:${id}` } : null;
    }
    if (u.pathname.startsWith("/shorts/")) {
      const id = u.pathname.split("/")[2];
      return id ? { id, kind: "shorts", url: `https://www.youtube.com/shorts/${id}`, key: `youtube:shorts:${id}` } : null;
    }
    if (u.pathname === "/playlist") {
      const id = u.searchParams.get("list");
      return id ? { id, kind: "playlist", url: `https://www.youtube.com/playlist?list=${id}`, key: `youtube:playlist:${id}` } : null;
    }
    return null;
  }

  /** YouTube / YouTube Music `list=` kimliğinin sonsuz otomatik radyo karışımı olup olmadığını denetler. */
  function isAutoMixListId(listId) {
    const id = String(listId || "").trim();
    if (!id) return false;
    if (id.startsWith("RDCLAK") || id.startsWith("RDTMAK")) return false;
    return id.startsWith("RDAMVM") || id.startsWith("RDEM") || id === "RDMM" || id.startsWith("RD");
  }

  /** `"2:54"` veya `"1:02:15"` süre metnini saniyeye çevirir. */
  function parseDurationText(text) {
    const clean = String(text || "").trim();
    if (!clean || !/^\d{1,2}(:\d{2}){1,2}$/.test(clean)) return 0;
    const parts = clean.split(":").map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  /** Kısa deterministik FNV-1a özeti (protocol.js ile birebir uyumlu). */
  function hashText(text) {
    const s = String(text || "").trim().toLowerCase();
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  /** Spotify alt çubuğunda `/track/` bağlantısı yokken parçaya özel tutarlı URL ve kimlik üretir. */
  function buildSpotifyNowPlayingTarget(title, channel) {
    const cleanTitle = String(title || "").replace(/\s+/g, " ").trim();
    const cleanChannel = String(channel || "").replace(/\s+/g, " ").trim();
    if (!cleanTitle) return null;
    const query =
      cleanChannel && cleanChannel.toLowerCase() !== "spotify"
        ? `${cleanChannel} - ${cleanTitle}`
        : cleanTitle;
    return {
      id: `np_${hashText(query)}`,
      url: `https://open.spotify.com/search/${encodeURIComponent(query)}`,
    };
  }

  /** Spotify 40px/64px küçük kapak görselini 300px yüksek kaliteli kapağa yükseltir. */
  function upgradeSpotifyThumbnail(url) {
    const s = String(url || "").trim();
    if (!s) return "";
    return s.replace("ab67616d00004851", "ab67616d00001e02");
  }

  /** YouTube Music küçük alt çubuk kapağını (w60-h60) 300px yüksek kaliteli kapağa yükseltir. */
  function upgradeYtMusicThumb(url) {
    const s = String(url || "").trim();
    if (!s) return "";
    return s.replace(/=w\d+-h\d+-/i, "=w300-h300-");
  }

  /** Herhangi bir YouTube / YouTube Music bağlantısından parametre sırasından bağımsız 11 haneli video kimliğini çıkarır. */
  function extractVideoId(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    try {
      const u = new URL(s, "https://music.youtube.com");
      const v = u.searchParams.get("v");
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      if (u.hostname.toLowerCase() === "youtu.be") {
        const id = u.pathname.replace(/^\/+/, "").split("/")[0];
        if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return id;
      }
      const viMatch = u.pathname.match(/\/vi\/([A-Za-z0-9_-]{11})\//);
      if (viMatch) return viMatch[1];
    } catch {
      // URL ayrıştırılamadıysa regex yedeğine düş
    }
    const m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    return m ? m[1] : "";
  }

  /** Açık/koyu yüzey seçimi: Spotify ve YouTube Music her zaman koyu, YouTube sayfa temasını izler. */
  function isLightSurface(host, htmlHasDarkAttr) {
    const h = String(host || "").toLowerCase();
    if (h === "open.spotify.com" || h === "music.youtube.com") return false;
    if (h.endsWith("youtube.com")) return !htmlHasDarkAttr;
    return false;
  }

  // ========================
  // Çeviriler (Türkçe metinlerde uzun tire kullanılmaz)
  // ========================

  const DICT = {
    tr: {
      "dock.label": "CrabDL",
      "dock.quick": "Hemen indir",
      "dock.basket": "Sepete ekle",
      "dock.format": "Biçimi seç",
      "dock.open": "Dock'u aç",
      "dock.close": "Kapat",
      "dock.drag": "Sürükleyerek taşı",
      "state.online": "Bağlı",
      "state.pair": "Eşleştirme gerekli",
      "state.offline": "Uygulama kapalı",
      "panel.scope.single": "Bu video",
      "panel.scope.playlist": "Tüm liste",
      "panel.video": "Video",
      "panel.audio": "Ses",
      "panel.sponsorblock": "SponsorBlock",
      "panel.subtitles": "Altyazı",
      "panel.download": "İndir",
      "panel.downloadList": "Listeyi indir",
      "panel.analyze": "Uygulamada seç",
      "panel.basket": "Sepete ekle",
      "panel.active": "Etkin indirmeler",
      "panel.more": "+{n} daha",
      "panel.basketTitle": "Sepet",
      "panel.basketCount": "{n} öğe",
      "panel.basketDownload": "Hepsini indir",
      "panel.basketClear": "Temizle",
      "panel.noMedia": "Bu sayfada indirilebilir içerik yok.",
      "panel.pairTitle": "Masaüstü Ayarlar, Tarayıcı Köprüsü bölümünden kodu kopyalayıp yapıştırın.",
      "panel.pairPlaceholder": "crabdl-pair:{...} veya anahtar",
      "panel.pairButton": "Bağla",
      "panel.pairAutoTitle": "Tek tıkla bağlan. Uygulamada açılan pencerede kodu onaylayın, anahtar kopyalamak gerekmez.",
      "panel.pairAutoButton": "Uygulamaya bağlan",
      "panel.pairWait": "Uygulamadaki pencerede bu kodun aynısını görüp İzin ver deyin:",
      "task.pause": "Duraklat",
      "task.resume": "Devam et",
      "task.cancel": "İptal",
      "task.retry": "Tekrar dene",
      "task.reveal": "Klasörde göster",
      "task.done": "Tamamlandı",
      "task.paused": "Duraklatıldı",
      "task.error": "Hata",
      "task.queued": "Sırada",
      "thumb.add": "Sepete ekle",
      "thumb.added": "Sepette",
      "toast.queued": "Kuyruğa eklendi: {fmt}",
      "toast.failed": "İndirme başlatılamadı",
      "toast.basketAdded": "Sepete eklendi ({n})",
      "toast.basketExists": "Zaten sepette ({n})",
      "toast.basketSent": "{n} öğe kuyruğa eklendi",
      "toast.basketCleared": "Sepet temizlendi",
      "toast.opened": "Uygulamada açıldı",
      "toast.paired": "Masaüstü uygulamasıyla eşleşti",
      "toast.pairFailed": "Eşleştirme başarısız",
      "toast.pairDenied": "Eşleştirme reddedildi",
      "toast.pairExpired": "Eşleştirme süresi doldu, tekrar deneyin",
      "toast.actionFailed": "İşlem başarısız",
      "toast.unreachable": "Uygulamaya ulaşılamadı",
      "toast.noTracks": "Sayfada parça bulunamadı",
    },
    en: {
      "dock.label": "CrabDL",
      "dock.quick": "Download now",
      "dock.basket": "Add to basket",
      "dock.format": "Choose format",
      "dock.open": "Open dock",
      "dock.close": "Close",
      "dock.drag": "Drag to move",
      "state.online": "Connected",
      "state.pair": "Pairing needed",
      "state.offline": "App is closed",
      "panel.scope.single": "This video",
      "panel.scope.playlist": "Whole list",
      "panel.video": "Video",
      "panel.audio": "Audio",
      "panel.sponsorblock": "SponsorBlock",
      "panel.subtitles": "Subtitles",
      "panel.download": "Download",
      "panel.downloadList": "Download list",
      "panel.analyze": "Pick in app",
      "panel.basket": "Add to basket",
      "panel.active": "Active downloads",
      "panel.more": "+{n} more",
      "panel.basketTitle": "Basket",
      "panel.basketCount": "{n} items",
      "panel.basketDownload": "Download all",
      "panel.basketClear": "Clear",
      "panel.noMedia": "No downloadable content on this page.",
      "panel.pairTitle": "Copy the code from Desktop Settings, Browser Bridge and paste it here.",
      "panel.pairPlaceholder": "crabdl-pair:{...} or token",
      "panel.pairButton": "Connect",
      "panel.pairAutoTitle": "Connect in one click. Approve the code in the app window, no token to copy.",
      "panel.pairAutoButton": "Connect to the app",
      "panel.pairWait": "Check the app window shows this same code, then click Allow:",
      "task.pause": "Pause",
      "task.resume": "Resume",
      "task.cancel": "Cancel",
      "task.retry": "Retry",
      "task.reveal": "Show in folder",
      "task.done": "Done",
      "task.paused": "Paused",
      "task.error": "Error",
      "task.queued": "Queued",
      "thumb.add": "Add to basket",
      "thumb.added": "In basket",
      "toast.queued": "Queued: {fmt}",
      "toast.failed": "Could not start the download",
      "toast.basketAdded": "Added to basket ({n})",
      "toast.basketExists": "Already in basket ({n})",
      "toast.basketSent": "{n} items queued",
      "toast.basketCleared": "Basket cleared",
      "toast.opened": "Opened in the app",
      "toast.paired": "Paired with the desktop app",
      "toast.pairFailed": "Pairing failed",
      "toast.pairDenied": "Pairing was denied",
      "toast.pairExpired": "Pairing expired, try again",
      "toast.actionFailed": "Action failed",
      "toast.unreachable": "Could not reach the app",
      "toast.noTracks": "No tracks found on page",
    },
  };

  function t(lang, key, vars) {
    const table = DICT[lang] || DICT.tr;
    let text = table[key] ?? DICT.tr[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
    }
    return text;
  }

  globalThis.UPDWidgetCore = Object.freeze({
    PRESETS,
    DICT,
    mapConfigPresetId,
    getPreset,
    defaultPresetFor,
    resolvePreset,
    formatLabel,
    normalizePrefs,
    clampBottom,
    computeDockLayout,
    snapSide,
    ringOffset,
    summarizeTasks,
    thumbTarget,
    isAutoMixListId,
    parseDurationText,
    hashText,
    buildSpotifyNowPlayingTarget,
    upgradeSpotifyThumbnail,
    upgradeYtMusicThumb,
    extractVideoId,
    isLightSurface,
    t,
  });
})();
