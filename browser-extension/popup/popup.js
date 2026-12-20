import {
  QUALITY_PRESETS,
  countBasketTracks,
  defaultThumbnailFor,
  describeBasketSelection,
  detectMediaUrl,
  expandBasketItemsForDownload,
  extractMediaUrlsFromText,
  formatAggregateSpeed,
  formatDuration,
  getAudioPresets,
  getPresetById,
  getVideoPresets,
  isMusicBasketItem,
  resolveDefaultPresetId,
} from "../shared/protocol.js";

const appEl = document.getElementById("app");
const bootSplash = document.getElementById("boot-splash");
const contentEl = document.getElementById("content");
const connPill = document.getElementById("conn-pill");
const connText = document.getElementById("conn-text");
const badgeQueue = document.getElementById("badge-queue");
const badgeBasket = document.getElementById("badge-basket");
const flashBar = document.getElementById("flash-bar");
const btnFocusApp = document.getElementById("btn-focus-app");

const state = {
  tab: "page", // "page" | "queue" | "basket" | "settings"
  config: null,
  online: false,
  authed: false,
  appVersion: null,
  tasks: [],
  basket: [],
  activePage: null, // { url, title, channel, thumbnail, detected, playlistItems }
  selectedPresetId: "video_1080_mp4",
  pagePresetTouched: false,
  basketPresetId: "audio_320_mp3",
  basketPresetTouched: false,
  basketSubfolder: "",
  basketQuery: "",
  basketSourceFilter: "all", // "all" | "youtube" | "spotify"
  basketSelectedKeys: new Set(), // boş ise tümü seçili sayılır
  basketSelectionTouched: false,
  basketCollapsedKeys: new Set(),
  basketBulkOpen: false,
  basketBulkText: "",
  pageScope: "single", // "single" | "playlist" (/watch?v=...&list=... sayfalarında)
  pageTracksOpen: true,
  pageSponsorblock: false,
  pageSubtitles: false,
  basketSponsorblock: false,
  basketSubtitles: false,
  manualUrl: "",
  pair: null,
  cookies: null,
};
let pairTimer = null;
let flashTimer = null;
let pollTimer = null;

const SVG = {
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  ext: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
};

function ico(name, size = 14) {
  const filled = name === "play" || name === "pause";
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${
    filled ? "currentColor" : "none"
  }" stroke="${filled ? "none" : "currentColor"}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[name] || ""}</svg>`;
}

function sendMsg(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false, error: "Yanıt alınamadı" });
      }
    });
  });
}

function sendTabMsg(tabId, msg) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, msg, (resp) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(resp || null);
      });
    } catch {
      resolve(null);
    }
  });
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function kindLabel(kind) {
  if (kind === "collection") return "Beğenilen Şarkılar";
  if (kind === "playlist") return "Oynatma Listesi";
  if (kind === "album") return "Albüm";
  if (kind === "track") return "Parça";
  if (kind === "shorts") return "Shorts";
  return "Video";
}

function flash(text, tone = "ok") {
  flashBar.textContent = text;
  flashBar.className = `flash ${tone}`;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    flashBar.className = "flash hidden";
  }, 3200);
}

function syncBasketSelection() {
  const validKeys = new Set(state.basket.map((i) => i.key));
  for (const k of Array.from(state.basketSelectedKeys)) {
    if (!validKeys.has(k)) state.basketSelectedKeys.delete(k);
  }
  if (!state.basketSelectionTouched) {
    state.basketSelectedKeys = new Set(validKeys);
  }
}

async function detectActiveTab() {
  state.pageScope = "single";
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) {
    state.activePage = null;
    return;
  }
  let detected = detectMediaUrl(tab.url);
  const cleanTabTitle = (tab.title || "")
    .replace(/\s*-\s*YouTube(\s*Music)?$/i, "")
    .replace(/\s*\|\s*Spotify$/i, "")
    .trim();

  const isSupportedHost = (() => {
    try {
      const h = new URL(tab.url).hostname.toLowerCase();
      return h === "youtu.be" || h === "youtube.com" || h.endsWith(".youtube.com") || h === "open.spotify.com";
    } catch {
      return false;
    }
  })();

  let domMedia = null;
  let playlistItems = [];
  let totalTracksHint = 0;
  if ((detected || isSupportedHost) && tab.id) {
    const domInfo = await sendTabMsg(tab.id, { type: "PAGE_MEDIA_INFO" });
    if (domInfo?.ok) {
      domMedia = domInfo.media || null;
      playlistItems = Array.isArray(domInfo.playlistItems) ? domInfo.playlistItems : [];
      totalTracksHint = Number(domInfo.totalTracksHint) || 0;
    }
  }

  // Ana sayfa / Keşfet gibi sayfalarda alt çubukta bekleyen (idle) veya çalan parça varsa onu algıla
  if (!detected && domMedia?.url) {
    detected = detectMediaUrl(domMedia.url);
  }

  let thumbnail = domMedia?.thumbnail || defaultThumbnailFor(detected) || "";
  let title = domMedia?.title || cleanTabTitle || detected?.id || "";
  let channel = domMedia?.channel || "";
  const duration = Number.isFinite(domMedia?.duration) ? domMedia.duration : 0;
  const isMusic =
    tab.url.includes("music.youtube.com") ||
    Boolean(domMedia?.theme === "ytmusic") ||
    Boolean(domMedia?.url?.includes("music.youtube.com"));

  // Playlist kapak resmi DOM'da yoksa ilk öğenin küçük resmini kullan
  if (!thumbnail && playlistItems.length > 0) {
    thumbnail = playlistItems[0].thumbnail || "";
  }

  // Spotify veya eksik kapak için arka planda oEmbed sorgula (Beğenilen Şarkılar hariç)
  if (
    detected &&
    detected.kind !== "collection" &&
    (!thumbnail || !title || title === detected.id)
  ) {
    const oembed = await sendMsg({ type: "MEDIA_OEMBED", url: detected.normalizedUrl });
    if (oembed?.ok && oembed.data) {
      if (!thumbnail && oembed.data.thumbnail) thumbnail = oembed.data.thumbnail;
      if ((!title || title === detected.id) && oembed.data.title) title = oembed.data.title;
      if (!channel && oembed.data.channel) channel = oembed.data.channel;
    }
  }

  state.activePage = {
    url: tab.url,
    title,
    channel,
    thumbnail,
    duration,
    isMusic,
    detected,
    playlistItems,
    totalTracksHint,
  };

  if (detected?.source === "youtube") {
    appEl.className = "shell theme-youtube";
    if (isMusic) {
      state.selectedPresetId = resolveDefaultPresetId(state.config, true);
    }
  } else if (detected?.source === "spotify") {
    appEl.className = "shell theme-spotify";
    state.selectedPresetId = resolveDefaultPresetId(state.config, true);
  } else {
    appEl.className = "shell theme-default";
  }
}

async function refreshAll() {
  const [cfgRes, statusRes, basketRes] = await Promise.all([
    sendMsg({ type: "CONFIG_GET" }),
    sendMsg({ type: "BRIDGE_STATUS" }),
    sendMsg({ type: "BASKET_GET" }),
  ]);

  if (cfgRes.ok && cfgRes.data) {
    state.config = cfgRes.data;
    const isMusicPage =
      state.activePage?.detected?.source === "spotify" || Boolean(state.activePage?.isMusic);
    if (!state.pagePresetTouched) {
      state.selectedPresetId = resolveDefaultPresetId(state.config, isMusicPage);
    }
  }

  if (basketRes.ok && Array.isArray(basketRes.data)) {
    state.basket = basketRes.data;
    syncBasketSelection();
    if (!state.basketPresetTouched && state.config) {
      const basketAllMusic =
        state.basket.length > 0 && state.basket.every(isMusicBasketItem);
      state.basketPresetId = resolveDefaultPresetId(state.config, basketAllMusic);
    }
  }

  if (statusRes.ok && statusRes.data) {
    state.online = true;
    state.authed = true;
    state.appVersion = statusRes.data.version;
    state.tasks = statusRes.data.tasks || [];
    if (statusRes.data.settings) {
      state.pageSponsorblock = Boolean(statusRes.data.settings.sponsorblock_default);
      state.pageSubtitles = Boolean(statusRes.data.settings.download_subtitles);
      state.basketSponsorblock = Boolean(statusRes.data.settings.sponsorblock_default);
      state.basketSubtitles = Boolean(statusRes.data.settings.download_subtitles);
    }
  } else if (statusRes.code === "UNAUTHORIZED" || statusRes.code === "NO_TOKEN") {
    const h = await sendMsg({ type: "BRIDGE_HEALTH" });
    state.online = Boolean(h.ok);
    state.authed = false;
    state.appVersion = h.data?.version || null;
    state.tasks = [];
  } else {
    state.online = false;
    state.authed = false;
    state.tasks = [];
  }

  if (state.authed) {
    const c = await sendMsg({ type: "COOKIES_STATUS" });
    state.cookies = c.ok ? c.data : null;
  } else {
    state.cookies = null;
  }

  updateChromeIndicators();
  render();
}

function startPairTimer() {
  if (pairTimer) clearInterval(pairTimer);
  pairTimer = setInterval(async () => {
    const res = await sendMsg({ type: "PAIR_STATE" });
    const st = res.ok ? res.data : null;
    if (st && st.status === "pending") {
      state.pair = st;
      render();
      return;
    }
    clearInterval(pairTimer);
    pairTimer = null;
    state.pair = null;
    sendMsg({ type: "PAIR_CANCEL" });
    if (st?.status === "approved") {
      flash("Masaüstü uygulamasına bağlandı!", "ok");
    } else if (st?.status === "denied") {
      flash("Eşleştirme uygulamada reddedildi.", "err");
    } else {
      flash("Eşleştirme süresi doldu, tekrar deneyin.", "err");
    }
    refreshAll();
  }, 1000);
}

function renderPairCard() {
  if (state.authed) {
    return `
    <div class="card">
      <div class="label">Masaüstü bağlantısı</div>
      <p style="font-size:11px;color:var(--muted);">CrabDL uygulamasına bağlı. Anahtar kopyalamanız gerekmedi.</p>
    </div>`;
  }
  if (state.pair?.status === "pending") {
    return `
    <div class="card">
      <div class="label">Onay bekleniyor</div>
      <p style="font-size:11px;color:var(--muted);">CrabDL penceresinde bu kodun aynısını görüp <strong>İzin ver</strong> deyin:</p>
      <div class="mono" style="font-size:26px;font-weight:700;letter-spacing:.18em;text-align:center;padding:6px 0;user-select:text;">${escapeHtml(state.pair.code)}</div>
    </div>`;
  }
  return `
    <div class="card">
      <div class="label">Tek tıkla bağlan</div>
      <p style="font-size:11px;color:var(--muted);">CrabDL uygulamasında çıkan pencerede kodu onaylayın. Anahtar kopyalamak gerekmez.</p>
      <button class="btn-primary" data-act="pair-auto">${ico("link", 14)} Uygulamaya bağlan</button>
    </div>`;
}

function renderCookieCard() {
  if (!state.authed) return "";
  const c = state.cookies;
  const on = Boolean(c?.shareCookies && c?.permitted);
  const app = c?.app;
  const info = on
    ? `<p style="font-size:11px;color:var(--muted);">Paylaşılıyor${app?.present ? `: ${escapeHtml(app.count)} çerez` : ""}${app?.present && !app.signed_in ? ". YouTube'da oturum açık görünmüyor." : "."}</p>
       <button class="btn-sec" data-act="cookie-stop">Paylaşımı durdur ve sil</button>`
    : `<button class="btn-primary" data-act="cookie-share">YouTube oturumunu paylaş</button>`;
  return `
    <div class="card">
      <div class="label">Gizli ve yaşa kısıtlı videolar</div>
      <p style="font-size:11px;color:var(--muted);">
        Hesabınızın izleyebildiği gizli, yaşa kısıtlı ve üyelere özel videoları indirmek için YouTube oturum çerezleriniz
        <strong>yalnızca bu bilgisayardaki uygulamayla</strong> paylaşılır. Hiçbir sunucuya gönderilmez, istediğiniz zaman silebilirsiniz.
      </p>
      ${info}
    </div>`;
}

function updateChromeIndicators() {
  if (state.online && state.authed) {
    connPill.className = "conn-pill online";
    connText.textContent = `Bağlı · v${state.appVersion || "0.3.1"}`;
  } else if (state.online) {
    connPill.className = "conn-pill warn";
    connText.textContent = "Eşleştirme Gerekli";
  } else {
    connPill.className = "conn-pill offline";
    connText.textContent = "Masaüstü Çevrimdışı";
  }

  const activeCount = state.tasks.filter(
    (t) => t.status === "downloading" || t.status === "queued"
  ).length;
  badgeQueue.textContent = String(activeCount);
  badgeQueue.classList.toggle("hidden", activeCount === 0);

  const totalBasketTracks = countBasketTracks(state.basket);
  badgeBasket.textContent = String(totalBasketTracks);
  badgeBasket.classList.toggle("hidden", totalBasketTracks === 0);

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.tab);
  });
}

// ========================
// Sekme Görünümleri
// ========================

function renderPageTab() {
  const detected = state.activePage?.detected;

  if (!detected) {
    return `
      <div class="card">
        <div class="label">Hızlı bağlantı yapıştır (YouTube / Spotify)</div>
        <input id="manual-url" class="input" placeholder="https://www.youtube.com/watch?v=... veya Spotify bağlantısı" value="${escapeHtml(state.manualUrl)}" />
        <div class="preset-grid">
          ${QUALITY_PRESETS.slice(0, 6)
            .map(
              (p) => `
            <button class="preset-btn ${state.selectedPresetId === p.id ? "active" : ""}" data-preset="${p.id}">
              <span>${escapeHtml(p.labelTr)}</span>
            </button>`
            )
            .join("")}
        </div>
        <button class="btn-primary" data-act="manual-download">${ico("download", 14)} Hemen İndir</button>
        <div class="btn-row">
          <button class="btn-sec" data-act="manual-analyze">${ico("search", 13)} Uygulamada Aç</button>
          <button class="btn-sec" data-act="manual-basket">${ico("bag", 13)} Sepete Ekle</button>
        </div>
      </div>

      <div class="shortcut-hint">
        <span>Hızlı İndirme Kısayolu</span>
        <strong class="mono">Alt + Shift + D</strong>
      </div>
      <div class="shortcut-hint">
        <span>Sepete Ekleme Kısayolu</span>
        <strong class="mono">Alt + Shift + B</strong>
      </div>
    `;
  }

  const isSpotify = detected.source === "spotify";
  const isMusic = Boolean(state.activePage.isMusic);
  const isCollection = detected.kind === "collection";
  const thumb = state.activePage.thumbnail || defaultThumbnailFor(detected);
  const playlistItems = state.activePage.playlistItems || [];
  const totalTracksHint = state.activePage.totalTracksHint || 0;
  const itemUnit = isSpotify || isMusic ? "parça" : "video";
  const hasWatchListChoice =
    detected.kind === "video" && Boolean(detected.hasPlaylist && detected.playlistUrl);
  const isDedicatedListPage =
    detected.kind === "playlist" || detected.kind === "album" || isCollection;
  const isPlaylistAction =
    isDedicatedListPage || (hasWatchListChoice && state.pageScope === "playlist");
  const selectedPreset = getPresetById(state.selectedPresetId);
  const countBadge =
    playlistItems.length > 0
      ? totalTracksHint > playlistItems.length
        ? `${playlistItems.length}/${totalTracksHint} ${itemUnit}`
        : `${playlistItems.length} ${itemUnit}`
      : "";

  return `
    <div class="card">
      <div class="media-row">
        ${
          thumb
            ? `<img class="media-thumb ${isSpotify || isMusic ? "square" : ""}" src="${escapeHtml(thumb)}" alt="" />`
            : `<div class="media-thumb placeholder ${isSpotify || isMusic ? "square" : ""}">${ico(isSpotify || isMusic ? "music" : "list", 18)}</div>`
        }
        <div class="media-info">
          <div class="media-title" title="${escapeHtml(state.activePage.title)}">${escapeHtml(state.activePage.title || detected.id)}</div>
          <div class="media-meta">
            <span class="badge ${isSpotify ? "sp" : "yt"}">${isSpotify ? "Spotify" : isMusic ? "YT Music" : "YouTube"}</span>
            <span>${escapeHtml(kindLabel(detected.kind))}</span>
            ${state.activePage.channel ? `<span>· ${escapeHtml(state.activePage.channel)}</span>` : ""}
            ${countBadge ? `<span>· ${escapeHtml(countBadge)}</span>` : ""}
          </div>
        </div>
      </div>

      ${
        hasWatchListChoice
          ? `<div class="scope-seg" role="group">
              <button class="${state.pageScope === "single" ? "active" : ""}" data-pscope="single">
                ${isMusic ? "Yalnızca bu parça" : "Yalnızca bu video"}
              </button>
              <button class="${state.pageScope === "playlist" ? "active" : ""}" data-pscope="playlist">
                Tüm liste
              </button>
            </div>`
          : ""
      }

      ${
        isDedicatedListPage && playlistItems.length > 0
          ? `<div class="page-tracks-box">
              <div class="page-tracks-head" data-act="toggle-page-tracks">
                <span>Liste içeriği (${playlistItems.length}${totalTracksHint > playlistItems.length ? `/${totalTracksHint}` : ""} ${itemUnit})</span>
                <span>${state.pageTracksOpen ? "Gizle" : "Göster"}</span>
              </div>
              ${
                state.pageTracksOpen
                  ? `<div class="page-tracks-list">
                      ${playlistItems
                        .map(
                          (t, idx) => `
                        <div class="basket-track-row">
                          <span class="basket-track-idx">${idx + 1}.</span>
                          <span class="basket-track-name" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</span>
                          ${t.duration > 0 ? `<span class="basket-track-dur">${escapeHtml(formatDuration(t.duration))}</span>` : ""}
                        </div>`
                        )
                        .join("")}
                    </div>`
                  : ""
              }
            </div>`
          : ""
      }

      <div class="label">Kalite ve biçim</div>
      <div class="preset-grid">
        ${QUALITY_PRESETS.map(
          (p) => `
          <button class="preset-btn ${state.selectedPresetId === p.id ? "active" : ""}" data-preset="${p.id}">
            <span>${escapeHtml(p.labelTr)}</span>
          </button>`
        ).join("")}
      </div>

      <div class="opt-row">
        <button class="opt-pill ${state.pageSponsorblock ? "on" : ""}" data-act="toggle-page-sb">SponsorBlock</button>
        ${
          selectedPreset.format_type === "video"
            ? `<button class="opt-pill ${state.pageSubtitles ? "on" : ""}" data-act="toggle-page-sub">Altyazı göm</button>`
            : ""
        }
      </div>

      <button class="btn-primary" data-act="page-download" ${isCollection && playlistItems.length === 0 ? "disabled" : ""}>
        ${ico("download", 14)} ${
          isCollection
            ? `Beğenilen ${playlistItems.length} Parçayı İndir`
            : isDedicatedListPage && playlistItems.length > 0
            ? `Yalnızca Bu Listeyi İndir (${playlistItems.length} ${itemUnit})`
            : isPlaylistAction
            ? "Yalnızca Bu Listeyi İndir"
            : "Hemen İndir (Arka Planda)"
        }
      </button>

      ${
        isCollection
          ? `<button class="btn-sec" data-act="page-basket" style="width:100%;" ${playlistItems.length === 0 ? "disabled" : ""}>
              ${ico("bag", 13)} Sepete Ekle (${playlistItems.length} parça)
            </button>`
          : `<div class="btn-row">
              <button class="btn-sec" data-act="page-analyze">${ico("search", 13)} Uygulamada Seç</button>
              <button class="btn-sec" data-act="page-basket">${ico("bag", 13)} ${isDedicatedListPage && playlistItems.length > 0 ? `Sepete Ekle (${playlistItems.length})` : "Sepete Ekle"}</button>
            </div>`
      }

      ${
        !isCollection && playlistItems.length > 0
          ? `<button class="btn-sec" data-act="page-basket-playlist" style="width:100%;">
              ${ico("list", 13)} ${playlistItems.length} ${itemUnit === "parça" ? "parçayı" : "videoyu"} tek tek sepete ekle
            </button>`
          : ""
      }

      ${
        totalTracksHint > playlistItems.length
          ? `<div style="font-size:10.5px;color:var(--muted);line-height:1.35;">
              Sayfayı aşağı kaydırdıkça listedeki diğer parçalar da toplanır (${playlistItems.length}/${totalTracksHint}).
            </div>`
          : ""
      }
    </div>

    ${
      !state.authed
        ? `<div class="card" style="border-color:rgba(245,158,11,0.35);">
            <div style="font-size:11.5px;color:#fcd34d;font-weight:700;">
              Masaüstü bağlantısı eşleştirilmemiş. Ayarlar sekmesinden tek tıkla bağlanabilirsiniz.
            </div>
            <button class="btn-sec" data-goto="settings">${ico("gear", 13)} Eşleştirmeyi Aç</button>
          </div>`
        : ""
    }
  `;
}

function renderQueueTab() {
  if (!state.authed) {
    return `
      <div class="empty">
        <div class="empty-title">${state.online ? "Eşleştirme Bekleniyor" : "CrabDL Kapalı"}</div>
        <p style="font-size:11.5px;">Canlı indirme kuyruğunu yönetmek için Ayarlar sekmesinden masaüstü uygulamasına bağlanın.</p>
        <button class="btn-sec" data-goto="settings" style="margin-top:6px;">${ico("gear", 13)} Ayarları Aç</button>
      </div>
    `;
  }

  if (state.tasks.length === 0) {
    return `
      <div class="empty">
        <div class="empty-title">İndirme kuyruğu boş</div>
        <p style="font-size:11.5px;">Bir YouTube veya Spotify sayfasından indirme başlattığınızda canlı hız ve ilerleme burada akar.</p>
      </div>
    `;
  }

  const speed = formatAggregateSpeed(state.tasks);

  return `
    ${
      speed
        ? `<div class="row-between card" style="flex-direction:row;padding:8px 12px;">
            <span class="label">Toplam Hız</span>
            <span class="mono" style="font-weight:800;color:#93c5fd;">${escapeHtml(speed)}</span>
          </div>`
        : ""
    }

    ${state.tasks
      .map((t) => {
        const pct = Math.min(100, Math.max(0, Math.round(t.percent || 0)));
        const barClass =
          t.status === "completed"
            ? "done"
            : t.status === "paused"
            ? "paused"
            : "";
        return `
          <div class="task-item">
            <div class="row-between">
              <div class="media-title" style="font-size:12px;-webkit-line-clamp:1;" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</div>
              <span class="badge">${escapeHtml(t.ext)}</span>
            </div>

            <div class="progress-track">
              <div class="progress-fill ${barClass}" style="width:${t.status === "completed" ? 100 : pct}%"></div>
            </div>

            <div class="row-between" style="font-size:10.5px;color:var(--muted);">
              <span>
                ${
                  t.status === "completed"
                    ? "Tamamlandı"
                    : t.status === "paused"
                    ? `Duraklatıldı (%${pct})`
                    : t.status === "error"
                    ? escapeHtml(t.error_message || "Hata")
                    : t.status === "queued"
                    ? "Sırada..."
                    : `%${pct}${t.speed ? " · " + escapeHtml(t.speed) : ""}${t.eta ? " · ETA " + escapeHtml(t.eta) : ""}`
                }
              </span>
              <div style="display:flex;gap:4px;">
                ${
                  t.status === "downloading" || t.status === "queued"
                    ? `<button class="icon-mini" data-tact="pause" data-tid="${escapeHtml(t.id)}" title="Duraklat">${ico("pause", 12)}</button>
                       <button class="icon-mini danger" data-tact="cancel" data-tid="${escapeHtml(t.id)}" title="İptal">${ico("x", 12)}</button>`
                    : t.status === "paused"
                    ? `<button class="icon-mini accent" data-tact="resume" data-tid="${escapeHtml(t.id)}" title="Devam et">${ico("play", 12)}</button>
                       <button class="icon-mini danger" data-tact="cancel" data-tid="${escapeHtml(t.id)}" title="İptal">${ico("x", 12)}</button>`
                    : t.status === "completed" && t.output_path
                    ? `<button class="icon-mini accent" data-open="${escapeHtml(t.output_path)}" title="Klasörde aç">${ico("folder", 12)}</button>
                       <button class="icon-mini danger" data-tact="remove" data-tid="${escapeHtml(t.id)}" title="Kaldır">${ico("trash", 12)}</button>`
                    : `<button class="icon-mini accent" data-tact="retry" data-tid="${escapeHtml(t.id)}" title="Tekrar dene">${ico("retry", 12)}</button>
                       <button class="icon-mini danger" data-tact="remove" data-tid="${escapeHtml(t.id)}" title="Kaldır">${ico("trash", 12)}</button>`
                }
              </div>
            </div>
          </div>
        `;
      })
      .join("")}
  `;
}

function getFilteredBasket() {
  const q = state.basketQuery.trim().toLowerCase();
  return state.basket.filter((item) => {
    if (state.basketSourceFilter !== "all" && item.source !== state.basketSourceFilter) {
      return false;
    }
    if (!q) return true;
    const matchMain =
      (item.title || "").toLowerCase().includes(q) ||
      (item.channel || "").toLowerCase().includes(q) ||
      (item.url || "").toLowerCase().includes(q);
    if (matchMain) return true;
    if (Array.isArray(item.tracks)) {
      return item.tracks.some(
        (t) =>
          (t.title || "").toLowerCase().includes(q) ||
          (t.channel || "").toLowerCase().includes(q)
      );
    }
    return false;
  });
}

function renderBulkPasteBox() {
  if (!state.basketBulkOpen) return "";
  return `
    <div class="card">
      <div class="row-between">
        <span class="label">Toplu bağlantı yapıştır</span>
        <button class="icon-mini" data-act="basket-bulk-toggle" title="Kapat">${ico("x", 12)}</button>
      </div>
      <textarea id="basket-bulk-text" class="textarea" placeholder="Birden fazla YouTube veya Spotify bağlantısını satır satır yapıştırın...">${escapeHtml(state.basketBulkText)}</textarea>
      <button class="btn-primary" data-act="basket-bulk-apply">${ico("plus", 14)} Bağlantıları Sepete Ekle</button>
    </div>
  `;
}

function renderBasketTab() {
  if (state.basket.length === 0) {
    return `
      <div class="empty">
        <div class="empty-title">Toplu İndirme Sepeti Boş</div>
        <p style="font-size:11.5px;">YouTube ve Spotify'da gezerken beğendiğiniz içerikleri "+" düğmesiyle veya <strong class="mono">Alt+Shift+B</strong> ile burada toplayabilirsiniz.</p>
        <button class="btn-sec" data-act="basket-bulk-toggle" style="margin-top:6px;">${ico("paste", 13)} Toplu Bağlantı Yapıştır</button>
      </div>
      ${renderBulkPasteBox()}
    `;
  }

  const filtered = getFilteredBasket();
  const selectedItems = state.basket.filter((i) => state.basketSelectedKeys.has(i.key));
  const selectedCount = selectedItems.length;
  const totalTrackCount = countBasketTracks(state.basket);
  const selectedTrackCount = countBasketTracks(selectedItems);
  const ytTrackCount = countBasketTracks(state.basket.filter((i) => i.source === "youtube"));
  const spTrackCount = countBasketTracks(state.basket.filter((i) => i.source === "spotify"));
  const allSelected = selectedCount === state.basket.length && state.basket.length > 0;
  const basketPreset = getPresetById(state.basketPresetId);
  const basketCopy = describeBasketSelection(state.basket, selectedItems, basketPreset);
  const qLower = state.basketQuery.trim().toLowerCase();

  return `
    <div class="card">
      <div class="row-between">
        <span class="label">Sepet (${selectedTrackCount}/${totalTrackCount} ${basketCopy.contentUnitLower} seçili)</span>
        <div style="display:flex;gap:4px;">
          <button class="icon-mini" data-act="basket-bulk-toggle" title="Toplu bağlantı yapıştır">${ico("paste", 12)}</button>
          <button class="icon-mini" data-act="basket-copy-urls" title="Bağlantıları kopyala">${ico("copy", 12)}</button>
          <button class="icon-mini danger" data-act="basket-clear" title="Sepeti temizle">${ico("trash", 12)}</button>
        </div>
      </div>

      <div class="chip-row">
        ${QUALITY_PRESETS.map(
          (p) => `
          <button class="chip-btn ${state.basketPresetId === p.id ? "active" : ""}" data-bpreset="${p.id}">
            ${escapeHtml(p.shortBadge)}
          </button>`
        ).join("")}
      </div>

      <div class="opt-row">
        <button class="opt-pill ${state.basketSponsorblock ? "on" : ""}" data-act="toggle-basket-sb">SponsorBlock</button>
        ${
          basketPreset.format_type === "video"
            ? `<button class="opt-pill ${state.basketSubtitles ? "on" : ""}" data-act="toggle-basket-sub">Altyazı</button>`
            : ""
        }
      </div>

      <input id="basket-folder" class="input" placeholder="İsteğe bağlı klasör adı (ör. Yolculuk Listem)" value="${escapeHtml(state.basketSubfolder)}" />

      <button class="btn-primary" data-act="basket-download-selected" ${selectedCount === 0 ? "disabled" : ""}>
        ${ico("download", 14)} ${
          selectedCount === state.basket.length
            ? `Tüm Sepeti İndir (${selectedTrackCount} ${basketCopy.actionUnitTitle} · ${escapeHtml(basketPreset.shortBadge)})`
            : `Seçilenleri İndir (${selectedTrackCount} ${basketCopy.actionUnitTitle} · ${escapeHtml(basketPreset.shortBadge)})`
        }
      </button>
    </div>

    ${renderBulkPasteBox()}

    <div class="basket-toolbar">
      <input id="basket-search" class="basket-search" placeholder="${escapeHtml(basketCopy.searchPlaceholder)}" value="${escapeHtml(state.basketQuery)}" />
      <button class="filter-pill ${allSelected ? "active" : ""}" data-act="basket-toggle-all">
        ${allSelected ? "Seçimi Kaldır" : "Tümünü Seç"}
      </button>
    </div>

    <div class="filter-pills">
      <button class="filter-pill ${state.basketSourceFilter === "all" ? "active" : ""}" data-bfilter="all">Tümü (${totalTrackCount})</button>
      <button class="filter-pill ${state.basketSourceFilter === "youtube" ? "active" : ""}" data-bfilter="youtube">YouTube (${ytTrackCount})</button>
      <button class="filter-pill ${state.basketSourceFilter === "spotify" ? "active" : ""}" data-bfilter="spotify">Spotify (${spTrackCount})</button>
    </div>

    ${
      filtered.length === 0
        ? `<div class="empty" style="padding:18px;"><p style="font-size:11.5px;">Aramanızla eşleşen öğe bulunamadı.</p></div>`
        : filtered
            .map((item) => {
              const isSp = item.source === "spotify";
              const isSquare = isSp || Boolean(item.isMusic) || (item.url || "").includes("music.youtube.com");
              const isSelected = state.basketSelectedKeys.has(item.key);
              const tracks = Array.isArray(item.tracks) ? item.tracks : [];
              const hasTracks = tracks.length > 0;
              const isExpanded = hasTracks && !state.basketCollapsedKeys.has(item.key);
              const titleMatches =
                !qLower ||
                (item.title || "").toLowerCase().includes(qLower) ||
                (item.channel || "").toLowerCase().includes(qLower);
              const visibleTracks = hasTracks
                ? tracks
                    .map((t, idx) => ({ ...t, _idx: idx }))
                    .filter(
                      (t) =>
                        titleMatches ||
                        (t.title || "").toLowerCase().includes(qLower) ||
                        (t.channel || "").toLowerCase().includes(qLower)
                    )
                : [];
              const thumb =
                item.thumbnail ||
                defaultThumbnailFor({
                  source: item.source,
                  kind: item.kind,
                  id: item.id || item.key.split(":")[2],
                });
              return `
                <div class="basket-card ${isSelected ? "selected" : ""}">
                  <div class="basket-card-head">
                    <input type="checkbox" class="basket-check" data-bcheck="${escapeHtml(item.key)}" ${isSelected ? "checked" : ""} />
                    <div class="basket-thumb-wrap ${isSquare ? "square" : ""}">
                      ${
                        thumb
                          ? `<img class="basket-thumb-img" src="${escapeHtml(thumb)}" alt="" loading="lazy" />`
                          : ico(isSquare ? "music" : "list", 15)
                      }
                      <span class="basket-src-dot ${isSp ? "sp" : ""}"></span>
                    </div>
                    <div class="media-info">
                      <div class="media-title" style="font-size:11.5px;" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
                      <div class="media-meta" style="font-size:10.5px;">
                        <span>${escapeHtml(item.channel || kindLabel(item.kind))}</span>
                        ${
                          hasTracks
                            ? `<button class="basket-count-pill" data-btoggle="${escapeHtml(item.key)}" title="${isSquare ? "Parça listesini aç/kapat" : "Video listesini aç/kapat"}">${tracks.length} ${isSquare ? "parça" : "video"} ${isExpanded ? "▴" : "▾"}</button>`
                            : item.duration > 0
                            ? `<span>· ${escapeHtml(formatDuration(item.duration))}</span>`
                            : ""
                        }
                      </div>
                    </div>
                    <div class="basket-actions">
                      <button class="icon-mini accent" data-bdl="${escapeHtml(item.key)}" title="Yalnızca bunu indir">${ico("download", 12)}</button>
                      <button class="icon-mini" data-bopen="${escapeHtml(item.url)}" title="Sekmede aç">${ico("ext", 12)}</button>
                      <button class="icon-mini danger" data-brem="${escapeHtml(item.key)}" title="Sepetten çıkar">${ico("x", 12)}</button>
                    </div>
                  </div>
                  ${
                    isExpanded
                      ? `<div class="basket-tracks">
                          ${visibleTracks
                            .map(
                              (t) => `
                            <div class="basket-track-row">
                              <span class="basket-track-idx">${t._idx + 1}.</span>
                              <span class="basket-track-name" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</span>
                              ${t.duration > 0 ? `<span class="basket-track-dur">${escapeHtml(formatDuration(t.duration))}</span>` : ""}
                              <button class="basket-track-x" data-brem-track="${escapeHtml(item.key)}" data-tidx="${t._idx}" title="${isSquare ? "Bu parçayı çıkar" : "Bu videoyu çıkar"}">${ico("x", 10)}</button>
                            </div>`
                            )
                            .join("")}
                        </div>`
                      : ""
                  }
                </div>
              `;
            })
            .join("")
    }
  `;
}

function renderSettingsTab() {
  const cfg = state.config || {};
  return `
    ${renderPairCard()}
    ${renderCookieCard()}
    <div class="card">
      <div class="label">Elle eşleştirme (isteğe bağlı)</div>
      <p style="font-size:11px;color:var(--muted);">
        CrabDL Masaüstü → Ayarlar → Tarayıcı Köprüsü → <strong>Eşleştirme Kodunu Kopyala</strong> yapıp aşağıya yapıştırın:
      </p>
      <input id="pair-input" class="input mono" placeholder="crabdl-pair:{&quot;port&quot;:47821,&quot;token&quot;:&quot;...&quot;}" />
      <button class="btn-primary" data-act="apply-pair">${ico("link", 14)} Eşleştir ve Bağlan</button>
    </div>

    <div class="card">
      <div class="label">Manuel Bağlantı Ayarları</div>
      <div style="display:grid;grid-template-columns:96px 1fr;gap:8px;">
        <div>
          <div style="font-size:10.5px;color:var(--muted);margin-bottom:4px;">Port</div>
          <input id="cfg-port" type="number" class="input mono" value="${escapeHtml(cfg.port || 47821)}" />
        </div>
        <div>
          <div style="font-size:10.5px;color:var(--muted);margin-bottom:4px;">Yetki Anahtarı</div>
          <input id="cfg-token" type="password" class="input mono" value="${escapeHtml(cfg.token || "")}" placeholder="X-Bridge-Token" />
        </div>
      </div>
      <button class="btn-sec" data-act="save-conn">Ayarları Kaydet ve Test Et</button>
    </div>

    <div class="card">
      <div class="label">Davranış ve Görünüm</div>
      <div class="switch-row">
        <div>
          <div>Sayfa İçi Yüzen Dock</div>
          <div style="font-size:10.5px;color:var(--muted);">YouTube ve Spotify köşesinde hızlı kontrol</div>
        </div>
        <input id="cfg-widget" type="checkbox" ${cfg.showFloatingWidget !== false ? "checked" : ""} />
      </div>
      <div class="switch-row">
        <div>
          <div>Küçük Resimde Sepete Ekle</div>
          <div style="font-size:10.5px;color:var(--muted);">YouTube listelerinde video kapağına gelince + görünür</div>
        </div>
        <input id="cfg-thumbs" type="checkbox" ${cfg.showThumbnailButtons !== false ? "checked" : ""} />
      </div>
      <div class="switch-row">
        <div>
          <div>Tam Ekranda Otomatik Gizle</div>
          <div style="font-size:10.5px;color:var(--muted);">Video izlerken kenarda görünmez</div>
        </div>
        <input id="cfg-fs" type="checkbox" ${cfg.autoHideFullscreen !== false ? "checked" : ""} />
      </div>
      <div class="switch-row">
        <div>
          <div>Tarayıcı Bildirimleri</div>
          <div style="font-size:10.5px;color:var(--muted);">İndirme ve sepet bildirimlerini göster</div>
        </div>
        <input id="cfg-notif" type="checkbox" ${cfg.showNotifications !== false ? "checked" : ""} />
      </div>

      <div>
        <div style="font-size:10.5px;color:var(--muted);margin-bottom:4px;">Varsayılan Video Kalitesi</div>
        <select id="cfg-default-video-preset" class="select">
          ${getVideoPresets()
            .map(
              (p) =>
                `<option value="${p.id}" ${resolveDefaultPresetId(cfg, false) === p.id ? "selected" : ""}>${escapeHtml(p.labelTr)}</option>`
            )
            .join("")}
        </select>
      </div>

      <div>
        <div style="font-size:10.5px;color:var(--muted);margin-bottom:4px;">Varsayılan Ses Kalitesi (Tüm Platformlar)</div>
        <select id="cfg-default-audio-preset" class="select">
          ${getAudioPresets()
            .map(
              (p) =>
                `<option value="${p.id}" ${resolveDefaultPresetId(cfg, true) === p.id ? "selected" : ""}>${escapeHtml(p.labelTr)}</option>`
            )
            .join("")}
        </select>
      </div>
    </div>
  `;
}

function render() {
  if (state.tab === "page") contentEl.innerHTML = renderPageTab();
  else if (state.tab === "queue") contentEl.innerHTML = renderQueueTab();
  else if (state.tab === "basket") contentEl.innerHTML = renderBasketTab();
  else contentEl.innerHTML = renderSettingsTab();

  bindContentEvents();
}

function bindContentEvents() {
  const manualInput = document.getElementById("manual-url");
  if (manualInput) {
    manualInput.addEventListener("input", (e) => {
      state.manualUrl = e.target.value;
    });
  }

  const basketFolderEl = document.getElementById("basket-folder");
  if (basketFolderEl) {
    basketFolderEl.addEventListener("input", (e) => {
      state.basketSubfolder = e.target.value;
    });
  }

  const basketSearchEl = document.getElementById("basket-search");
  if (basketSearchEl) {
    basketSearchEl.addEventListener("input", (e) => {
      state.basketQuery = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const refreshed = document.getElementById("basket-search");
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(pos, pos);
      }
    });
  }

  const bulkTextEl = document.getElementById("basket-bulk-text");
  if (bulkTextEl) {
    bulkTextEl.addEventListener("input", (e) => {
      state.basketBulkText = e.target.value;
    });
  }

  contentEl.querySelectorAll("[data-bcheck]").forEach((box) => {
    box.addEventListener("change", (e) => {
      const key = e.target.dataset.bcheck;
      state.basketSelectionTouched = true;
      if (e.target.checked) state.basketSelectedKeys.add(key);
      else state.basketSelectedKeys.delete(key);
      render();
    });
  });

  const cfgWidget = document.getElementById("cfg-widget");
  const cfgThumbs = document.getElementById("cfg-thumbs");
  const cfgFs = document.getElementById("cfg-fs");
  const cfgNotif = document.getElementById("cfg-notif");
  const cfgVideoPreset = document.getElementById("cfg-default-video-preset");
  const cfgAudioPreset = document.getElementById("cfg-default-audio-preset");

  cfgWidget?.addEventListener("change", async (e) => {
    await sendMsg({ type: "CONFIG_SET", payload: { showFloatingWidget: e.target.checked } });
    flash("Tercih kaydedildi", "ok");
  });
  cfgThumbs?.addEventListener("change", async (e) => {
    await sendMsg({ type: "CONFIG_SET", payload: { showThumbnailButtons: e.target.checked } });
    flash("Tercih kaydedildi", "ok");
  });
  cfgFs?.addEventListener("change", async (e) => {
    await sendMsg({ type: "CONFIG_SET", payload: { autoHideFullscreen: e.target.checked } });
    flash("Tercih kaydedildi", "ok");
  });
  cfgNotif?.addEventListener("change", async (e) => {
    await sendMsg({ type: "CONFIG_SET", payload: { showNotifications: e.target.checked } });
    flash("Tercih kaydedildi", "ok");
  });
  cfgVideoPreset?.addEventListener("change", async (e) => {
    const val = e.target.value;
    state.config = { ...(state.config || {}), defaultPresetId: val };
    const isMusicPage =
      state.activePage?.detected?.source === "spotify" || Boolean(state.activePage?.isMusic);
    if (!isMusicPage && getPresetById(state.selectedPresetId).format_type === "video") {
      state.selectedPresetId = val;
      state.pagePresetTouched = false;
    }
    const basketAllMusic = state.basket.length > 0 && state.basket.every(isMusicBasketItem);
    if (!state.basketPresetTouched && !basketAllMusic) {
      state.basketPresetId = val;
    }
    await sendMsg({ type: "CONFIG_SET", payload: { defaultPresetId: val } });
    flash("Varsayılan video kalitesi güncellendi", "ok");
  });
  cfgAudioPreset?.addEventListener("change", async (e) => {
    const val = e.target.value;
    state.config = { ...(state.config || {}), defaultAudioPresetId: val };
    const isMusicPage =
      state.activePage?.detected?.source === "spotify" || Boolean(state.activePage?.isMusic);
    if (isMusicPage || getPresetById(state.selectedPresetId).format_type === "audio") {
      state.selectedPresetId = val;
      state.pagePresetTouched = false;
    }
    const basketAllMusic = state.basket.length > 0 && state.basket.every(isMusicBasketItem);
    if (
      (!state.basketPresetTouched && basketAllMusic) ||
      getPresetById(state.basketPresetId).format_type === "audio"
    ) {
      state.basketPresetId = val;
    }
    await sendMsg({ type: "CONFIG_SET", payload: { defaultAudioPresetId: val } });
    flash("Varsayılan ses kalitesi güncellendi", "ok");
  });
}

// Global Click Delegation
contentEl.addEventListener("click", async (e) => {
  const el = e.target.closest(
    "[data-act],[data-preset],[data-pscope],[data-bpreset],[data-bfilter],[data-btoggle],[data-brem-track],[data-goto],[data-tact],[data-open],[data-brem],[data-bdl],[data-bopen]"
  );
  if (!el) return;

  if (el.dataset.pscope) {
    state.pageScope = el.dataset.pscope;
    render();
    return;
  }

  if (el.dataset.btoggle) {
    const k = el.dataset.btoggle;
    if (state.basketCollapsedKeys.has(k)) state.basketCollapsedKeys.delete(k);
    else state.basketCollapsedKeys.add(k);
    render();
    return;
  }

  if (el.dataset.bremTrack) {
    const res = await sendMsg({
      type: "BASKET_REMOVE_TRACK",
      key: el.dataset.bremTrack,
      trackIndex: Number(el.dataset.tidx),
    });
    if (res.ok) {
      state.basket = res.data || [];
      syncBasketSelection();
      updateChromeIndicators();
      render();
    }
    return;
  }

  if (el.dataset.goto) {
    state.tab = el.dataset.goto;
    updateChromeIndicators();
    render();
    return;
  }

  if (el.dataset.preset) {
    state.selectedPresetId = el.dataset.preset;
    state.pagePresetTouched = true;
    render();
    return;
  }

  if (el.dataset.bpreset) {
    state.basketPresetId = el.dataset.bpreset;
    state.basketPresetTouched = true;
    render();
    return;
  }

  if (el.dataset.bfilter) {
    state.basketSourceFilter = el.dataset.bfilter;
    render();
    return;
  }

  if (el.dataset.bopen) {
    chrome.tabs.create({ url: el.dataset.bopen });
    return;
  }

  if (el.dataset.brem) {
    const res = await sendMsg({ type: "BASKET_REMOVE", key: el.dataset.brem });
    if (res.ok) {
      state.basket = res.data || [];
      syncBasketSelection();
      updateChromeIndicators();
      render();
    }
    return;
  }

  if (el.dataset.bdl) {
    const item = state.basket.find((i) => i.key === el.dataset.bdl);
    if (!item) return;
    const preset = getPresetById(state.basketPresetId);
    const hasTracks = Array.isArray(item.tracks) && item.tracks.length > 0;
    const res = hasTracks
      ? await sendMsg({
          type: "BRIDGE_BATCH_DOWNLOAD",
          clearBasket: false,
          payload: {
            items: expandBasketItemsForDownload([item]),
            format_type: preset.format_type,
            quality: preset.quality,
            ext: preset.ext,
            subfolder: item.title || null,
            sponsorblock_enabled: state.basketSponsorblock,
            download_subtitles: preset.format_type === "video" ? state.basketSubtitles : false,
          },
        })
      : await sendMsg({
          type: "BRIDGE_DOWNLOAD",
          payload: {
            url: item.url,
            title: item.title,
            channel: item.channel,
            thumbnail: item.thumbnail,
            duration: item.duration,
            format_type: preset.format_type,
            quality: preset.quality,
            ext: preset.ext,
            sponsorblock_enabled: state.basketSponsorblock,
            download_subtitles: preset.format_type === "video" ? state.basketSubtitles : false,
            focus: false,
          },
        });
    if (res.ok) {
      const singleUnit = describeBasketSelection([item], [item], preset).actionUnitLower;
      flash(
        hasTracks
          ? `${item.tracks.length} ${singleUnit} kuyruğa aktarıldı: ${item.title}`
          : `İndirme başlatıldı: ${item.title}`,
        "ok"
      );
      const rem = await sendMsg({ type: "BASKET_REMOVE", key: item.key });
      if (rem.ok) {
        state.basket = rem.data || [];
        syncBasketSelection();
      }
      updateChromeIndicators();
      render();
      setTimeout(refreshAll, 300);
    } else {
      flash(res.error || "İndirme başlatılamadı", "err");
    }
    return;
  }

  if (el.dataset.tact && el.dataset.tid) {
    const res = await sendMsg({
      type: "BRIDGE_TASK_ACTION",
      action: el.dataset.tact,
      taskId: el.dataset.tid,
    });
    if (res.ok) {
      setTimeout(refreshAll, 220);
    } else {
      flash(res.error || "İşlem başarısız", "err");
    }
    return;
  }

  if (el.dataset.open) {
    await sendMsg({ type: "BRIDGE_OPEN_FILE", path: el.dataset.open });
    return;
  }

  const act = el.dataset.act;

  if (act === "toggle-page-tracks") {
    state.pageTracksOpen = !state.pageTracksOpen;
    render();
    return;
  }
  if (act === "toggle-page-sb") {
    state.pageSponsorblock = !state.pageSponsorblock;
    render();
    return;
  }
  if (act === "toggle-page-sub") {
    state.pageSubtitles = !state.pageSubtitles;
    render();
    return;
  }
  if (act === "toggle-basket-sb") {
    state.basketSponsorblock = !state.basketSponsorblock;
    render();
    return;
  }
  if (act === "toggle-basket-sub") {
    state.basketSubtitles = !state.basketSubtitles;
    render();
    return;
  }

  async function downloadCollectedPlaylistItems() {
    const items = state.activePage?.playlistItems || [];
    if (items.length === 0) {
      flash("Sayfada toplanmış parça bulunamadı.", "err");
      return;
    }
    const preset = getPresetById(state.selectedPresetId);
    const res = await sendMsg({
      type: "BRIDGE_BATCH_DOWNLOAD",
      clearBasket: false,
      payload: {
        items: items.map((i) => ({
          url: i.url,
          title: i.title,
          channel: i.channel,
          thumbnail: i.thumbnail,
          duration: i.duration,
        })),
        format_type: preset.format_type,
        quality: preset.quality,
        ext: preset.ext,
        subfolder: state.activePage?.title || null,
        sponsorblock_enabled: state.pageSponsorblock,
        download_subtitles: preset.format_type === "video" ? state.pageSubtitles : false,
      },
    });
    if (res.ok) {
      const isMusicList =
        state.activePage?.detected?.source === "spotify" || Boolean(state.activePage?.isMusic);
      const listUnit =
        preset.format_type === "audio"
          ? isMusicList
            ? "parça"
            : "ses"
          : isMusicList
          ? "öğe"
          : "video";
      flash(`${res.data?.count || items.length} ${listUnit} kuyruğa aktarıldı (${preset.shortBadge})`, "ok");
      state.tab = "queue";
      updateChromeIndicators();
      setTimeout(refreshAll, 300);
    } else {
      flash(res.error || "Toplu indirme başlatılamadı", "err");
    }
  }

  if (act === "page-download-collected") {
    await downloadCollectedPlaylistItems();
    return;
  }

  function resolveActivePageTarget() {
    const detected = state.activePage?.detected;
    if (!detected) return null;
    if (
      detected.kind === "video" &&
      detected.hasPlaylist &&
      detected.playlistUrl &&
      state.pageScope === "playlist"
    ) {
      return detectMediaUrl(detected.playlistUrl) || detected;
    }
    return detected;
  }

  if (act === "page-download" || act === "manual-download") {
    const detected =
      act === "page-download" ? resolveActivePageTarget() : detectMediaUrl(state.manualUrl.trim());
    if (!detected) {
      flash("Geçerli bir YouTube veya Spotify bağlantısı girin.", "err");
      return;
    }
    if (act === "page-download") {
      const items = state.activePage?.playlistItems || [];
      const totalHint = state.activePage?.totalTracksHint || 0;
      const isDedicatedList =
        detected.kind === "collection" ||
        detected.kind === "playlist" ||
        detected.kind === "album";
      const useExactDomTracks =
        detected.kind === "collection" ||
        (isDedicatedList && items.length > 0 && (totalHint === 0 || items.length >= totalHint));
      if (useExactDomTracks) {
        await downloadCollectedPlaylistItems();
        return;
      }
    }
    const preset = getPresetById(state.selectedPresetId);
    const res = await sendMsg({
      type: "BRIDGE_DOWNLOAD",
      payload: {
        url: detected.normalizedUrl,
        title: act === "page-download" ? state.activePage?.title : undefined,
        channel: act === "page-download" ? state.activePage?.channel : undefined,
        thumbnail: act === "page-download" ? state.activePage?.thumbnail : undefined,
        duration: act === "page-download" && state.activePage?.duration ? state.activePage.duration : undefined,
        format_type: preset.format_type,
        quality: preset.quality,
        ext: preset.ext,
        sponsorblock_enabled: state.pageSponsorblock,
        download_subtitles: preset.format_type === "video" ? state.pageSubtitles : false,
        focus: false,
      },
    });
    if (res.ok) {
      flash(`İndirme başlatıldı (${preset.shortBadge})`, "ok");
      state.tab = "queue";
      updateChromeIndicators();
      setTimeout(refreshAll, 300);
    } else {
      flash(res.error || "İndirme başlatılamadı", "err");
    }
    return;
  }

  if (act === "page-analyze" || act === "manual-analyze") {
    const detected =
      act === "page-analyze" ? resolveActivePageTarget() : detectMediaUrl(state.manualUrl.trim());
    if (!detected) {
      flash("Geçerli bir YouTube veya Spotify bağlantısı girin.", "err");
      return;
    }
    const res = await sendMsg({ type: "BRIDGE_ANALYZE", url: detected.normalizedUrl });
    if (res.ok) {
      flash("CrabDL masaüstü uygulamasında açıldı!", "ok");
      window.close();
    } else {
      flash(res.error || "Uygulamaya bağlanılamadı", "err");
    }
    return;
  }

  if (act === "page-basket" || act === "manual-basket") {
    const detected =
      act === "page-basket" ? resolveActivePageTarget() : detectMediaUrl(state.manualUrl.trim());
    if (!detected) {
      flash("Geçerli bir YouTube veya Spotify bağlantısı girin.", "err");
      return;
    }
    const isListTarget =
      detected.kind === "playlist" || detected.kind === "album" || detected.kind === "collection";
    const listTracks =
      act === "page-basket" && isListTarget ? state.activePage?.playlistItems || [] : [];
    const res = await sendMsg({
      type: "BASKET_ADD",
      item: {
        url: detected.normalizedUrl,
        title: act === "page-basket" ? state.activePage?.title : detected.id,
        channel: act === "page-basket" ? state.activePage?.channel : "",
        thumbnail: act === "page-basket" ? state.activePage?.thumbnail : "",
        duration: act === "page-basket" ? state.activePage?.duration || 0 : 0,
        isMusic: act === "page-basket" ? Boolean(state.activePage?.isMusic || detected.source === "spotify") : detected.source === "spotify",
        tracks: listTracks,
      },
    });
    if (res.ok) {
      state.basket = res.data || [];
      if ((res.added || res.updated) && res.data?.[0]?.key) {
        state.basketSelectedKeys.add(res.data[0].key);
      }
      syncBasketSelection();
      updateChromeIndicators();
      const isMusicTarget =
        act === "page-basket"
          ? Boolean(state.activePage?.isMusic || detected.source === "spotify")
          : detected.source === "spotify";
      flash(
        res.added || res.updated
          ? listTracks.length > 0
            ? `Sepete eklendi (${listTracks.length} ${isMusicTarget ? "parça" : "video"})!`
            : "Sepete eklendi!"
          : "Bu öğe zaten sepette.",
        "ok"
      );
    }
    return;
  }

  if (act === "page-basket-playlist") {
    const items = state.activePage?.playlistItems || [];
    if (!items.length) return;
    const isMusicOrSpotify =
      state.activePage?.detected?.source === "spotify" || Boolean(state.activePage?.isMusic);
    const res = await sendMsg({ type: "BASKET_ADD_BULK", items });
    if (res.ok) {
      state.basket = res.data || [];
      state.basketSelectionTouched = false;
      syncBasketSelection();
      updateChromeIndicators();
      flash(
        `${res.addedCount || 0} yeni ${isMusicOrSpotify ? "parça" : "video"} sepete eklendi!`,
        "ok"
      );
    }
    return;
  }

  if (act === "basket-toggle-all") {
    state.basketSelectionTouched = true;
    const allSelected = state.basketSelectedKeys.size === state.basket.length;
    if (allSelected) {
      state.basketSelectedKeys.clear();
    } else {
      state.basketSelectedKeys = new Set(state.basket.map((i) => i.key));
    }
    render();
    return;
  }

  if (act === "basket-bulk-toggle") {
    state.basketBulkOpen = !state.basketBulkOpen;
    render();
    return;
  }

  if (act === "basket-bulk-apply") {
    const found = extractMediaUrlsFromText(state.basketBulkText);
    if (found.length === 0) {
      flash("Metinde geçerli YouTube veya Spotify bağlantısı bulunamadı.", "err");
      return;
    }
    const res = await sendMsg({
      type: "BASKET_ADD_BULK",
      items: found.map((d) => ({ url: d.normalizedUrl, title: d.id })),
    });
    if (res.ok) {
      state.basket = res.data || [];
      state.basketSelectionTouched = false;
      syncBasketSelection();
      state.basketBulkText = "";
      state.basketBulkOpen = false;
      updateChromeIndicators();
      render();
      flash(`${res.addedCount || 0} bağlantı sepete eklendi, başlıklar yükleniyor...`, "ok");
    }
    return;
  }

  if (act === "basket-copy-urls") {
    const chosen = state.basket.filter((i) => state.basketSelectedKeys.has(i.key));
    const expanded = expandBasketItemsForDownload(chosen.length > 0 ? chosen : state.basket);
    const list = expanded.map((i) => i.url).join("\n");
    try {
      await navigator.clipboard.writeText(list);
      flash(`${expanded.length} bağlantı panoya kopyalandı.`, "ok");
    } catch {
      flash("Panoya kopyalanamadı.", "err");
    }
    return;
  }

  if (act === "basket-clear") {
    await sendMsg({ type: "BASKET_CLEAR" });
    state.basket = [];
    state.basketSelectedKeys.clear();
    state.basketSelectionTouched = false;
    updateChromeIndicators();
    render();
    return;
  }

  if (act === "basket-download-selected") {
    const chosen = state.basket.filter((i) => state.basketSelectedKeys.has(i.key));
    if (chosen.length === 0) return;
    const preset = getPresetById(state.basketPresetId);
    const clearAll = chosen.length === state.basket.length;
    const expandedItems = expandBasketItemsForDownload(chosen);
    const autoSubfolder =
      state.basketSubfolder.trim() ||
      (chosen.length === 1 && Array.isArray(chosen[0].tracks) && chosen[0].tracks.length > 0
        ? chosen[0].title
        : null);
    const res = await sendMsg({
      type: "BRIDGE_BATCH_DOWNLOAD",
      clearBasket: clearAll,
      payload: {
        items: expandedItems,
        format_type: preset.format_type,
        quality: preset.quality,
        ext: preset.ext,
        subfolder: autoSubfolder,
        sponsorblock_enabled: state.basketSponsorblock,
        download_subtitles: preset.format_type === "video" ? state.basketSubtitles : false,
      },
    });
    if (res.ok) {
      if (clearAll) {
        state.basket = [];
        state.basketSelectedKeys.clear();
      } else {
        const rem = await sendMsg({
          type: "BASKET_REMOVE_MANY",
          keys: chosen.map((i) => i.key),
        });
        state.basket = rem.ok ? rem.data || [] : state.basket;
      }
      state.basketSelectionTouched = false;
      syncBasketSelection();
      state.tab = "queue";
      const sentCopy = describeBasketSelection(chosen, chosen, preset);
      flash(`${res.data?.count || expandedItems.length} ${sentCopy.actionUnitLower} toplu kuyruğa aktarıldı!`, "ok");
      updateChromeIndicators();
      setTimeout(refreshAll, 350);
    } else {
      flash(res.error || "Toplu indirme başlatılamadı", "err");
    }
    return;
  }

  if (act === "pair-auto") {
    const res = await sendMsg({ type: "PAIR_START" });
    if (res.ok) {
      state.pair = res.data;
      render();
      startPairTimer();
    } else {
      flash(res.error || "Uygulamaya ulaşılamadı. CrabDL uygulamasının açık olduğundan emin olun.", "err");
    }
    return;
  }

  if (act === "cookie-share") {
    let granted = false;
    try {
      granted = await chrome.permissions.request({
        permissions: ["cookies"],
        origins: ["https://*.youtube.com/*"],
      });
    } catch {
      granted = false;
    }
    if (!granted) {
      flash("Çerez izni verilmedi.", "err");
      return;
    }
    const res = await sendMsg({ type: "COOKIES_ENABLE" });
    if (res.ok) {
      const warn = res.data && res.data.signed_in === false;
      flash(
        warn
          ? "Çerezler paylaşıldı ancak YouTube'da oturum açık görünmüyor."
          : `${res.data?.count || 0} çerez uygulamayla paylaşıldı.`,
        warn ? "err" : "ok"
      );
    } else {
      flash(res.error || "Çerezler paylaşılamadı.", "err");
    }
    await refreshAll();
    return;
  }

  if (act === "cookie-stop") {
    await sendMsg({ type: "COOKIES_DISABLE" });
    flash("Paylaşım durduruldu ve uygulamadaki çerezler silindi.", "ok");
    await refreshAll();
    return;
  }

  if (act === "apply-pair") {
    const raw = document.getElementById("pair-input")?.value?.trim();
    if (!raw) {
      flash("Lütfen eşleştirme kodunu yapıştırın.", "err");
      return;
    }
    const res = await sendMsg({ type: "PAIR_APPLY", raw });
    if (res.ok) {
      flash("CrabDL masaüstü uygulamasıyla eşleştirildi!", "ok");
      await refreshAll();
    } else {
      flash(res.error || "Eşleştirme başarısız.", "err");
    }
    return;
  }

  if (act === "save-conn") {
    const port = Number(document.getElementById("cfg-port")?.value || 47821);
    const token = document.getElementById("cfg-token")?.value?.trim() || "";
    await sendMsg({ type: "CONFIG_SET", payload: { port, token } });
    await refreshAll();
    if (state.online && state.authed) {
      flash("Bağlantı doğrulandı!", "ok");
    } else {
      flash("Ayarlar kaydedildi ancak bağlantı doğrulanamadı.", "err");
    }
  }
});

// Sekme butonları
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.tab = btn.dataset.tab;
    updateChromeIndicators();
    render();
  });
});

// Masaüstünü öne getir
btnFocusApp.addEventListener("click", async () => {
  const res = await sendMsg({ type: "BRIDGE_FOCUS" });
  if (!res.ok) {
    flash(res.error || "CrabDL uygulaması kapalı veya eşleştirilmemiş.", "err");
  }
});

// Arka planda oEmbed zenginleştirmesi tamamlanınca sepeti canlı güncelle
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.upd_ext_basket?.newValue) {
    state.basket = Array.isArray(changes.upd_ext_basket.newValue)
      ? changes.upd_ext_basket.newValue
      : [];
    syncBasketSelection();
    updateChromeIndicators();
    if (state.tab === "basket") {
      render();
    }
  }
});

function dismissBootSplash() {
  if (!bootSplash) return;
  bootSplash.classList.add("is-ready");
}

// Başlangıç
(async function bootstrap() {
  const minBoot = new Promise((r) => setTimeout(r, 320));
  const hardTimeout = setTimeout(dismissBootSplash, 2200);
  try {
    await detectActiveTab();
    await refreshAll();
    if (!state.authed) {
      const ps = await sendMsg({ type: "PAIR_STATE" });
      if (ps.ok && ps.data?.status === "pending") {
        state.pair = ps.data;
        startPairTimer();
        render();
      }
    }
    await minBoot;
  } finally {
    clearTimeout(hardTimeout);
    dismissBootSplash();
  }
  pollTimer = setInterval(() => {
    if (state.tab === "queue" || state.tasks.some((t) => t.status === "downloading")) {
      refreshAll();
    }
  }, 1500);
})();

window.addEventListener("unload", () => {
  if (pollTimer) clearInterval(pollTimer);
  if (pairTimer) clearInterval(pairTimer);
});
