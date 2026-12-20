(() => {
  "use strict";

  // Çift enjeksiyonu engelle
  if (window.__UPD_COMPANION_INJECTED__) return;
  window.__UPD_COMPANION_INJECTED__ = true;

  const Core = globalThis.UPDWidgetCore;
  if (!Core) return; // widget-core.js yüklenmediyse sessizce çık

  const PREFS_KEY = "upd_widget_prefs_v2";
  const DOCK_SIZE = 48;
  const MASCOT_URL = (() => {
    try {
      return chrome.runtime.getURL("icons/icon48.png");
    } catch {
      return "";
    }
  })();

  // ========================
  // Durum
  // ========================

  const state = {
    config: {
      port: 47821,
      token: "",
      language: "tr",
      showFloatingWidget: true,
      showThumbnailButtons: true,
      autoHideFullscreen: true,
      defaultPresetId: "video_1080_mp4",
      defaultAudioPresetId: "audio_320_mp3",
      sponsorblockOverride: null,
      subtitlesOverride: null,
    },
    prefs: { presetId: null, side: "right", bottom: 28 },
    media: null, // { source, theme, kind, id, url, playlistUrl, hasPlaylist, title, channel, thumbnail, duration }
    preset: Core.getPreset(null),
    panelOpen: false,
    scope: "single", // "single" | "playlist"
    sponsorblock: false,
    subtitles: false,
    bridgeOnline: false,
    bridgeAuthed: false,
    tasks: [],
    basket: [],
    toast: null, // { text, tone: "ok" | "err" | "info" }
    busy: false,
    dragging: false,
    pairing: null, // { code, status, expiresAt } anahtarsız eşleştirme sürerken
  };

  let hostEl = null;
  let shadow = null;
  let lastUrl = "";
  let lastHtml = "";
  let pendingRender = false;
  let statusTimer = null;
  let toastTimer = null;
  let pairWatch = null;
  let spotifyCachePath = "";
  const spotifyTrackCache = new Map(); // trackId -> { rowIndex, url, title, channel, thumbnail, duration }
  let spotifyScanTimer = null;
  let lastWatchedYtMusic = null; // { id, title } alt çubuk yedeği için son izlenen YT Music parçası
  const ytMusicTitleToId = new Map(); // title (lowercase) -> videoId (geri/ileri geçişlerde anında eşleşme)
  let emptyMediaStreak = 0; // Parça geçişi sırasındaki anlık boş okumalar dock'u gizlemesin
  let liveMediaSyncTimer = null;
  const observedLiveNodes = new Map(); // slot -> { node, observer }

  const L = (key, vars) => Core.t(state.config.language, key, vars);

  // ========================
  // Yardımcılar
  // ========================

  function sendMsg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(resp || { ok: false, error: "No response" });
          }
        });
      } catch (err) {
        resolve({ ok: false, error: String(err) });
      }
    });
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatDur(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "";
    const total = Math.floor(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;
  }

  function validImageSrc(el) {
    const src = el?.getAttribute?.("src")?.trim() || "";
    if (!src || src.startsWith("data:image/gif")) return "";
    return src;
  }

  function resetSpotifyCacheIfRouteChanged() {
    const path = location.pathname;
    if (path !== spotifyCachePath) {
      spotifyCachePath = path;
      spotifyTrackCache.clear();
    }
  }

  function getActiveYtMusicBrowse() {
    // Tam ekran oynatıcı (Sıradaki / Benzer) açıkken arkadaki gizli liste sayfası okunmaz
    if (document.querySelector("ytmusic-player-page[player-page-open]")) return null;
    const pages = document.querySelectorAll("ytmusic-browse-response");
    for (const page of pages) {
      const rect = page.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return page;
    }
    return null;
  }

  function getActiveYtMusicTrackRows(browse) {
    if (!browse) return [];
    const pageType = browse.getAttribute("page-type") || "";
    // 1. Oynatma listesi: YALNIZCA ytmusic-playlist-shelf-renderer (Öneriler ve Benzer hariç)
    const playlistShelf =
      browse.querySelector("#secondary ytmusic-playlist-shelf-renderer") ||
      browse.querySelector("ytmusic-playlist-shelf-renderer");
    if (pageType === "MUSIC_PAGE_TYPE_PLAYLIST" || playlistShelf) {
      return playlistShelf
        ? Array.from(playlistShelf.querySelectorAll("ytmusic-responsive-list-item-renderer"))
        : [];
    }
    // 2. Albüm: YALNIZCA is-album-detail-page ana albüm rafı (öneri karuseli hariç)
    const albumShelf =
      browse.querySelector("#secondary ytmusic-shelf-renderer[is-album-detail-page]") ||
      browse.querySelector("ytmusic-shelf-renderer[is-album-detail-page]");
    if (pageType === "MUSIC_PAGE_TYPE_ALBUM" || albumShelf) {
      return albumShelf
        ? Array.from(albumShelf.querySelectorAll("ytmusic-responsive-list-item-renderer"))
        : [];
    }
    return [];
  }

  function basketTrackCount(items = state.basket) {
    let total = 0;
    for (const item of items || []) {
      if (!item) continue;
      total += Array.isArray(item.tracks) && item.tracks.length > 0 ? item.tracks.length : 1;
    }
    return total;
  }

  function expandDockBasketItems(items) {
    const out = [];
    const seen = new Set();
    const push = (entry) => {
      if (!entry?.url || seen.has(entry.url)) return;
      seen.add(entry.url);
      out.push({
        url: entry.url,
        title: entry.title || "",
        channel: entry.channel || "",
        thumbnail: entry.thumbnail || "",
        duration: Number.isFinite(entry.duration) ? entry.duration : 0,
      });
    };
    for (const item of items || []) {
      if (Array.isArray(item.tracks) && item.tracks.length > 0) {
        for (const t of item.tracks) push(t);
      } else {
        push(item);
      }
    }
    return out;
  }

  function scanSpotifyTrackRows() {
    if (location.hostname.toLowerCase() !== "open.spotify.com") return;
    resetSpotifyCacheIfRouteChanged();
    const isPlaylist = /^\/(?:intl-[a-zA-Z-]+\/)?playlist\/[A-Za-z0-9]+/.test(location.pathname);
    const isAlbumOrLiked =
      /^\/(?:intl-[a-zA-Z-]+\/)?album\/[A-Za-z0-9]+/.test(location.pathname) ||
      /^\/(?:intl-[a-zA-Z-]+\/)?collection\/tracks\/?$/.test(location.pathname);
    if (!isPlaylist && !isAlbumOrLiked) {
      spotifyTrackCache.clear();
      return;
    }

    // Yalnızca aktif listenin ana tablosunu tara; Spotify'ın altındaki Önerilenler bölümünü alma
    const gridScope = isPlaylist
      ? document.querySelector('[data-testid="playlist-tracklist"]')
      : document.querySelector('main [role="grid"]');
    if (!gridScope) return;

    const fallbackCover = Core.upgradeSpotifyThumbnail(
      validImageSrc(document.querySelector('[data-testid="playlist-image"] img')) ||
        validImageSrc(document.querySelector('main img[src*="i.scdn.co"]')) ||
        validImageSrc(document.querySelector('main img[src*="mosaic.scdn.co"]'))
    );
    const fallbackArtist =
      document.querySelector('[data-testid="creator-link"]')?.textContent?.trim() ||
      document.querySelector('main a[href*="/artist/"]')?.textContent?.trim() ||
      "";

    const rows = gridScope.querySelectorAll('[data-testid="tracklist-row"]');
    for (const row of rows) {
      if (row.closest('[data-testid*="recommend"]')) continue;
      const link = row.querySelector('a[data-testid="internal-track-link"][href*="/track/"]');
      const href = link?.getAttribute("href") || "";
      const idMatch = href.match(/\/track\/([A-Za-z0-9]+)/);
      if (!idMatch) continue;
      const trackId = idMatch[1];

      const title = (
        link?.querySelector('div[data-encore-id="text"]')?.textContent ||
        link?.textContent ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (!title) continue;

      const artistEls = row.querySelectorAll(
        '[role="gridcell"][aria-colindex="2"] a[href*="/artist/"]'
      );
      const artists = [];
      const artistSeen = new Set();
      const sourceArtistEls =
        artistEls.length > 0 ? artistEls : row.querySelectorAll('a[href*="/artist/"]');
      for (const a of sourceArtistEls) {
        const name = (a.textContent || "").replace(/\s+/g, " ").trim();
        if (name && !artistSeen.has(name)) {
          artistSeen.add(name);
          artists.push(name);
        }
      }
      const channel = artists.join(", ") || fallbackArtist;

      const rowImg =
        validImageSrc(row.querySelector('[role="gridcell"][aria-colindex="2"] img')) ||
        validImageSrc(row.querySelector('img[src*="scdn.co"]'));
      const thumbnail = Core.upgradeSpotifyThumbnail(rowImg || fallbackCover);

      let duration = 0;
      const lastCell = row.querySelector('[role="gridcell"]:last-child');
      if (lastCell) {
        for (const el of lastCell.querySelectorAll('div[data-encore-id="text"], span')) {
          const parsedDur = Core.parseDurationText(el.textContent || "");
          if (parsedDur > 0) {
            duration = parsedDur;
            break;
          }
        }
      }

      const rowIndexRaw = Number(row.closest('[role="row"]')?.getAttribute("aria-rowindex"));
      const rowIndex =
        Number.isFinite(rowIndexRaw) && rowIndexRaw > 0
          ? rowIndexRaw
          : spotifyTrackCache.size + 2;

      const existing = spotifyTrackCache.get(trackId);
      spotifyTrackCache.set(trackId, {
        rowIndex: existing?.rowIndex || rowIndex,
        url: `https://open.spotify.com/track/${trackId}`,
        title,
        channel: channel || existing?.channel || "",
        thumbnail: thumbnail || existing?.thumbnail || "",
        duration: duration || existing?.duration || 0,
      });
    }
  }

  function scheduleSpotifyScan() {
    if (location.hostname.toLowerCase() !== "open.spotify.com") return;
    if (spotifyScanTimer) return;
    spotifyScanTimer = setTimeout(() => {
      spotifyScanTimer = null;
      scanSpotifyTrackRows();
    }, 180);
  }

  function getTotalTracksHint() {
    const host = location.hostname.toLowerCase();
    if (host === "open.spotify.com") {
      const grid =
        document.querySelector('[data-testid="playlist-tracklist"][aria-rowcount]') ||
        document.querySelector('main [role="grid"][aria-rowcount]');
      const raw = Number(grid?.getAttribute("aria-rowcount"));
      if (Number.isFinite(raw) && raw > 1) return raw - 1;
    }
    if (host === "music.youtube.com") {
      const browse = getActiveYtMusicBrowse();
      const subText =
        browse?.querySelector("ytmusic-responsive-header-renderer .second-subtitle")?.textContent ||
        "";
      const match = subText.match(/(\d[\d.,]*)\s*(?:şarkı|parça|songs?|tracks?|videos?)/i);
      if (match) {
        const count = Number(match[1].replace(/[.,]/g, ""));
        if (Number.isFinite(count) && count > 0) return count;
      }
    }
    return 0;
  }

  function readYtMusicPlayerDuration(bar) {
    const progressMax = Number(bar?.querySelector("#progress-bar")?.getAttribute("aria-valuemax"));
    if (Number.isFinite(progressMax) && progressMax > 0) return Math.round(progressMax);
    const timeInfo = bar?.querySelector(".time-info")?.textContent || "";
    const totalPart = timeInfo.split("/")[1];
    if (totalPart) {
      const parsed = Core.parseDurationText(totalPart);
      if (parsed > 0) return parsed;
    }
    const videoEl = document.querySelector("video");
    return videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0
      ? Math.round(videoEl.duration)
      : 0;
  }

  /**
   * YouTube Music Ana Sayfa / Keşfet / Kitaplık vb. sayfalarda alt oynatıcı çubuğunda
   * duraklatılmış (idle) veya çalan mevcut parçayı dinamik olarak algılar.
   */
  function detectYtMusicMiniPlayerMedia() {
    const bar = document.querySelector("ytmusic-player-bar");
    if (!bar) return null;
    const title = bar.querySelector(".title")?.textContent?.trim() || "";
    if (!title) return null;
    const titleKey = title.toLowerCase();

    // #movie_player a.ytp-title-link bağlantısı list=...&t=...&v=<ID> biçiminde her zaman DOM'dadır
    const linkCandidates = [
      document.querySelector("ytmusic-player #movie_player a.ytp-title-link")?.getAttribute("href"),
      document.querySelector("#movie_player a.ytp-title-link")?.getAttribute("href"),
      document.querySelector("#movie_player a.ytp-youtube-button")?.getAttribute("href"),
      document.querySelector('ytmusic-player a[href*="v="]')?.getAttribute("href"),
    ];
    let vid = "";
    for (const href of linkCandidates) {
      vid = Core.extractVideoId(href);
      if (vid) break;
    }

    // Parça geçişi sırasında başlık yenilenip #movie_player linki ~200ms eski ID'de kalabilir;
    // yanlış eski kimliği yeni şarkıya bağlamamak için bilinen başlık haritasını kontrol et
    if (
      vid &&
      lastWatchedYtMusic &&
      vid === lastWatchedYtMusic.id &&
      titleKey !== lastWatchedYtMusic.title.toLowerCase()
    ) {
      const cachedForNewTitle = ytMusicTitleToId.get(titleKey);
      if (cachedForNewTitle && cachedForNewTitle !== vid) {
        vid = cachedForNewTitle;
      } else {
        // Yeni parçanın gerçek video ID'si #movie_player'a henüz yansımadı: eski paneli koru
        return null;
      }
    }

    if (!vid) {
      vid =
        ytMusicTitleToId.get(titleKey) ||
        (lastWatchedYtMusic && lastWatchedYtMusic.title.toLowerCase() === titleKey
          ? lastWatchedYtMusic.id
          : "");
    }
    if (!vid) return null;

    const firstBylineLink = bar.querySelector(".byline a")?.textContent?.trim() || "";
    const rawByline = (bar.querySelector(".byline")?.textContent || "").split("•")[0].trim();
    const channel = firstBylineLink || rawByline || "YouTube Music";
    const barThumb = Core.upgradeYtMusicThumb(validImageSrc(bar.querySelector("img.image")));
    const duration = readYtMusicPlayerDuration(bar);

    lastWatchedYtMusic = { id: vid, title };
    ytMusicTitleToId.set(titleKey, vid);

    return {
      source: "youtube",
      theme: "ytmusic",
      kind: "video",
      id: vid,
      url: `https://music.youtube.com/watch?v=${vid}`,
      playlistUrl: null,
      hasPlaylist: false,
      title,
      channel,
      thumbnail: barThumb || `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
      duration,
      fromPlayerBar: true,
    };
  }

  function firstNonEmptyText(root, selectors) {
    if (!root) return "";
    for (const sel of selectors) {
      const nodes = root.querySelectorAll(sel);
      for (const el of nodes) {
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (txt) return txt;
      }
    }
    return "";
  }

  function readYoutubeWatchChannel(expectedVideoId) {
    const flexy = document.querySelector("ytd-watch-flexy, ytd-watch-grid");
    if (!flexy) return "";
    const flexyVid = flexy.getAttribute("video-id");
    // SPA geçişi sırasında ytd-watch-flexy henüz eski video-id'deyse eski kanal adını yeni videoya yazma
    if (expectedVideoId && flexyVid && flexyVid !== expectedVideoId) {
      return "";
    }
    const owner =
      flexy.querySelector("#above-the-fold #owner") ||
      flexy.querySelector("ytd-watch-metadata #owner") ||
      flexy.querySelector("ytd-video-owner-renderer");
    if (!owner) return "";
    return firstNonEmptyText(owner, [
      "#channel-name #text a",
      "#channel-name a",
      "#attributed-channel-name a",
      "ytd-channel-name yt-formatted-string#text",
      "#attributed-channel-name",
      'a[href^="/@"]',
      'a[href^="/channel/"]',
    ]);
  }

  function readYoutubeWatchTitle(expectedVideoId) {
    const flexy = document.querySelector("ytd-watch-flexy, ytd-watch-grid");
    if (!flexy) return "";
    const flexyVid = flexy.getAttribute("video-id");
    if (expectedVideoId && flexyVid && flexyVid !== expectedVideoId) {
      return "";
    }
    return firstNonEmptyText(flexy, [
      "#above-the-fold #title h1 yt-formatted-string",
      "#above-the-fold #title h1",
      "ytd-watch-metadata #title h1 yt-formatted-string",
      "ytd-watch-metadata #title h1",
    ]);
  }

  /**
   * Standart YouTube'da küçük oynatıcı (miniplayer) açıkken çalan/bekleyen videoyu algılar.
   */
  function detectYoutubeMiniPlayerMedia() {
    const mini = document.querySelector("ytd-miniplayer[active]");
    if (!mini) return null;
    const linkHref =
      mini.querySelector("#movie_player a.ytp-title-link")?.getAttribute("href") ||
      mini.querySelector('a[href*="v="]')?.getAttribute("href") ||
      "";
    const vid = Core.extractVideoId(linkHref);
    if (!vid) return null;
    const title =
      mini.querySelector(".title, yt-formatted-string.title")?.textContent?.trim() || vid;
    const channel =
      firstNonEmptyText(mini, [
        "#owner-name a",
        "#owner-name",
        "ytd-channel-name #text a",
        "ytd-channel-name a",
        ".channel-name",
      ]) || "YouTube";
    const videoEl = mini.querySelector("video") || document.querySelector("video");
    return {
      source: "youtube",
      theme: "youtube",
      kind: "video",
      id: vid,
      url: `https://www.youtube.com/watch?v=${vid}`,
      playlistUrl: null,
      hasPlaylist: false,
      title,
      channel,
      thumbnail: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
      duration: videoEl && Number.isFinite(videoEl.duration) ? Math.round(videoEl.duration) : 0,
      fromPlayerBar: true,
    };
  }

  /**
   * Spotify Ana Sayfa / Arama / Sanatçı vb. sayfalarda alt oynatıcı çubuğunda yüklü
   * (duraklatılmış/idle veya çalan) mevcut parçayı ilk açılışta ve her parça değişiminde algılar.
   */
  function detectSpotifyMiniPlayerMedia() {
    const bar = document.querySelector('[data-testid="now-playing-bar"]');
    const mediaMeta =
      typeof navigator !== "undefined" && navigator.mediaSession?.metadata
        ? navigator.mediaSession.metadata
        : null;

    const titleEl =
      bar?.querySelector('[data-testid="context-item-info-title"] a') ||
      bar?.querySelector('[data-testid="context-item-info-title"]') ||
      bar?.querySelector('a[data-testid="context-item-link"]');
    const domTitle = titleEl?.textContent?.trim() || "";
    const playBtn = bar?.querySelector('[data-testid="control-button-playpause"]');
    const playerEnabled = Boolean(playBtn && !playBtn.disabled);
    const title = domTitle || (playerEnabled ? mediaMeta?.title?.trim() || "" : "");
    if (!title) return null;

    const artistLinks = bar
      ? bar.querySelectorAll(
          'a[data-testid="context-item-info-artist"], [data-testid="context-item-info-subtitles"] a[href*="/artist/"], [data-testid="context-item-info-subtitles"] a'
        )
      : [];
    const artists = [];
    for (const a of artistLinks) {
      const name = a.textContent?.trim();
      if (name && !artists.includes(name)) artists.push(name);
    }
    const channel =
      artists.join(", ") ||
      (playerEnabled ? mediaMeta?.artist?.trim() || "" : "") ||
      "Spotify";

    // 1) Öncelik: gerçek /track/<id> bağlantısı (alt çubuk, sağ panel veya parça önbelleği)
    let trackId = "";
    const directHref = bar?.querySelector('a[href*="/track/"]')?.getAttribute("href") || "";
    const directMatch = directHref.match(/\/track\/([A-Za-z0-9]+)/);
    if (directMatch) {
      trackId = directMatch[1];
    }
    if (!trackId) {
      const titleLower = title.toLowerCase();
      // Sağdaki "Şimdi Çalınan" görünümünde başlığı eşleşen /track/ bağlantısı varsa al
      for (const a of document.querySelectorAll('aside a[href*="/track/"], [data-testid="NPV_Panel_OpenDiv"] a[href*="/track/"]')) {
        if ((a.textContent || "").trim().toLowerCase() === titleLower) {
          const m = (a.getAttribute("href") || "").match(/\/track\/([A-Za-z0-9]+)/);
          if (m) {
            trackId = m[1];
            break;
          }
        }
      }
      // Daha önce taranmış Spotify liste önbelleğinde aynı başlık+sanatçı varsa doğrudan gerçek kimliği kullan
      if (!trackId) {
        for (const [tid, item] of spotifyTrackCache.entries()) {
          if (item.title.toLowerCase() === titleLower) {
            trackId = tid;
            break;
          }
        }
      }
    }

    // 2) Alt çubuk yalnızca /album/ bağlıyorsa (Spotify ana sayfada standart davranış),
    // parçaya özel deterministik arama URL'si üret; masaüstü 2 geçişli akıllı eşleştiriciyle indirir
    const fallbackTarget = Core.buildSpotifyNowPlayingTarget(title, channel);
    const id = trackId || fallbackTarget?.id || "";
    const url = trackId ? `https://open.spotify.com/track/${trackId}` : fallbackTarget?.url || "";
    if (!id || !url) return null;

    const mediaArt =
      mediaMeta?.artwork && mediaMeta.artwork.length > 0
        ? mediaMeta.artwork[mediaMeta.artwork.length - 1]?.src || ""
        : "";
    const thumb = Core.upgradeSpotifyThumbnail(
      validImageSrc(bar?.querySelector('[data-testid="cover-art-image"]')) ||
        validImageSrc(bar?.querySelector('img[src*="scdn.co"]')) ||
        mediaArt
    );

    let duration = Core.parseDurationText(
      bar?.querySelector('[data-testid="playback-duration"]')?.textContent?.trim() || ""
    );
    if (!duration && bar) {
      const rangeMax = Number(
        bar.querySelector('[data-testid="playback-progressbar"] input[type="range"]')?.getAttribute("max")
      );
      if (Number.isFinite(rangeMax) && rangeMax > 0) {
        duration = rangeMax > 36000 ? Math.round(rangeMax / 1000) : Math.round(rangeMax);
      }
    }

    return {
      source: "spotify",
      theme: "spotify",
      kind: "track",
      id,
      url,
      playlistUrl: null,
      hasPlaylist: false,
      title,
      channel,
      thumbnail: thumb,
      duration,
      fromPlayerBar: true,
    };
  }

  function detectCurrentPageMedia() {
    const href = window.location.href;
    let parsed;
    try {
      parsed = new URL(href);
    } catch {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname;

    // YouTube / YouTube Music
    if (host.includes("youtube.com")) {
      const isMusic = host === "music.youtube.com";
      const baseOrigin = isMusic ? "https://music.youtube.com" : "https://www.youtube.com";
      const v = parsed.searchParams.get("v");
      const list = parsed.searchParams.get("list");

      if (pathname.startsWith("/watch") && (v || list)) {
        const videoEl = document.querySelector("video");
        const musicBar = isMusic ? document.querySelector("ytmusic-player-bar") : null;
        const domTitle = isMusic
          ? musicBar?.querySelector(".title")?.textContent?.trim() || ""
          : readYoutubeWatchTitle(v);
        const domChannel = isMusic
          ? musicBar?.querySelector(".byline a")?.textContent?.trim() ||
            (musicBar?.querySelector(".byline")?.textContent || "").split("•")[0].trim()
          : readYoutubeWatchChannel(v);

        const rawTitle =
          domTitle ||
          document.title.replace(/\s*-\s*YouTube(\s*Music)?$/i, "").trim() ||
          v ||
          list;

        // Sonsuz YouTube Music radyo karışımlarını (RDAMVM..., RDEM..., RDMM) oynatma listesi sayma
        const realList = Boolean(list && !Core.isAutoMixListId(list));
        let duration = videoEl && Number.isFinite(videoEl.duration) ? Math.round(videoEl.duration) : 0;
        if (isMusic) {
          if (!duration) duration = readYtMusicPlayerDuration(musicBar);
          if (v && rawTitle) {
            lastWatchedYtMusic = { id: v, title: rawTitle };
            ytMusicTitleToId.set(rawTitle.toLowerCase(), v);
          }
        }
        const playerThumb = isMusic
          ? Core.upgradeYtMusicThumb(validImageSrc(musicBar?.querySelector("img.image")))
          : "";

        return {
          source: "youtube",
          theme: isMusic ? "ytmusic" : "youtube",
          kind: v ? "video" : "playlist",
          id: v || list,
          url: v
            ? `${baseOrigin}/watch?v=${v}`
            : `${baseOrigin}/playlist?list=${list}`,
          playlistUrl: realList ? `${baseOrigin}/playlist?list=${list}` : null,
          hasPlaylist: Boolean(realList && v),
          title: rawTitle,
          channel: domChannel || (isMusic ? "YouTube Music" : "YouTube"),
          thumbnail: playerThumb || (v ? `https://i.ytimg.com/vi/${v}/mqdefault.jpg` : ""),
          duration,
        };
      }

      // YouTube Music'te tam ekran oynatıcı açıkken (URL henüz /watch olmasa bile) çalan parçayı göster
      if (isMusic && document.querySelector("ytmusic-player-page[player-page-open]")) {
        const playerMedia = detectYtMusicMiniPlayerMedia();
        if (playerMedia) return playerMedia;
      }

      if (pathname.startsWith("/shorts/")) {
        const id = pathname.split("/")[2];
        if (!id) return null;
        // 2026 YouTube Shorts tek bir ytd-reel-video-renderer#reel-video-renderer düğümünü yerinde geri dönüştürür;
        // asla global document'a düşme (aksi halde gizli Watch/Ana Sayfa kanal adı sabit kalır)
        const activeReel =
          document.querySelector("ytd-shorts ytd-reel-video-renderer#reel-video-renderer") ||
          document.querySelector("ytd-shorts ytd-reel-video-renderer[is-active]") ||
          document.querySelector("ytd-shorts ytd-reel-video-renderer");
        const reelTitle = firstNonEmptyText(activeReel, [
          "yt-shorts-video-title-view-model h1",
          "h1.ytShortsVideoTitleViewModelShortsVideoTitle",
          "yt-shorts-video-title-view-model",
          "h2.title",
        ]);
        const reelChannel = firstNonEmptyText(activeReel, [
          "yt-reel-channel-bar-view-model .ytReelChannelBarViewModelChannelName a",
          "yt-reel-channel-bar-view-model a",
          ".ytReelChannelBarViewModelChannelName",
          "ytd-channel-name #text a",
          'a[href^="/@"]',
          'a[href^="/channel/"]',
        ]);
        return {
          source: "youtube",
          theme: "youtube",
          kind: "shorts",
          id,
          url: `https://www.youtube.com/shorts/${id}`,
          playlistUrl: null,
          hasPlaylist: false,
          title:
            reelTitle ||
            document.title.replace(/\s*-\s*YouTube$/i, "").trim() ||
            `Shorts ${id}`,
          channel: reelChannel || "YouTube Shorts",
          thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
          duration: 0,
        };
      }

      const browseId = isMusic && pathname.startsWith("/browse/") ? pathname.split("/")[2] : "";
      const isMusicBrowseCollection =
        Boolean(browseId) && (browseId.startsWith("MPREb_") || browseId.startsWith("VL"));

      if ((pathname.startsWith("/playlist") && list) || isMusicBrowseCollection) {
        const collectionId = list || browseId;
        const isAlbum =
          collectionId.startsWith("OLAK5uy_") || collectionId.startsWith("MPREb_");
        const canonicalUrl = list
          ? `${baseOrigin}/playlist?list=${list}`
          : `https://music.youtube.com/browse/${browseId}`;

        const browseScope = isMusic ? getActiveYtMusicBrowse() || document : document;
        const titleEl =
          browseScope.querySelector("ytmusic-responsive-header-renderer h1 yt-formatted-string.title") ||
          browseScope.querySelector("ytmusic-responsive-header-renderer h1") ||
          document.querySelector("yt-dynamic-sizing-formatted-string#text") ||
          document.querySelector("yt-page-header-view-model h1") ||
          document.querySelector("h1#title") ||
          browseScope.querySelector("ytmusic-detail-header-renderer h2");
        const ownerEl =
          browseScope.querySelector("ytmusic-responsive-header-renderer .strapline-text") ||
          document.querySelector("ytd-playlist-header-renderer #owner-text a") ||
          document.querySelector("yt-page-header-view-model a[href*='/@']") ||
          browseScope.querySelector("ytmusic-detail-header-renderer .subtitle a");
        const firstTrackRow = isMusic ? getActiveYtMusicTrackRows(browseScope)[0] : null;
        const firstVideoHref =
          firstTrackRow?.querySelector("a[href*='watch?v=']")?.getAttribute("href") ||
          document
            .querySelector(
              "ytd-browse[role='main'] ytd-playlist-video-renderer a#thumbnail[href*='v='], ytd-playlist-video-renderer a#video-title[href*='v=']"
            )
            ?.getAttribute("href") ||
          "";
        const firstVidMatch = firstVideoHref.match(/[?&]v=([A-Za-z0-9_-]{11})/);
        const headerImg =
          validImageSrc(
            browseScope.querySelector(
              "ytmusic-responsive-header-renderer > ytmusic-thumbnail-renderer.thumbnail img#img"
            )
          ) ||
          validImageSrc(document.querySelector("yt-page-header-view-model img[src*='ytimg']")) ||
          validImageSrc(document.querySelector("ytd-playlist-header-renderer img[src*='ytimg']")) ||
          validImageSrc(browseScope.querySelector("ytmusic-detail-header-renderer img[src*='http']")) ||
          validImageSrc(document.querySelector("ytd-browse[role='main'] ytd-playlist-video-renderer img[src*='ytimg']")) ||
          document.querySelector('meta[property="og:image"]')?.getAttribute("content") ||
          (firstVidMatch ? `https://i.ytimg.com/vi/${firstVidMatch[1]}/mqdefault.jpg` : "");
        return {
          source: "youtube",
          theme: isMusic ? "ytmusic" : "youtube",
          kind: isAlbum ? "album" : "playlist",
          id: collectionId,
          url: canonicalUrl,
          playlistUrl: canonicalUrl,
          hasPlaylist: false,
          title:
            titleEl?.textContent?.trim() ||
            document.title.replace(/\s*-\s*YouTube(\s*Music)?$/i, "").trim() ||
            (isAlbum ? "YouTube Music Albüm" : "YouTube Playlist"),
          channel: ownerEl?.textContent?.trim() || (isMusic ? "YouTube Music" : "Oynatma Listesi"),
          thumbnail: headerImg || "",
          duration: 0,
        };
      }

      // Ana sayfa / Keşfet / Kitaplık / Arama gibi sayfalarda alt çubukta bekleyen (idle) veya çalan parça varsa onu göster
      if (isMusic) {
        const mini = detectYtMusicMiniPlayerMedia();
        if (mini) return mini;
      } else {
        const mini = detectYoutubeMiniPlayerMedia();
        if (mini) return mini;
      }
    }

    // Spotify (Beğenilen Şarkılar + track/album/playlist)
    if (host === "open.spotify.com") {
      if (/^\/(?:intl-[a-zA-Z-]+\/)?collection\/tracks\/?$/.test(pathname)) {
        const titleEl = document.querySelector("main h1");
        const coverImg =
          validImageSrc(document.querySelector('main img[src*="liked-songs"]')) ||
          validImageSrc(document.querySelector('main img[src*="scdn.co"]'));
        return {
          source: "spotify",
          theme: "spotify",
          kind: "collection",
          id: "liked",
          url: "https://open.spotify.com/collection/tracks",
          playlistUrl: "https://open.spotify.com/collection/tracks",
          hasPlaylist: false,
          title: titleEl?.textContent?.trim() || "Beğenilen Şarkılar",
          channel: "Spotify",
          thumbnail: Core.upgradeSpotifyThumbnail(coverImg),
          duration: 0,
        };
      }

      const m = pathname.match(/^\/(?:intl-[a-zA-Z-]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/);
      if (m) {
        const kind = m[1];
        const id = m[2];
        const titleEl =
          document.querySelector('[data-testid="entityTitle"] h1') ||
          document.querySelector("main h1") ||
          document.querySelector("h1");
        const domImg =
          validImageSrc(document.querySelector('[data-testid="playlist-image"] img')) ||
          validImageSrc(document.querySelector('main img[src*="i.scdn.co"]')) ||
          validImageSrc(document.querySelector('main img[src*="mosaic.scdn.co"]')) ||
          document.querySelector('meta[property="og:image"]')?.getAttribute("content") ||
          "";
        const artistEl =
          document.querySelector('[data-testid="creator-link"]') ||
          document.querySelector('main a[href*="/artist/"]');
        const cleanDocTitle = document.title
          .replace(/\s*\|\s*Spotify$/i, "")
          .replace(/\s*-\s*(song|playlist|album).*$/i, "")
          .trim();

        return {
          source: "spotify",
          theme: "spotify",
          kind,
          id,
          url: `https://open.spotify.com/${kind}/${id}`,
          playlistUrl: kind === "playlist" || kind === "album" ? `https://open.spotify.com/${kind}/${id}` : null,
          hasPlaylist: false,
          title: titleEl?.textContent?.trim() || cleanDocTitle || `Spotify ${kind}`,
          channel: artistEl?.textContent?.trim() || "Spotify",
          thumbnail: Core.upgradeSpotifyThumbnail(domImg),
          duration: 0,
        };
      }

      const miniSp = detectSpotifyMiniPlayerMedia();
      if (miniSp) return miniSp;
    }

    return null;
  }

  /**
   * YALNIZCA aktif açık olan liste/albümün kendi parçalarını toplar.
   * Öneriler, Sıradaki (queue), Benzer sekmesi ve arka plandaki gizli görünümler kesinlikle dışlanır.
   */
  function collectPlaylistItemsFromDom() {
    const items = [];
    const seen = new Set();
    const host = location.hostname.toLowerCase();
    const pathname = location.pathname;

    if (host === "music.youtube.com") {
      // Tekli parça (/watch) veya tam ekran oynatıcı açıkken arka plandaki liste ya da queue/Benzer alınmaz
      if (pathname.startsWith("/watch")) return [];
      const browse = getActiveYtMusicBrowse();
      if (!browse) return [];

      const headerCover = validImageSrc(
        browse.querySelector(
          "ytmusic-responsive-header-renderer > ytmusic-thumbnail-renderer.thumbnail img#img"
        )
      );
      const headerArtist =
        browse.querySelector("ytmusic-responsive-header-renderer .strapline-text")?.textContent?.trim() ||
        "";

      const rows = getActiveYtMusicTrackRows(browse);
      for (const row of rows) {
        if (items.length >= 250) break;
        const a = row.querySelector(
          '.title-column yt-formatted-string.title a[href*="watch?v="], a[href*="watch?v="]'
        );
        if (!a) continue;
        const href = a.getAttribute("href") || "";
        const vidMatch = href.match(/[?&]v=([A-Za-z0-9_-]{11})/);
        if (!vidMatch) continue;
        const vid = vidMatch[1];
        if (seen.has(vid)) continue;
        seen.add(vid);

        const title =
          a.textContent?.trim() ||
          row.querySelector(".title-column yt-formatted-string.title")?.textContent?.trim() ||
          vid;

        const artistLinks = row.querySelectorAll(
          ".secondary-flex-columns .flex-column:first-child yt-formatted-string a"
        );
        const artistParts = [];
        for (const link of artistLinks) {
          const txt = (link.textContent || "").trim();
          if (txt && !artistParts.includes(txt)) artistParts.push(txt);
        }
        let channel = artistParts.join(", ");
        if (!channel) {
          const fallbackText =
            row
              .querySelector(".secondary-flex-columns .flex-column:first-child yt-formatted-string")
              ?.textContent?.trim() || "";
          if (fallbackText && !/^\d[\d.,\s]*(Mn|B|K|M)?\s*(dinleme|plays?|views?)/i.test(fallbackText)) {
            channel = fallbackText;
          } else {
            channel = headerArtist;
          }
        }

        const durText =
          row.querySelector(".fixed-columns yt-formatted-string.fixed-column")?.textContent?.trim() ||
          "";
        const duration = Core.parseDurationText(durText);

        const rowThumb = validImageSrc(
          row.querySelector("ytmusic-thumbnail-renderer.thumbnail img#img")
        );
        const thumbnail =
          rowThumb || headerCover || `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`;

        items.push({
          url: `https://music.youtube.com/watch?v=${vid}`,
          title,
          channel,
          thumbnail,
          duration,
        });
      }
      return items;
    }

    if (host.includes("youtube.com")) {
      let rows = [];
      if (pathname.startsWith("/playlist")) {
        rows = Array.from(
          document.querySelectorAll(
            'ytd-browse[role="main"] ytd-playlist-video-renderer, ytd-playlist-video-list-renderer ytd-playlist-video-renderer'
          )
        ).filter((el) => el.offsetParent !== null);
      } else if (pathname.startsWith("/watch")) {
        const listParam = new URLSearchParams(location.search).get("list");
        if (listParam && !Core.isAutoMixListId(listParam)) {
          rows = Array.from(
            document.querySelectorAll(
              "ytd-watch-flexy ytd-playlist-panel-renderer#playlist ytd-playlist-panel-video-renderer"
            )
          ).filter((el) => el.offsetParent !== null);
        }
      }
      for (const row of rows) {
        if (items.length >= 200) break;
        const a = row.querySelector("a#video-title[href], a#wc-endpoint[href], a[href*='watch?v=']");
        if (!a) continue;
        const target = Core.thumbTarget(a.getAttribute("href"));
        if (!target || seen.has(target.key)) continue;
        seen.add(target.key);
        const title =
          row.querySelector("#video-title")?.textContent?.trim() ||
          a.getAttribute("title")?.trim() ||
          a.textContent?.trim() ||
          target.id;
        const channel =
          row.querySelector("ytd-channel-name a, #byline-container a, #channel-name")?.textContent?.trim() ||
          "";
        const durText =
          row.querySelector("ytd-thumbnail-overlay-time-status-renderer #text, .badge-shape-wiz__text")?.textContent?.trim() ||
          "";
        items.push({
          url: target.url,
          title,
          channel,
          thumbnail: `https://i.ytimg.com/vi/${target.id}/mqdefault.jpg`,
          duration: Core.parseDurationText(durText),
        });
      }
      return items;
    }

    if (host === "open.spotify.com") {
      scanSpotifyTrackRows();
      return Array.from(spotifyTrackCache.values())
        .sort((a, b) => a.rowIndex - b.rowIndex)
        .map(({ url, title, channel, thumbnail, duration }) => ({
          url,
          title,
          channel,
          thumbnail,
          duration,
        }));
    }

    return items;
  }

  function targetUrl() {
    if (!state.media) return "";
    return state.scope === "playlist" && state.media.playlistUrl ? state.media.playlistUrl : state.media.url;
  }

  function getActiveTaskForCurrentPage() {
    if (!state.media) return null;
    return (
      state.tasks.find(
        (t) => t.id.startsWith(`${state.media.id}_`) || t.id.startsWith(`sp_${state.media.id}_`)
      ) || null
    );
  }

  function showToast(text, tone = "info") {
    state.toast = { text, tone };
    render();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = null;
      render();
    }, 3000);
  }

  // Anahtarsız eşleştirme: servis worker onayı arka planda yoklar, burada yalnızca durum okunur.
  function startPairWatch() {
    if (pairWatch) return;
    pairWatch = setInterval(async () => {
      const res = await sendMsg({ type: "PAIR_STATE" });
      const st = res?.ok ? res.data : null;
      if (st && st.status === "pending") {
        state.pairing = st;
        render();
        return;
      }
      clearInterval(pairWatch);
      pairWatch = null;
      state.pairing = null;
      sendMsg({ type: "PAIR_CANCEL" });
      if (st?.status === "approved") {
        showToast(L("toast.paired"), "ok");
        pollStatus();
      } else if (st?.status === "denied") {
        showToast(L("toast.pairDenied"), "err");
      } else {
        showToast(L("toast.pairExpired"), "err");
      }
    }, 1000);
  }

  function savePrefs() {
    try {
      chrome.storage.local.set({ [PREFS_KEY]: state.prefs }).catch(() => {});
    } catch {
      // Eklenti yeniden yüklenmiş olabilir; sessizce geç
    }
  }

  // ========================
  // Simgeler (satır içi SVG, tek renk)
  // ========================

  const ICON = {
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    bolt: '<path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    play: '<path d="M7 4.5v15l12.5-7.5z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    app: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
    chevron: '<path d="m6 15 6-6 6 6"/>',
  };

  function icon(name, size = 16, extra = "") {
    const filled = name === "bolt" || name === "play" || name === "pause";
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}" stroke="${
      filled ? "none" : "currentColor"
    }" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICON[name]}</svg>`;
  }

  // ========================
  // Stiller (Shadow DOM içinde tam izole)
  // ========================

  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      z-index: 2147483645;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    * { box-sizing: border-box; }
    button { font: inherit; color: inherit; }

    .wrap {
      --accent: #3b82f6;
      --on-accent: #ffffff;
      --bg: rgba(20, 20, 26, 0.84);
      --solid: #17171d;
      --fg: #f5f5f7;
      --muted: rgba(245, 245, 247, 0.62);
      --line: rgba(255, 255, 255, 0.1);
      --chip: rgba(255, 255, 255, 0.07);
      --chip-hover: rgba(255, 255, 255, 0.14);
      --shadow: 0 10px 30px rgba(0, 0, 0, 0.42);
      position: fixed;
      display: flex;
      flex-direction: column;
      gap: 8px;
      color: var(--fg);
      user-select: none;
    }
    .wrap.flip { flex-direction: column-reverse; }
    .wrap.side-right { right: clamp(8px, 1.5vw, 16px); align-items: flex-end; }
    .wrap.side-left { left: clamp(8px, 1.5vw, 16px); align-items: flex-start; }

    .wrap.light {
      --bg: rgba(255, 255, 255, 0.88);
      --solid: #ffffff;
      --fg: #18181b;
      --muted: rgba(24, 24, 27, 0.62);
      --line: rgba(0, 0, 0, 0.1);
      --chip: rgba(0, 0, 0, 0.055);
      --chip-hover: rgba(0, 0, 0, 0.11);
      --shadow: 0 10px 30px rgba(0, 0, 0, 0.16);
    }
    .wrap.theme-youtube { --accent: #f03040; }
    .wrap.theme-ytmusic { --accent: #ff4e6a; }
    .wrap.theme-spotify { --accent: #1db954; --on-accent: #052e14; }

    /* === Dock: modern saten kapsül (kırpılmasız rozet & CrabDL maskotu) === */
    .dock {
      display: flex;
      align-items: center;
      height: ${DOCK_SIZE}px;
      max-width: calc(100vw - 16px);
      padding: 0 3px;
      border-radius: 999px;
      background: var(--bg);
      backdrop-filter: blur(20px) saturate(165%);
      -webkit-backdrop-filter: blur(20px) saturate(165%);
      border: 1px solid var(--line);
      box-shadow: var(--shadow), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      opacity: 0.92;
      transition: opacity 0.18s ease, box-shadow 0.2s ease, border-color 0.2s ease;
    }
    .side-left .dock { flex-direction: row-reverse; }
    .dock:hover, .dock:has(:focus-visible), .dock.open, .dock.live {
      opacity: 1;
      border-color: color-mix(in srgb, var(--accent) 42%, var(--line));
    }
    .wrap.dragging .dock { opacity: 1; cursor: grabbing; }

    .orb {
      position: relative;
      width: ${DOCK_SIZE - 6}px;
      height: ${DOCK_SIZE - 6}px;
      flex: none;
      display: grid;
      place-items: center;
      border: 0;
      border-radius: 50%;
      background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 72%);
      color: var(--accent);
      cursor: grab;
      touch-action: none;
      transition: transform 0.16s ease, background 0.16s ease;
    }
    .orb:hover { transform: scale(1.05); }
    .orb-mascot {
      width: 26px;
      height: 26px;
      object-fit: contain;
      pointer-events: none;
      filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.35));
    }
    .orb:focus-visible, .btn:focus-visible, .basket-btn:focus-visible, .chip:focus-visible, .cta:focus-visible, .sec:focus-visible, .mini:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .ring { position: absolute; inset: -1px; transform: rotate(-90deg); }
    .ring circle { fill: none; stroke-width: 2.5; }
    .ring .track { stroke: var(--line); }
    .ring .prog { stroke: var(--accent); stroke-linecap: round; transition: stroke-dashoffset 0.3s ease; }
    .ring.spin { animation: updSpin 1.1s linear infinite; }
    .ring.spin .prog { stroke-dasharray: 34 200; }
    @keyframes updSpin { to { transform: rotate(270deg); } }

    .dot {
      position: absolute;
      bottom: 3px;
      right: 3px;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      border: 2px solid var(--solid);
      background: #71717a;
    }
    .dot.online { background: #22c55e; box-shadow: 0 0 6px rgba(34, 197, 94, 0.65); }
    .dot.warn { background: #f59e0b; }
    .dot.err { background: #ef4444; }
    .count {
      position: absolute;
      top: 1px;
      right: 1px;
      min-width: 15px;
      height: 15px;
      padding: 0 3px;
      border-radius: 8px;
      background: var(--accent);
      color: var(--on-accent);
      font-size: 9.5px;
      font-weight: 800;
      line-height: 15px;
      text-align: center;
      box-shadow: 0 0 0 2px var(--solid);
    }

    /* Hover ile açılan işlem çubuğu */
    .bar {
      display: flex;
      align-items: center;
      gap: 6px;
      max-width: 0;
      padding: 0;
      overflow: hidden;
      opacity: 0;
      white-space: nowrap;
      transition: max-width 0.24s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.16s ease, padding 0.24s ease;
    }
    .dock:hover .bar, .dock:has(:focus-visible) .bar, .dock.open .bar {
      max-width: min(340px, calc(100vw - 74px));
      opacity: 1;
      padding: 0 6px 0 6px;
    }
    .wrap.dragging .bar, .wrap.dragging .panel { display: none; }

    .btn {
      position: relative;
      width: 32px;
      height: 32px;
      flex: none;
      display: grid;
      place-items: center;
      border: 0;
      border-radius: 50%;
      background: var(--chip);
      color: var(--fg);
      cursor: pointer;
      transition: background 0.15s ease, transform 0.15s ease;
    }
    .btn:hover { background: var(--chip-hover); transform: scale(1.06); }
    .btn.primary {
      background: var(--accent);
      color: var(--on-accent);
      box-shadow: 0 3px 10px color-mix(in srgb, var(--accent) 45%, transparent);
    }
    .btn.primary:hover { filter: brightness(1.08); background: var(--accent); }
    .btn:disabled { opacity: 0.5; cursor: default; transform: none; }

    /* Sepet kapsül düğmesi: sayaç asla kırpılmaz, içeride temiz rozet olarak oturur */
    .basket-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 32px;
      padding: 0 9px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--chip);
      color: var(--fg);
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
    }
    .basket-btn:hover { background: var(--chip-hover); border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); }
    .basket-btn.in { border-color: rgba(34, 197, 94, 0.5); color: #86efac; }
    .basket-btn .bcount {
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 999px;
      background: var(--accent);
      color: var(--on-accent);
      font-size: 10.5px;
      font-weight: 800;
      line-height: 18px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }

    .fmt {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 32px;
      padding: 0 11px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--chip);
      color: var(--fg);
      font-size: 12px;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .fmt:hover { background: var(--chip-hover); }
    .fmt svg { opacity: 0.65; transition: transform 0.18s ease; }
    .dock.open .fmt svg { transform: rotate(180deg); }
    .wrap.flip .fmt svg { transform: rotate(180deg); }
    .wrap.flip .dock.open .fmt svg { transform: rotate(0deg); }

    /* === Açılır panel (dinamik yön + görünür alan içine sığma) === */
    .panel {
      width: min(304px, calc(100vw - 24px));
      max-height: var(--panel-max-h, calc(100vh - 88px));
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      padding: 12px;
      border-radius: 18px;
      background: var(--bg);
      backdrop-filter: blur(22px) saturate(170%);
      -webkit-backdrop-filter: blur(22px) saturate(170%);
      border: 1px solid var(--line);
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      gap: 10px;
      transform-origin: bottom right;
      animation: updPop 0.18s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .panel::-webkit-scrollbar { width: 4px; }
    .panel::-webkit-scrollbar-thumb { background: var(--line); border-radius: 999px; }
    .flip .panel { transform-origin: top right; animation-name: updPopDown; }
    .side-left .panel { transform-origin: bottom left; }
    .side-left.flip .panel { transform-origin: top left; }
    @keyframes updPop { from { opacity: 0; transform: translateY(6px) scale(0.97); } to { opacity: 1; transform: none; } }
    @keyframes updPopDown { from { opacity: 0; transform: translateY(-6px) scale(0.97); } to { opacity: 1; transform: none; } }

    .head { display: flex; align-items: center; gap: 10px; }
    .thumb {
      width: 52px;
      height: 34px;
      flex: none;
      border-radius: 7px;
      object-fit: cover;
      background: var(--chip);
    }
    .thumb.ph { display: grid; place-items: center; color: var(--accent); }
    .meta { min-width: 0; flex: 1; }
    .title { font-size: 13px; font-weight: 650; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sub { margin-top: 2px; font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .x { width: 26px; height: 26px; flex: none; display: grid; place-items: center; border: 0; border-radius: 8px; background: transparent; color: var(--muted); cursor: pointer; }
    .x:hover { background: var(--chip); color: var(--fg); }
    .empty { font-size: 12px; color: var(--muted); padding: 4px 2px; }

    .seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; padding: 3px; border-radius: 10px; background: var(--chip); }
    .seg button { border: 0; border-radius: 7px; padding: 6px 8px; font-size: 11.5px; font-weight: 600; background: transparent; color: var(--muted); cursor: pointer; transition: background 0.15s ease, color 0.15s ease; }
    .seg button:hover { color: var(--fg); }
    .seg button.on { background: var(--solid); color: var(--fg); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18); }

    .presets { display: flex; align-items: center; gap: 4px; }
    .presets .sep { width: 1px; height: 18px; margin: 0 3px; background: var(--line); flex: none; }
    .chip { flex: 1; padding: 7px 0; border: 1px solid transparent; border-radius: 9px; background: var(--chip); font-size: 11.5px; font-weight: 650; text-align: center; cursor: pointer; transition: background 0.15s ease, border-color 0.15s ease; }
    .chip:hover { background: var(--chip-hover); }
    .chip.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }

    .opts { display: flex; gap: 6px; }
    .opt { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 1px solid var(--line); border-radius: 999px; background: transparent; font-size: 11px; font-weight: 600; color: var(--muted); cursor: pointer; }
    .opt::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--line); }
    .opt.on { color: var(--fg); border-color: var(--accent); }
    .opt.on::before { background: var(--accent); }

    .cta { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; padding: 10px 12px; border: 0; border-radius: 12px; background: var(--accent); color: var(--on-accent); font-size: 13px; font-weight: 700; cursor: pointer; transition: filter 0.15s ease, transform 0.15s ease; }
    .cta:hover { filter: brightness(1.07); }
    .cta:active { transform: scale(0.99); }
    .cta:disabled { opacity: 0.55; cursor: default; }
    .cta .fmtlabel { font-weight: 600; opacity: 0.8; font-variant-numeric: tabular-nums; }

    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .sec { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 6px; border: 1px solid var(--line); border-radius: 10px; background: transparent; font-size: 11.5px; font-weight: 600; cursor: pointer; transition: background 0.15s ease; }
    .sec:hover { background: var(--chip); }

    .section { border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 8px; }
    .label { font-size: 10.5px; font-weight: 650; letter-spacing: 0.05em; text-transform: uppercase; color: var(--muted); }

    .task { display: flex; flex-direction: column; gap: 5px; }
    .task-top { display: flex; align-items: center; gap: 6px; }
    .task-name { flex: 1; min-width: 0; font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .task-stat { font-size: 10.5px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .track { height: 4px; border-radius: 2px; background: var(--chip-hover); overflow: hidden; }
    .fill { height: 100%; border-radius: 2px; background: var(--accent); transition: width 0.3s ease; }
    .fill.err { background: #ef4444; }
    .fill.done { background: #22c55e; }
    .mini { width: 24px; height: 24px; flex: none; display: grid; place-items: center; border: 0; border-radius: 7px; background: var(--chip); color: var(--fg); cursor: pointer; }
    .mini:hover { background: var(--chip-hover); }

    .basket { display: flex; align-items: center; gap: 6px; }
    .basket .grow { flex: 1; font-size: 12px; font-weight: 600; }
    .basket .grow small { color: var(--muted); font-weight: 500; margin-left: 4px; }
    .basket-list { display: flex; flex-direction: column; gap: 5px; max-height: 126px; overflow-y: auto; }
    .basket-row { display: flex; align-items: center; gap: 7px; padding: 4px; border-radius: 8px; background: var(--chip); }
    .basket-thumb { width: 42px; height: 24px; border-radius: 5px; object-fit: cover; flex: none; background: var(--solid); }
    .basket-thumb.ph { display: grid; place-items: center; font-size: 10px; color: var(--accent); }
    .basket-name { flex: 1; min-width: 0; font-size: 11px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pill { padding: 5px 10px; border: 0; border-radius: 999px; background: var(--chip); font-size: 11px; font-weight: 650; cursor: pointer; }
    .pill:hover { background: var(--chip-hover); }
    .pill.accent { background: var(--accent); color: var(--on-accent); }

    .pair { display: flex; flex-direction: column; gap: 6px; padding: 9px; border-radius: 11px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); }
    .pair p { margin: 0; font-size: 11px; line-height: 1.35; color: var(--fg); }
    .pair .in { display: flex; gap: 6px; }
    .pair input { flex: 1; min-width: 0; padding: 6px 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--solid); color: var(--fg); font: 11px ui-monospace, SFMono-Regular, Menlo, monospace; outline: none; user-select: text; }
    .pair input:focus { border-color: var(--accent); }
    .pair .code { text-align: center; padding: 6px 0; font: 700 22px ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.18em; color: var(--fg); user-select: text; }

    .toast {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      max-width: min(304px, calc(100vw - 24px));
      padding: 8px 12px;
      border-radius: 12px;
      background: var(--solid);
      border: 1px solid var(--line);
      box-shadow: var(--shadow);
      font-size: 11.5px;
      font-weight: 600;
      animation: updPop 0.18s ease;
    }
    .toast::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); flex: none; }
    .toast.ok { border-color: rgba(34, 197, 94, 0.5); }
    .toast.ok::before { background: #22c55e; }
    .toast.err { border-color: rgba(239, 68, 68, 0.55); }
    .toast.err::before { background: #ef4444; }

    @media (max-width: 480px) {
      .panel { padding: 10px; gap: 8px; }
      .chip { font-size: 11px; padding: 6px 0; }
      .fmt { padding: 0 9px; font-size: 11.5px; }
    }

    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; transition: none !important; }
    }
  `;

  // ========================
  // Görünüm
  // ========================

  function ensureShadowHost() {
    if (hostEl && document.documentElement.contains(hostEl)) return;
    hostEl = document.createElement("div");
    hostEl.id = "upd-companion-root";
    shadow = hostEl.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = STYLES;
    shadow.appendChild(style);

    const container = document.createElement("div");
    container.id = "upd-container";
    shadow.appendChild(container);

    document.documentElement.appendChild(hostEl);
    bindInteractions(container);
  }

  function taskRowHtml(task) {
    const pct = Math.min(100, Math.max(0, Math.round(task.percent || 0)));
    let stat = "";
    let fillCls = "";
    if (task.status === "completed") {
      stat = L("task.done");
      fillCls = "done";
    } else if (task.status === "error") {
      stat = L("task.error");
      fillCls = "err";
    } else if (task.status === "paused") {
      stat = `${L("task.paused")} ${pct}%`;
    } else if (task.status === "queued") {
      stat = L("task.queued");
    } else {
      stat = `${pct}%${task.speed ? ` · ${escapeHtml(task.speed)}` : ""}`;
    }

    const tid = escapeHtml(task.id);
    const mini = (act, ic, label) =>
      `<button class="mini" data-task-act="${act}" data-tid="${tid}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${icon(ic, 13)}</button>`;

    let actions = "";
    if (task.status === "downloading") actions = mini("pause", "pause", L("task.pause")) + mini("cancel", "x", L("task.cancel"));
    else if (task.status === "queued") actions = mini("cancel", "x", L("task.cancel"));
    else if (task.status === "paused") actions = mini("resume", "play", L("task.resume")) + mini("cancel", "x", L("task.cancel"));
    else if (task.status === "error") actions = mini("retry", "retry", L("task.retry"));
    else if (task.status === "completed" && task.output_path) {
      actions = `<button class="mini" data-open-path="${escapeHtml(task.output_path)}" title="${escapeHtml(L("task.reveal"))}" aria-label="${escapeHtml(L("task.reveal"))}">${icon("folder", 13)}</button>`;
    }

    return `
      <div class="task">
        <div class="task-top">
          <span class="task-name" title="${escapeHtml(task.title)}">${escapeHtml(task.title || task.id)}</span>
          <span class="task-stat">${stat}</span>
          ${actions}
        </div>
        <div class="track"><div class="fill ${fillCls}" style="width:${task.status === "completed" ? 100 : pct}%"></div></div>
      </div>`;
  }

  function panelHtml(summary, pageTask) {
    const media = state.media;
    const authed = state.bridgeAuthed;
    const isPlaylistTarget =
      state.scope === "playlist" ||
      media?.kind === "playlist" ||
      media?.kind === "album" ||
      media?.kind === "collection";

    const head = media
      ? `
        <div class="head">
          ${
            media.thumbnail
              ? `<img class="thumb" src="${escapeHtml(media.thumbnail)}" alt="" referrerpolicy="no-referrer" />`
              : `<div class="thumb ph">${icon("download", 18)}</div>`
          }
          <div class="meta">
            <div class="title" title="${escapeHtml(media.title)}">${escapeHtml(media.title)}</div>
            <div class="sub">${escapeHtml(media.channel)}${media.duration > 0 ? ` · ${formatDur(media.duration)}` : ""}</div>
          </div>
          <button class="x" data-act="close" aria-label="${escapeHtml(L("dock.close"))}">${icon("x", 14)}</button>
        </div>`
      : `
        <div class="head">
          <div class="meta"><div class="title">${escapeHtml(L("dock.label"))}</div></div>
          <button class="x" data-act="close" aria-label="${escapeHtml(L("dock.close"))}">${icon("x", 14)}</button>
        </div>
        <div class="empty">${escapeHtml(L("panel.noMedia"))}</div>`;

    let controls = "";
    if (media) {
      const video = Core.PRESETS.filter((p) => p.type === "video");
      const audio = Core.PRESETS.filter((p) => p.type === "audio");
      const chip = (p) =>
        `<button class="chip ${state.preset.id === p.id ? "on" : ""}" data-preset="${p.id}">${escapeHtml(p.label)}</button>`;

      controls = `
        ${
          media.hasPlaylist
            ? `<div class="seg" role="group">
                <button data-scope="single" class="${state.scope === "single" ? "on" : ""}">${escapeHtml(L("panel.scope.single"))}</button>
                <button data-scope="playlist" class="${state.scope === "playlist" ? "on" : ""}">${escapeHtml(L("panel.scope.playlist"))}</button>
              </div>`
            : ""
        }
        <div class="presets" role="group">
          ${video.map(chip).join("")}<span class="sep"></span>${audio.map(chip).join("")}
        </div>
        <div class="opts">
          <button class="opt ${state.sponsorblock ? "on" : ""}" data-act="toggle-sb" aria-pressed="${state.sponsorblock}">${escapeHtml(L("panel.sponsorblock"))}</button>
          ${
            state.preset.type === "video"
              ? `<button class="opt ${state.subtitles ? "on" : ""}" data-act="toggle-sub" aria-pressed="${state.subtitles}">${escapeHtml(L("panel.subtitles"))}</button>`
              : ""
          }
        </div>
        <button class="cta" data-act="download" ${state.busy ? "disabled" : ""}>
          ${icon("download", 16)}
          <span>${escapeHtml(isPlaylistTarget ? L("panel.downloadList") : L("panel.download"))}</span>
          <span class="fmtlabel">${escapeHtml(Core.formatLabel(state.preset))}</span>
        </button>
        ${
          media.kind === "collection"
            ? `<button class="sec" data-act="basket-add" style="width:100%;">${icon("plus", 14)}${escapeHtml(L("panel.basket"))}</button>`
            : `<div class="row2">
                <button class="sec" data-act="analyze">${icon("app", 14)}${escapeHtml(L("panel.analyze"))}</button>
                <button class="sec" data-act="basket-add">${icon("plus", 14)}${escapeHtml(L("panel.basket"))}</button>
              </div>`
        }`;
    }

    const pairAuto = state.pairing
      ? `<div class="pair">
          <p>${escapeHtml(L("panel.pairWait"))}</p>
          <div class="code">${escapeHtml(state.pairing.code)}</div>
        </div>`
      : `<div class="pair">
          <p>${escapeHtml(L("panel.pairAutoTitle"))}</p>
          <button class="pill accent" data-act="pair-auto">${escapeHtml(L("panel.pairAutoButton"))}</button>
        </div>`;
    const pair = !authed
      ? `${pairAuto}<div class="pair">
          <p>${escapeHtml(L("panel.pairTitle"))}</p>
          <div class="in">
            <input id="upd-pair-input" placeholder="${escapeHtml(L("panel.pairPlaceholder"))}" autocomplete="off" spellcheck="false" />
            <button class="pill accent" data-act="apply-pair">${escapeHtml(L("panel.pairButton"))}</button>
          </div>
        </div>`
      : "";

    const activeIds = new Set(summary.active.map((t) => t.id));
    const rows = pageTask && !activeIds.has(pageTask.id) ? [pageTask, ...summary.active] : summary.active;
    const shown = rows.slice(0, 3);
    const tasks = shown.length
      ? `<div class="section">
          <div class="label">${escapeHtml(L("panel.active"))}${rows.length > 3 ? ` · ${escapeHtml(L("panel.more", { n: rows.length - 3 }))}` : ""}</div>
          ${shown.map(taskRowHtml).join("")}
        </div>`
      : "";

    const totalBasketTracks = basketTrackCount();
    const basketPreview = state.basket
      .slice(0, 3)
      .map((b) => {
        const trackLen = Array.isArray(b.tracks) ? b.tracks.length : 0;
        const label = trackLen > 0 ? `${b.title} (${trackLen})` : b.title;
        return `
        <div class="basket-row">
          ${
            b.thumbnail
              ? `<img class="basket-thumb" src="${escapeHtml(b.thumbnail)}" alt="" />`
              : `<div class="basket-thumb ph">${icon("bag", 12)}</div>`
          }
          <span class="basket-name" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
          <button class="mini" data-brem="${escapeHtml(b.key)}" aria-label="${escapeHtml(L("dock.close"))}">${icon("x", 11)}</button>
        </div>`;
      })
      .join("");

    const basket = state.basket.length
      ? `<div class="section">
          <div class="basket">
            <span class="grow">${escapeHtml(L("panel.basketTitle"))}<small>${escapeHtml(L("panel.basketCount", { n: totalBasketTracks }))}</small></span>
            <button class="pill" data-act="basket-clear">${escapeHtml(L("panel.basketClear"))}</button>
            <button class="pill accent" data-act="basket-download">${escapeHtml(L("panel.basketDownload"))}</button>
          </div>
          <div class="basket-list">${basketPreview}</div>
        </div>`
      : "";

    return `<div class="panel" role="dialog" aria-label="${escapeHtml(L("dock.label"))}">${head}${pair}${controls}${tasks}${basket}</div>`;
  }

  function render() {
    if (state.dragging) {
      pendingRender = true;
      return;
    }
    ensureShadowHost();
    const root = shadow.getElementById("upd-container");
    if (!root) return;

    const summary = Core.summarizeTasks(state.tasks);
    const inFullscreen = Boolean(document.fullscreenElement);
    const shouldHide =
      !state.config.showFloatingWidget ||
      (inFullscreen && state.config.autoHideFullscreen) ||
      (!state.media && summary.activeCount === 0);

    if (shouldHide) {
      if (lastHtml !== "") {
        root.innerHTML = "";
        lastHtml = "";
      }
      return;
    }

    const pageTask = getActiveTaskForCurrentPage();
    const light = Core.isLightSurface(location.hostname, document.documentElement.hasAttribute("dark"));
    const theme = state.media?.theme || "default";
    const side = state.prefs.side;
    const layout = Core.computeDockLayout(state.prefs.bottom, window.innerHeight, DOCK_SIZE, 12);
    const flip = layout.openDown;
    const wrapPosStyle = flip
      ? `top:${layout.top}px;bottom:auto;--panel-max-h:${layout.maxPanelHeight}px`
      : `bottom:${layout.bottom}px;top:auto;--panel-max-h:${layout.maxPanelHeight}px`;

    const online = state.bridgeOnline && state.bridgeAuthed;
    const dotCls = pageTask?.status === "error" ? "err" : online ? "online" : state.bridgeOnline ? "warn" : "";
    const dotTitle = online ? L("state.online") : state.bridgeOnline ? L("state.pair") : L("state.offline");

    // Halka: etkin indirme varsa ilerleme, yoksa gizli
    const R = 21;
    const C = 2 * Math.PI * R;
    const showRing = summary.activeCount > 0;
    const indeterminate = summary.downloadingCount > 0 && summary.percent === 0;
    const ringOffset = Core.ringOffset(summary.percent, C);

    const pageDone = pageTask?.status === "completed";
    const orbIcon = pageDone
      ? icon("check", 19)
      : MASCOT_URL
      ? `<img class="orb-mascot" src="${escapeHtml(MASCOT_URL)}" alt="CrabDL" />`
      : icon("download", 18);

    const quickIcon = pageDone && pageTask?.output_path ? icon("folder", 14) : icon("download", 15);
    const quickTitle = pageDone && pageTask?.output_path ? L("task.reveal") : L("dock.quick");
    const pageKey = state.media ? `${state.media.source}:${state.media.kind}:${state.media.id}` : "";
    const pageInBasket = pageKey ? inBasket(pageKey) : false;

    const bar = state.media
      ? `
        <div class="bar">
          <button class="btn primary" data-act="quick" title="${escapeHtml(quickTitle)}" aria-label="${escapeHtml(quickTitle)}" ${state.busy ? "disabled" : ""}>${quickIcon}</button>
          <button class="fmt" data-act="panel" title="${escapeHtml(L("dock.format"))}" aria-label="${escapeHtml(L("dock.format"))}">
            <span>${escapeHtml(Core.formatLabel(state.preset))}</span>${icon("chevron", 12)}
          </button>
          <button class="basket-btn ${pageInBasket ? "in" : ""}" data-act="basket-add" title="${escapeHtml(L("dock.basket"))}" aria-label="${escapeHtml(L("dock.basket"))}">
            ${pageInBasket ? icon("check", 13) : icon("plus", 13)}${basketTrackCount() ? `<span class="bcount">${basketTrackCount()}</span>` : ""}
          </button>
        </div>`
      : "";

    const html = `
      <div class="wrap theme-${theme} side-${side} ${light ? "light" : ""} ${flip ? "flip" : ""}" style="${wrapPosStyle}">
        ${state.panelOpen ? panelHtml(summary, pageTask) : ""}
        ${state.toast ? `<div class="toast ${state.toast.tone}" role="status">${escapeHtml(state.toast.text)}</div>` : ""}
        <div class="dock ${state.panelOpen ? "open" : ""} ${showRing ? "live" : ""}">
          ${bar}
          <button class="orb" data-act="orb" aria-expanded="${state.panelOpen}" aria-label="${escapeHtml(L("dock.open"))}" title="${escapeHtml(L("dock.drag"))}">
            ${
              showRing
                ? `<svg class="ring ${indeterminate ? "spin" : ""}" viewBox="0 0 46 46" aria-hidden="true">
                    <circle class="track" cx="23" cy="23" r="${R}"/>
                    <circle class="prog" cx="23" cy="23" r="${R}" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${indeterminate ? 0 : ringOffset.toFixed(2)}"/>
                  </svg>`
                : ""
            }
            ${orbIcon}
            <span class="dot ${dotCls}" title="${escapeHtml(dotTitle)}"></span>
            ${summary.activeCount > 1 ? `<span class="count">${summary.activeCount}</span>` : ""}
          </button>
        </div>
      </div>`;

    if (html === lastHtml) return;

    // Düğümleri yerinde güncelle. innerHTML ile her ilerleme tikinde ağacı baştan kurmak,
    // panelin açılış animasyonunu ve halkanın geçişini her seferinde yeniden başlatıp dock'un
    // titreyip yanıp sönmesine yol açıyordu. Eşleştirme kutusundaki yazı ve odak da korunur.
    const next = document.createElement("template");
    next.innerHTML = html;
    patchChildren(root, next.content);
    lastHtml = html;
  }

  function patchAttributes(cur, next) {
    for (const attr of Array.from(cur.attributes)) {
      if (!next.hasAttribute(attr.name)) cur.removeAttribute(attr.name);
    }
    for (const attr of Array.from(next.attributes)) {
      if (cur.getAttribute(attr.name) !== attr.value) cur.setAttribute(attr.name, attr.value);
    }
  }

  function patchChildren(parent, nextParent) {
    const nextNodes = Array.from(nextParent.childNodes);
    nextNodes.forEach((n, i) => {
      const c = parent.childNodes[i];
      if (!c) {
        parent.appendChild(n.cloneNode(true));
        return;
      }
      if (c.nodeType !== n.nodeType || c.nodeName !== n.nodeName) {
        parent.replaceChild(n.cloneNode(true), c);
        return;
      }
      if (n.nodeType === Node.TEXT_NODE) {
        if (c.nodeValue !== n.nodeValue) c.nodeValue = n.nodeValue;
        return;
      }
      if (n.nodeType === Node.ELEMENT_NODE) {
        patchAttributes(c, n);
        patchChildren(c, n);
      }
    });
    while (parent.childNodes.length > nextNodes.length) {
      parent.removeChild(parent.lastChild);
    }
  }

  // ========================
  // Etkileşim: tek seferlik delegasyon, sürükle, yakala (snap), kısayollar
  // ========================

  function setPreset(preset) {
    state.preset = preset;
    state.prefs.presetId = preset.id;
    savePrefs();
  }

  async function startDownload(fromQuick) {
    if (!state.media || state.busy) return;

    if (fromQuick) {
      const pageTask = getActiveTaskForCurrentPage();
      if (pageTask?.status === "completed" && pageTask.output_path) {
        await sendMsg({ type: "BRIDGE_OPEN_FILE", path: pageTask.output_path });
        return;
      }
    }

    state.busy = true;
    render();
    const p = state.preset;

    // Spotify Beğenilen Şarkılar veya tüm parçaları DOM'da hazır olan aktif liste/albümler için yalnızca o listenin parçalarını gönder
    const isListPage =
      state.media.kind === "collection" ||
      state.media.kind === "playlist" ||
      state.media.kind === "album";
    const collectedItems = isListPage ? collectPlaylistItemsFromDom() : [];
    const totalHint = isListPage ? getTotalTracksHint() : 0;
    const useExactDomTracks =
      state.media.kind === "collection" ||
      (isListPage &&
        collectedItems.length > 0 &&
        (totalHint === 0 || collectedItems.length >= totalHint));

    if (state.media.kind === "collection" || useExactDomTracks) {
      if (!collectedItems.length) {
        state.busy = false;
        showToast(L("toast.noTracks"), "err");
        return;
      }
      const res = await sendMsg({
        type: "BRIDGE_BATCH_DOWNLOAD",
        clearBasket: false,
        payload: {
          items: collectedItems,
          format_type: p.type,
          quality: p.quality,
          ext: p.ext,
          subfolder: state.media.title || "Oynatma Listesi",
          sponsorblock_enabled: state.sponsorblock,
          download_subtitles: p.type === "video" ? state.subtitles : false,
        },
      });
      state.busy = false;
      if (res.ok) {
        const n = res.data?.count ?? collectedItems.length;
        showToast(L("toast.basketSent", { n }), "ok");
        setTimeout(pollStatus, 350);
      } else {
        if (res.code === "NO_TOKEN" || res.code === "UNAUTHORIZED") state.panelOpen = true;
        showToast(res.error || L("toast.failed"), "err");
      }
      return;
    }

    const res = await sendMsg({
      type: "BRIDGE_DOWNLOAD",
      payload: {
        url: targetUrl(),
        title: state.media.title,
        channel: state.media.channel,
        thumbnail: state.media.thumbnail,
        duration: state.media.duration,
        format_type: p.type,
        quality: p.quality,
        ext: p.ext,
        sponsorblock_enabled: state.sponsorblock,
        download_subtitles: p.type === "video" ? state.subtitles : false,
        focus: false,
      },
    });
    state.busy = false;

    if (res.ok) {
      showToast(L("toast.queued", { fmt: Core.formatLabel(p) }), "ok");
      setTimeout(pollStatus, 350);
    } else {
      if (res.code === "NO_TOKEN" || res.code === "UNAUTHORIZED") state.panelOpen = true;
      showToast(res.error || L("toast.failed"), "err");
    }
  }

  async function addCurrentToBasket() {
    if (!state.media) return;
    const isMusic = state.media.theme === "ytmusic" || state.media.source === "spotify";
    const isListTarget =
      state.media.kind === "collection" ||
      state.media.kind === "playlist" ||
      state.media.kind === "album" ||
      (state.scope === "playlist" && Boolean(state.media.playlistUrl));
    const listTracks =
      state.media.kind === "collection" ||
      state.media.kind === "playlist" ||
      state.media.kind === "album"
        ? collectPlaylistItemsFromDom()
        : [];

    if (state.media.kind === "collection" && !listTracks.length) {
      showToast(L("toast.noTracks"), "err");
      return;
    }

    const res = await sendMsg({
      type: "BASKET_ADD",
      item: {
        url: targetUrl(),
        title: state.media.title,
        channel: state.media.channel,
        thumbnail: state.media.thumbnail,
        duration: state.media.duration,
        isMusic,
        tracks: isListTarget ? listTracks : [],
      },
    });
    if (res.ok) {
      state.basket = Array.isArray(res.data) ? res.data : state.basket;
      const totalN = basketTrackCount();
      showToast(
        L(res.added || res.updated ? "toast.basketAdded" : "toast.basketExists", { n: totalN }),
        res.added || res.updated ? "ok" : "info"
      );
      refreshThumbStates();
    }
  }

  function bindInteractions(root) {
    // --- Sürükleme: yalnızca orb üzerinden, bırakınca en yakın kenara yapışır ---
    let drag = null;

    root.addEventListener("pointerdown", (e) => {
      const orb = e.target.closest?.(".orb");
      if (!orb || e.button !== 0) return;
      const wrap = root.querySelector(".wrap");
      if (!wrap) return;
      const rect = orb.getBoundingClientRect();
      drag = {
        orb,
        wrap,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startLeft: rect.left,
        startBottom: window.innerHeight - rect.bottom,
        moved: false,
      };
      try {
        orb.setPointerCapture(e.pointerId);
      } catch {
        // Yakalama başarısızsa sürükleme yine pencere olaylarıyla çalışır
      }
    });

    root.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 5) return;
        drag.moved = true;
        state.dragging = true;
        drag.wrap.classList.add("dragging");
      }
      const left = Math.min(window.innerWidth - DOCK_SIZE - 4, Math.max(4, drag.startLeft + dx));
      const bottom = Core.clampBottom(drag.startBottom - dy, window.innerHeight, DOCK_SIZE, 4);
      drag.wrap.style.left = `${left}px`;
      drag.wrap.style.right = "auto";
      drag.wrap.style.top = "auto";
      drag.wrap.style.bottom = `${bottom}px`;
      drag.lastBottom = bottom;
    });

    const finish = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const d = drag;
      drag = null;
      try {
        d.orb.releasePointerCapture(d.pointerId);
      } catch {
        // Zaten bırakılmış olabilir
      }

      if (!d.moved) {
        state.panelOpen = !state.panelOpen;
        if (state.panelOpen) pollStatus();
        render();
        return;
      }

      const releasedRect = d.orb.getBoundingClientRect();
      state.dragging = false;
      pendingRender = false;
      state.prefs.side = Core.snapSide(e.clientX, window.innerWidth);
      state.prefs.bottom = d.lastBottom ?? state.prefs.bottom;
      savePrefs();
      lastHtml = "";
      render();

      // FLIP: bırakılan noktadan kenara yumuşak kayma
      const newOrb = shadow.querySelector(".orb");
      const newWrap = shadow.querySelector(".wrap");
      if (newOrb && newWrap) {
        const to = newOrb.getBoundingClientRect();
        const dx = releasedRect.left - to.left;
        const dy = releasedRect.top - to.top;
        newWrap.style.transform = `translate(${dx}px, ${dy}px)`;
        newWrap.getBoundingClientRect(); // reflow
        newWrap.style.transition = "transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1)";
        newWrap.style.transform = "";
        setTimeout(() => {
          if (newWrap.isConnected) newWrap.style.transition = "";
        }, 300);
      }
    };
    root.addEventListener("pointerup", finish);
    root.addEventListener("pointercancel", finish);

    // --- Tıklama delegasyonu ---
    root.addEventListener("click", async (e) => {
      const btn = e.target.closest?.(
        "[data-act],[data-scope],[data-preset],[data-task-act],[data-open-path],[data-brem]"
      );
      if (!btn) return;
      e.stopPropagation();

      if (btn.dataset.brem) {
        const res = await sendMsg({ type: "BASKET_REMOVE", key: btn.dataset.brem });
        if (res.ok) {
          state.basket = Array.isArray(res.data) ? res.data : state.basket;
          refreshThumbStates();
          render();
        }
        return;
      }

      // Orb: fare tıklaması pointerup içinde işlenir; klavye (Enter/Boşluk) detail=0 ile gelir
      if (btn.classList.contains("orb")) {
        if (e.detail === 0) {
          state.panelOpen = !state.panelOpen;
          if (state.panelOpen) pollStatus();
          render();
        }
        return;
      }

      if (btn.dataset.scope) {
        state.scope = btn.dataset.scope;
        render();
        return;
      }

      if (btn.dataset.preset) {
        setPreset(Core.getPreset(btn.dataset.preset));
        render();
        return;
      }

      if (btn.dataset.taskAct && btn.dataset.tid) {
        const res = await sendMsg({
          type: "BRIDGE_TASK_ACTION",
          action: btn.dataset.taskAct,
          taskId: btn.dataset.tid,
        });
        if (res.ok) setTimeout(pollStatus, 250);
        else showToast(res.error || L("toast.actionFailed"), "err");
        return;
      }

      if (btn.dataset.openPath) {
        await sendMsg({ type: "BRIDGE_OPEN_FILE", path: btn.dataset.openPath });
        return;
      }

      switch (btn.dataset.act) {
        case "close":
          state.panelOpen = false;
          render();
          break;
        case "panel":
          state.panelOpen = !state.panelOpen;
          if (state.panelOpen) pollStatus();
          render();
          break;
        case "toggle-sb":
          state.sponsorblock = !state.sponsorblock;
          render();
          break;
        case "toggle-sub":
          state.subtitles = !state.subtitles;
          render();
          break;
        case "quick":
          await startDownload(true);
          break;
        case "download":
          await startDownload(false);
          break;
        case "basket-add":
          await addCurrentToBasket();
          break;
        case "basket-clear": {
          const res = await sendMsg({ type: "BASKET_CLEAR" });
          if (res.ok) {
            state.basket = [];
            showToast(L("toast.basketCleared"), "info");
            refreshThumbStates();
          }
          break;
        }
        case "basket-download": {
          if (!state.basket.length) break;
          const p = state.preset;
          const expanded = expandDockBasketItems(state.basket);
          if (!expanded.length) break;
          const singleListFolder =
            state.basket.length === 1 && Array.isArray(state.basket[0].tracks) && state.basket[0].tracks.length > 0
              ? state.basket[0].title
              : null;
          const res = await sendMsg({
            type: "BRIDGE_BATCH_DOWNLOAD",
            clearBasket: true,
            payload: {
              items: expanded,
              format_type: p.type,
              quality: p.quality,
              ext: p.ext,
              subfolder: singleListFolder,
            },
          });
          if (res.ok) {
            const n = res.data?.count ?? expanded.length;
            state.basket = [];
            showToast(L("toast.basketSent", { n }), "ok");
            refreshThumbStates();
            setTimeout(pollStatus, 350);
          } else {
            showToast(res.error || L("toast.failed"), "err");
          }
          break;
        }
        case "analyze": {
          if (!state.media) break;
          const res = await sendMsg({ type: "BRIDGE_ANALYZE", url: targetUrl() });
          if (res.ok) {
            state.panelOpen = false;
            showToast(L("toast.opened"), "ok");
          } else {
            showToast(res.error || L("toast.unreachable"), "err");
          }
          break;
        }
        case "pair-auto": {
          const res = await sendMsg({ type: "PAIR_START" });
          if (res?.ok) {
            state.pairing = res.data;
            startPairWatch();
            render();
          } else {
            showToast(res?.error || L("toast.unreachable"), "err");
          }
          break;
        }
        case "apply-pair": {
          const input = shadow.querySelector("#upd-pair-input");
          const raw = input?.value?.trim();
          if (!raw) break;
          const res = await sendMsg({ type: "PAIR_APPLY", raw });
          if (res.ok) {
            state.bridgeOnline = true;
            state.bridgeAuthed = true;
            showToast(L("toast.paired"), "ok");
            pollStatus();
          } else {
            showToast(res.error || L("toast.pairFailed"), "err");
          }
          break;
        }
        default:
          break;
      }
    });

    // Eşleştirme alanında Enter ile bağla; sayfa kısayollarının yazıyı çalmasını engelle
    root.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && e.target?.id === "upd-pair-input") {
        shadow.querySelector('[data-act="apply-pair"]')?.click();
      }
    });
    root.addEventListener("keyup", (e) => e.stopPropagation());
    root.addEventListener("keypress", (e) => e.stopPropagation());

    // Esc ile kapat, dışarı tıklayınca kapat
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && state.panelOpen) {
          state.panelOpen = false;
          render();
        }
      },
      true
    );
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!state.panelOpen || state.dragging) return;
        if (e.composedPath().includes(hostEl)) return;
        state.panelOpen = false;
        render();
      },
      true
    );
  }

  // ========================
  // YouTube listelerinde küçük resim üzerinde "sepete ekle" düğmeleri
  // ========================

  const THUMB_SELECTOR = "ytd-thumbnail, yt-thumbnail-view-model";
  const THUMB_RENDERERS =
    "ytd-video-renderer, ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model";
  let thumbObserver = null;
  let thumbScanTimer = null;
  const thumbButtons = new Set();

  function thumbMetaFor(thumbEl, anchor) {
    const renderer = thumbEl.closest(THUMB_RENDERERS) || thumbEl.parentElement?.parentElement;
    const titleEl =
      renderer?.querySelector(
        "#video-title, a#video-title-link, a.yt-lockup-metadata-view-model__title, .yt-lockup-metadata-view-model-wiz__title, h3 a, h3 span[role='text'], h3"
      ) || null;
    const channelEl =
      renderer?.querySelector(
        "ytd-channel-name a, #channel-name a, .yt-content-metadata-view-model-wiz__metadata-text, #byline-container a"
      ) || null;
    const imgSrc = thumbEl.querySelector("img[src*='ytimg']")?.getAttribute("src") || "";
    const title = (
      titleEl?.getAttribute?.("title") ||
      titleEl?.textContent?.trim() ||
      anchor?.getAttribute("title") ||
      anchor?.getAttribute("aria-label") ||
      ""
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140);
    const channel = (channelEl?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
    return { title, channel, imgSrc };
  }

  function inBasket(key) {
    return state.basket.some((i) => i.key === key);
  }

  function currentThumbTarget(entry) {
    const a = entry.thumbEl.querySelector("a[href]") || entry.thumbEl.closest("a[href]");
    return a ? Core.thumbTarget(a.getAttribute("href")) : null;
  }

  function paintThumbButton(entry) {
    // YouTube küçük resim öğelerini yeniden kullanır; hedef her seferinde güncel bağlantıdan okunur
    entry.target = currentThumbTarget(entry);
    if (!entry.target) {
      entry.host.style.opacity = "0";
      return;
    }
    const added = inBasket(entry.target.key);
    entry.btn.innerHTML = added ? icon("check", 14) : icon("plus", 14);
    entry.btn.title = added ? L("thumb.added") : L("thumb.add");
    entry.btn.setAttribute("aria-label", entry.btn.title);
    entry.btn.style.background = added ? "#16a34a" : "rgba(0,0,0,.72)";
    entry.host.style.opacity = added || entry.hover ? "1" : "0";
  }

  function refreshThumbStates() {
    for (const entry of thumbButtons) {
      if (!entry.host.isConnected) {
        thumbButtons.delete(entry);
        continue;
      }
      paintThumbButton(entry);
    }
  }

  function attachThumbButton(thumbEl) {
    if (thumbEl.dataset.updThumb) return;
    const anchor = thumbEl.querySelector("a[href]") || thumbEl.closest("a[href]");
    const target = anchor ? Core.thumbTarget(anchor.getAttribute("href")) : null;
    if (!target) return;
    const rect = thumbEl.getBoundingClientRect();
    if (rect.width < 90) return;

    thumbEl.dataset.updThumb = "1";
    if (getComputedStyle(thumbEl).position === "static") thumbEl.style.position = "relative";

    const host = document.createElement("span");
    host.style.cssText = "position:absolute;top:6px;left:6px;z-index:5;opacity:0;transition:opacity .15s ease;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        button{all:unset;box-sizing:border-box;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;
          color:#fff;background:rgba(0,0,0,.72);cursor:pointer;backdrop-filter:blur(6px);box-shadow:0 2px 8px rgba(0,0,0,.35);}
        button:hover{filter:brightness(1.25);}
        button:focus-visible{outline:2px solid #fff;outline-offset:2px;}
      </style>
      <button type="button"></button>`;
    const btn = root.querySelector("button");
    const entry = { host, btn, thumbEl, target, hover: false };

    thumbEl.addEventListener("mouseenter", () => {
      entry.hover = true;
      paintThumbButton(entry);
    });
    thumbEl.addEventListener("mouseleave", () => {
      entry.hover = false;
      paintThumbButton(entry);
    });
    btn.addEventListener("focus", () => {
      entry.hover = true;
      paintThumbButton(entry);
    });
    btn.addEventListener("blur", () => {
      entry.hover = false;
      paintThumbButton(entry);
    });

    const swallow = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    btn.addEventListener("mousedown", swallow);
    btn.addEventListener("click", async (e) => {
      swallow(e);
      entry.target = currentThumbTarget(entry);
      if (!entry.target || inBasket(entry.target.key)) return;
      const anchor = thumbEl.querySelector("a[href]") || thumbEl.closest("a[href]");
      const meta = thumbMetaFor(thumbEl, anchor);
      const res = await sendMsg({
        type: "BASKET_ADD",
        item: {
          url: entry.target.url,
          title: meta.title || entry.target.id,
          channel: meta.channel || "",
          thumbnail:
            entry.target.kind === "playlist"
              ? meta.imgSrc || ""
              : `https://i.ytimg.com/vi/${entry.target.id}/mqdefault.jpg`,
          duration: 0,
        },
      });
      if (res.ok) {
        state.basket = Array.isArray(res.data) ? res.data : state.basket;
        refreshThumbStates();
        render();
      }
    });

    thumbEl.appendChild(host);
    thumbButtons.add(entry);
    paintThumbButton(entry);
  }

  function scanThumbs() {
    if (!location.hostname.endsWith("youtube.com") || location.hostname === "music.youtube.com") return;
    if (!state.config.showFloatingWidget || state.config.showThumbnailButtons === false) return;
    let budget = 80;
    for (const el of document.querySelectorAll(THUMB_SELECTOR)) {
      if (budget <= 0) break;
      if (el.dataset.updThumb) continue;
      attachThumbButton(el);
      budget--;
    }
  }

  function scheduleThumbScan() {
    if (thumbScanTimer) return;
    thumbScanTimer = setTimeout(() => {
      thumbScanTimer = null;
      scanThumbs();
    }, 500);
  }

  function syncThumbFeature() {
    const enabled =
      state.config.showFloatingWidget &&
      state.config.showThumbnailButtons !== false &&
      location.hostname.endsWith("youtube.com") &&
      location.hostname !== "music.youtube.com";

    if (enabled && !thumbObserver) {
      thumbObserver = new MutationObserver(scheduleThumbScan);
      thumbObserver.observe(document.body, { childList: true, subtree: true });
      scheduleThumbScan();
    } else if (!enabled && thumbObserver) {
      thumbObserver.disconnect();
      thumbObserver = null;
      for (const entry of thumbButtons) {
        entry.host.remove();
        const parent = entry.host.parentElement;
        if (parent) delete parent.dataset.updThumb;
      }
      thumbButtons.clear();
      for (const el of document.querySelectorAll("[data-upd-thumb]")) delete el.dataset.updThumb;
    }
  }

  // ========================
  // Durum senkronizasyonu ve SPA takibi
  // ========================

  async function pollStatus() {
    if (document.hidden) return;
    const [statusRes, basketRes] = await Promise.all([
      sendMsg({ type: "BRIDGE_STATUS" }),
      sendMsg({ type: "BASKET_GET" }),
    ]);

    if (basketRes?.ok && Array.isArray(basketRes.data)) {
      state.basket = basketRes.data;
      refreshThumbStates();
    }

    if (statusRes?.ok && statusRes.data) {
      state.bridgeOnline = true;
      state.bridgeAuthed = true;
      state.tasks = statusRes.data.tasks || [];
      if (state.config.sponsorblockOverride === null && statusRes.data.settings && !state.panelOpen) {
        state.sponsorblock = Boolean(statusRes.data.settings.sponsorblock_default);
      }
      if (state.config.subtitlesOverride === null && statusRes.data.settings && !state.panelOpen) {
        state.subtitles = Boolean(statusRes.data.settings.download_subtitles);
      }
    } else if (statusRes?.code === "UNAUTHORIZED" || statusRes?.code === "NO_TOKEN") {
      const h = await sendMsg({ type: "BRIDGE_HEALTH" });
      state.bridgeOnline = Boolean(h?.ok);
      state.bridgeAuthed = false;
      state.tasks = [];
      // Sayfa yenilense de süren bir eşleştirme varsa kodu göstermeye devam et.
      if (!state.pairing && !pairWatch) {
        const ps = await sendMsg({ type: "PAIR_STATE" });
        if (ps?.ok && ps.data?.status === "pending") {
          state.pairing = ps.data;
          startPairWatch();
        }
      }
    } else {
      state.bridgeOnline = false;
      state.bridgeAuthed = false;
      state.tasks = [];
    }

    render();
    scheduleNextPoll();
  }

  function scheduleNextPoll() {
    if (statusTimer) clearTimeout(statusTimer);
    const hasActive = Core.summarizeTasks(state.tasks).activeCount > 0;
    const delay = hasActive ? 1200 : state.panelOpen ? 3000 : 8000;
    statusTimer = setTimeout(pollStatus, delay);
  }

  function hasLivePlayerSurface() {
    const h = location.hostname.toLowerCase();
    if (h === "music.youtube.com") return Boolean(document.querySelector("ytmusic-player-bar"));
    if (h === "open.spotify.com") return Boolean(document.querySelector('[data-testid="now-playing-bar"]'));
    if (h.includes("youtube.com")) return Boolean(document.querySelector("ytd-miniplayer[active], ytd-shorts"));
    return false;
  }

  function hasActiveMiniPlayerTitle() {
    const h = location.hostname.toLowerCase();
    if (h === "music.youtube.com") {
      return Boolean(document.querySelector("ytmusic-player-bar .title")?.textContent?.trim());
    }
    if (h === "open.spotify.com") {
      return Boolean(
        document.querySelector('[data-testid="now-playing-bar"] [data-testid="context-item-info-title"]')?.textContent?.trim()
      );
    }
    return false;
  }

  function refreshPageMedia(force = false) {
    resetSpotifyCacheIfRouteChanged();
    scanSpotifyTrackRows();
    const next = detectCurrentPageMedia();

    // Parça geçişi veya SPA yüklemesi sırasında anlık boş okuma gelirse dock'u hemen yok etme
    if (!next && state.media && !force) {
      if (hasActiveMiniPlayerTitle()) return;
      emptyMediaStreak++;
      const maxGrace = hasLivePlayerSurface() ? 8 : 2;
      if (emptyMediaStreak < maxGrace) {
        return;
      }
    } else {
      emptyMediaStreak = 0;
    }

    const prev = state.media;
    const identityChanged =
      next?.id !== prev?.id ||
      next?.kind !== prev?.kind ||
      next?.url !== prev?.url;
    const metaChanged =
      Boolean(next && prev) &&
      (next.title !== prev.title ||
        next.channel !== prev.channel ||
        next.thumbnail !== prev.thumbnail ||
        next.duration !== prev.duration ||
        next.hasPlaylist !== prev.hasPlaylist);

    state.media = next;

    if (identityChanged || force) {
      state.scope = "single";
      state.preset = Core.resolvePreset(next, state.prefs.presetId, state.config);
    }
    if (identityChanged || metaChanged || force) {
      render();
    }
  }

  function scheduleLiveMediaSync(delayMs = 100) {
    if (liveMediaSyncTimer) return;
    liveMediaSyncTimer = setTimeout(() => {
      liveMediaSyncTimer = null;
      refreshPageMedia(false);
    }, delayMs);
  }

  function observeLiveSlot(slot, node, options) {
    const current = observedLiveNodes.get(slot);
    if (current?.node === node) return;
    if (current?.observer) current.observer.disconnect();
    if (!node) {
      observedLiveNodes.delete(slot);
      return;
    }
    const obs = new MutationObserver(() => scheduleLiveMediaSync(100));
    obs.observe(node, options);
    observedLiveNodes.set(slot, { node, observer: obs });
  }

  function ensureLiveMediaObservers() {
    const titleEl = document.head?.querySelector("title");
    if (titleEl) {
      observeLiveSlot("title", titleEl, { childList: true, characterData: true, subtree: true });
    }
    const host = location.hostname.toLowerCase();
    if (host === "music.youtube.com") {
      observeLiveSlot("ytm-bar", document.querySelector("ytmusic-player-bar"), {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["title", "src", "aria-valuemax"],
      });
      observeLiveSlot("ytm-player", document.querySelector("ytmusic-player #movie_player") || document.querySelector("#movie_player"), {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href"],
      });
      observeLiveSlot("ytm-page", document.querySelector("ytmusic-player-page"), {
        attributes: true,
        attributeFilter: ["player-page-open"],
      });
    } else if (host === "open.spotify.com") {
      observeLiveSlot("sp-bar", document.querySelector('[data-testid="now-playing-bar"]'), {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href", "src", "aria-label", "disabled"],
      });
    } else if (host.includes("youtube.com")) {
      observeLiveSlot("yt-watch-flexy", document.querySelector("ytd-watch-flexy, ytd-watch-grid"), {
        attributes: true,
        attributeFilter: ["video-id"],
      });
      observeLiveSlot(
        "yt-watch-meta",
        document.querySelector("ytd-watch-flexy #above-the-fold, ytd-watch-grid #above-the-fold") ||
          document.querySelector("ytd-watch-metadata"),
        {
          childList: true,
          characterData: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["href", "title"],
        }
      );
      observeLiveSlot(
        "yt-shorts-reel",
        document.querySelector("ytd-shorts ytd-reel-video-renderer#reel-video-renderer") ||
          document.querySelector("ytd-shorts"),
        {
          childList: true,
          characterData: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["href", "aria-label"],
        }
      );
      observeLiveSlot("yt-mini", document.querySelector("ytd-miniplayer"), {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["active", "href"],
      });
    }
  }

  async function init() {
    const [cfgRes, prefData] = await Promise.all([
      sendMsg({ type: "CONFIG_GET" }),
      chrome.storage.local.get(PREFS_KEY).catch(() => ({})),
    ]);

    if (cfgRes?.ok && cfgRes.data) state.config = { ...state.config, ...cfgRes.data };
    state.prefs = Core.normalizePrefs(prefData?.[PREFS_KEY]);

    lastUrl = window.location.href;
    refreshPageMedia(true);
    ensureLiveMediaObservers();
    syncThumbFeature();
    pollStatus();

    const onRouteEvent = () => {
      lastUrl = window.location.href;
      ensureLiveMediaObservers();
      refreshPageMedia(false);
      scheduleLiveMediaSync(220);
      scheduleThumbScan();
    };
    window.addEventListener("yt-navigate-finish", onRouteEvent);
    window.addEventListener("yt-page-data-updated", () => scheduleLiveMediaSync(120));
    window.addEventListener("popstate", onRouteEvent);
    window.addEventListener("hashchange", onRouteEvent);
    window.addEventListener("resize", () => render());
    document.addEventListener("fullscreenchange", render);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        ensureLiveMediaObservers();
        refreshPageMedia(false);
        pollStatus();
      }
    });

    // YouTube tema değişimini (html[dark]) canlı izle
    new MutationObserver(() => render()).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["dark"],
    });

    // Spotify sanallaştırılmış parça listesini kaydırdıkça önbelleğe al (capture=true iç kaydırmayı yakalar)
    if (location.hostname.toLowerCase() === "open.spotify.com") {
      document.addEventListener("scroll", scheduleSpotifyScan, { capture: true, passive: true });
    }

    // SPA hidrasyonu, YouTube Shorts kaydırması ve parça değişimleri için hızlı canlı takip (350ms)
    setInterval(() => {
      ensureLiveMediaObservers();
      const nowUrl = window.location.href;
      if (nowUrl !== lastUrl) {
        lastUrl = nowUrl;
        resetSpotifyCacheIfRouteChanged();
        refreshPageMedia(false);
        scheduleLiveMediaSync(250);
        return;
      }
      refreshPageMedia(false);
    }, 350);

    // Ayar ve sepet değişikliklerini canlı dinle
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.upd_ext_config?.newValue) {
        const prevCfg = state.config;
        const nextCfg = { ...state.config, ...changes.upd_ext_config.newValue };
        state.config = nextCfg;
        const videoChanged = nextCfg.defaultPresetId !== prevCfg.defaultPresetId;
        const audioChanged = nextCfg.defaultAudioPresetId !== prevCfg.defaultAudioPresetId;
        if (videoChanged && state.preset?.type === "video") {
          state.prefs.presetId = Core.mapConfigPresetId(nextCfg.defaultPresetId);
          savePrefs();
        } else if (audioChanged && state.preset?.type === "audio") {
          state.prefs.presetId = Core.mapConfigPresetId(nextCfg.defaultAudioPresetId);
          savePrefs();
        }
        state.preset = Core.resolvePreset(state.media, state.prefs.presetId, state.config);
        syncThumbFeature();
        render();
      }
      if (changes.upd_ext_basket?.newValue) {
        state.basket = changes.upd_ext_basket.newValue;
        refreshThumbStates();
        render();
      }
    });

    // Popup "Bu Sayfa" sekmesine canlı sayfa/liste kapak görseli ve video/parça listesi sağla
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "PAGE_MEDIA_INFO") {
        const playlistItems = collectPlaylistItemsFromDom();
        sendResponse({
          ok: true,
          media: detectCurrentPageMedia() || state.media,
          playlistItems,
          totalTracksHint: getTotalTracksHint(),
        });
        return false;
      }
      return false;
    });
  }

  init();
})();
