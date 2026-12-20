import {
  DEFAULT_EXT_CONFIG,
  addItemToBasket,
  countBasketTracks,
  defaultThumbnailFor,
  describeBasketSelection,
  detectMediaUrl,
  getPresetById,
  isLikelyRawId,
  mergeBasketMetadata,
  parsePairCode,
  removeTrackFromBasketItem,
  resolveDefaultPresetId,
} from "../shared/protocol.js";

const STORAGE_CONFIG_KEY = "upd_ext_config";
const STORAGE_BASKET_KEY = "upd_ext_basket";
const STORAGE_PAIR_KEY = "upd_pair_state";
const ALARM_SYNC = "upd_badge_sync";
const ALARM_COOKIES = "upd_cookie_sync";
const COOKIE_SYNC_MIN_MS = 10 * 60 * 1000;
const COOKIE_PERMISSION = {
  permissions: ["cookies"],
  origins: ["https://*.youtube.com/*"],
};

// ========================
// Depolama Yardımcıları
// ========================

async function getConfig() {
  const data = await chrome.storage.local.get(STORAGE_CONFIG_KEY);
  return { ...DEFAULT_EXT_CONFIG, ...(data[STORAGE_CONFIG_KEY] || {}) };
}

async function saveConfig(patch) {
  const current = await getConfig();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [STORAGE_CONFIG_KEY]: next });
  return next;
}

async function getBasket() {
  const data = await chrome.storage.local.get(STORAGE_BASKET_KEY);
  return Array.isArray(data[STORAGE_BASKET_KEY]) ? data[STORAGE_BASKET_KEY] : [];
}

async function saveBasket(basket) {
  await chrome.storage.local.set({ [STORAGE_BASKET_KEY]: basket });
  await refreshBadge();
  return basket;
}

// ========================
// oEmbed Meta Veri Zenginleştirme (API Anahtarsız Başlık & Kapak Görseli)
// ========================

const enrichingKeys = new Set();

async function fetchOembedMetadata(rawUrl) {
  const detected = detectMediaUrl(rawUrl);
  if (!detected) return null;

  let endpoint = null;
  if (
    detected.source === "youtube" &&
    (detected.kind === "video" || detected.kind === "shorts")
  ) {
    const canonical =
      detected.kind === "shorts"
        ? `https://www.youtube.com/watch?v=${detected.id}`
        : detected.normalizedUrl;
    endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`;
  } else if (
    detected.source === "spotify" &&
    detected.kind !== "collection" &&
    !detected.normalizedUrl.includes("/search/")
  ) {
    endpoint = `https://open.spotify.com/oembed?url=${encodeURIComponent(detected.normalizedUrl)}`;
  }

  if (!endpoint) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(endpoint, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const title = typeof data?.title === "string" ? data.title.trim() : "";
    const channel = typeof data?.author_name === "string" ? data.author_name.trim() : "";
    let thumbnail = typeof data?.thumbnail_url === "string" ? data.thumbnail_url.trim() : "";
    if (!thumbnail) thumbnail = defaultThumbnailFor(detected);
    // YouTube oEmbed bazen 4:3 hqdefault döndürür; 16:9 mqdefault daha temiz görünür
    if (detected.source === "youtube" && thumbnail.includes("/hqdefault.jpg")) {
      thumbnail = thumbnail.replace("/hqdefault.jpg", "/mqdefault.jpg");
    }
    return { title, channel, thumbnail };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function itemNeedsEnrichment(item) {
  if (!item) return false;
  const id = item.id || item.key?.split(":")[2] || "";
  return isLikelyRawId(item.title, id) || !item.thumbnail || !item.channel;
}

async function enrichBasketItems(items) {
  const candidates = (items || []).filter(
    (item) => item && item.key && itemNeedsEnrichment(item) && !enrichingKeys.has(item.key)
  );
  if (candidates.length === 0) return;

  for (const item of candidates.slice(0, 12)) {
    enrichingKeys.add(item.key);
  }

  try {
    const results = await Promise.all(
      candidates.slice(0, 12).map(async (item) => {
        const detected = detectMediaUrl(item.url);
        const meta = await fetchOembedMetadata(item.url);
        const fallbackThumb = defaultThumbnailFor(detected);
        const patch = {
          title: meta?.title || "",
          channel: meta?.channel || "",
          thumbnail: meta?.thumbnail || fallbackThumb || "",
        };
        return { key: item.key, patch };
      })
    );

    let basket = await getBasket();
    let changed = false;
    for (const { key, patch } of results) {
      const updated = mergeBasketMetadata(basket, key, patch);
      if (updated !== basket) {
        basket = updated;
        changed = true;
      }
    }
    if (changed) {
      await saveBasket(basket);
    }
  } finally {
    for (const item of candidates.slice(0, 12)) {
      enrichingKeys.delete(item.key);
    }
  }
}

// ========================
// Loopback Köprü İstemcisi (Mixed-Content & CORS Güvenli)
// ========================

async function bridgeFetch(path, { method = "GET", body = null, auth = true, timeoutMs = 4000 } = {}) {
  const config = await getConfig();
  const url = `http://127.0.0.1:${config.port}${path}`;

  if (auth && !config.token) {
    return { ok: false, code: "NO_TOKEN", error: "Köprü anahtarı ayarlanmamış." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = { "Content-Type": "application/json" };
    if (auth) {
      headers["X-Bridge-Token"] = config.token;
    }

    const res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (res.status === 401) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        status: 401,
        error: "Yetki anahtarı (X-Bridge-Token) geçersiz.",
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        code: "HTTP_ERROR",
        status: res.status,
        error: json?.error || `HTTP ${res.status}`,
      };
    }

    return { ok: true, status: res.status, data: json };
  } catch (err) {
    const isAbort = err && err.name === "AbortError";
    return {
      ok: false,
      code: "OFFLINE",
      error: isAbort
        ? "Masaüstü uygulaması zaman aşımına uğradı."
        : "Masaüstü uygulaması kapalı veya Köprü ayarı devre dışı.",
    };
  } finally {
    clearTimeout(timer);
  }
}

// ========================
// Anahtarsız Eşleştirme (kodla onay, token kopyalamak gerekmez)
// ========================

function detectBrowserName() {
  const ua = navigator.userAgent || "";
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua)) return "Chrome";
  return "Browser";
}

async function getPairState() {
  const data = await chrome.storage.local.get(STORAGE_PAIR_KEY);
  return data[STORAGE_PAIR_KEY] || null;
}

async function setPairState(state) {
  if (state) await chrome.storage.local.set({ [STORAGE_PAIR_KEY]: state });
  else await chrome.storage.local.remove(STORAGE_PAIR_KEY);
}

let pairLoopRunning = false;

/**
 * Onay gelene kadar uygulamayı yoklar. Servis worker bekleyen fetch ile canlı kalır, böylece
 * kullanıcı açılır pencereyi kapatsa bile eşleştirme tamamlanır.
 */
async function runPairLoop() {
  if (pairLoopRunning) return;
  pairLoopRunning = true;
  try {
    for (;;) {
      const st = await getPairState();
      if (!st || st.status !== "pending") return;
      if (Date.now() > st.expiresAt + 2000) {
        await setPairState({ ...st, status: "expired" });
        return;
      }
      const res = await bridgeFetch("/pair/poll", {
        method: "POST",
        auth: false,
        body: { request_id: st.requestId },
        timeoutMs: 3000,
      });
      if (res.ok) {
        const status = res.data?.status;
        if (status === "approved" && res.data.token) {
          const cfg = await getConfig();
          await saveConfig({ token: res.data.token, port: res.data.port || cfg.port });
          await setPairState({ ...st, status: "approved" });
          await refreshBadge();
          return;
        }
        if (status === "denied" || status === "expired") {
          await setPairState({ ...st, status });
          return;
        }
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
  } finally {
    pairLoopRunning = false;
  }
}

async function pairStart() {
  const res = await bridgeFetch("/pair/request", {
    method: "POST",
    auth: false,
    body: { browser: detectBrowserName() },
    timeoutMs: 4000,
  });
  if (!res.ok) {
    if (res.status === 429) {
      return { ok: false, error: "Çok sık denendi, birkaç saniye bekleyin." };
    }
    return res;
  }
  const st = {
    requestId: res.data.request_id,
    code: res.data.code,
    status: "pending",
    expiresAt: Date.now() + (res.data.expires_in || 120) * 1000,
  };
  await setPairState(st);
  runPairLoop();
  return { ok: true, data: st };
}

// ========================
// YouTube Çerez Paylaşımı (yalnızca yerel uygulamaya, kullanıcı onayıyla)
// ========================

async function hasCookiePermission() {
  try {
    return Boolean(chrome.cookies) && (await chrome.permissions.contains(COOKIE_PERMISSION));
  } catch {
    return false;
  }
}

async function collectYoutubeCookies() {
  if (!(await hasCookiePermission())) return null;
  const all = await chrome.cookies.getAll({ domain: "youtube.com" });
  return all.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path,
    secure: c.secure,
    httpOnly: c.httpOnly,
    expirationDate: c.expirationDate,
  }));
}

/**
 * Çerezleri masaüstü uygulamasına gönderir. YouTube oturum çerezlerini sık yeniler, bu yüzden
 * paylaşım açıkken periyodik ve indirme öncesi tazelenir. Uygulamada çerezler silindiyse
 * paylaşım kendiliğinden kapanır.
 */
async function syncCookies(force = false) {
  const cfg = await getConfig();
  if (!cfg.shareCookies) return { ok: false, code: "DISABLED" };
  if (!force && Date.now() - (cfg.cookiesSyncedAt || 0) < COOKIE_SYNC_MIN_MS) {
    return { ok: true, skipped: true };
  }
  if (!force && cfg.cookiesSyncedAt) {
    const status = await bridgeFetch("/cookies/status", { timeoutMs: 2500 });
    if (status.ok && status.data && !status.data.present) {
      await saveConfig({ shareCookies: false, cookiesSyncedAt: 0 });
      return { ok: false, code: "CLEARED_BY_APP" };
    }
  }
  const cookies = await collectYoutubeCookies();
  if (!cookies) return { ok: false, code: "NO_PERMISSION", error: "Çerez izni verilmemiş." };
  if (cookies.length === 0) {
    return { ok: false, code: "NO_COOKIES", error: "YouTube çerezi bulunamadı." };
  }
  const res = await bridgeFetch("/cookies", {
    method: "POST",
    body: { cookies },
    timeoutMs: 8000,
  });
  if (res.ok) await saveConfig({ cookiesSyncedAt: Date.now() });
  return res;
}

/** İndirmeyi geciktirmeden, en fazla birkaç saniye bekleyerek çerezleri tazeler. */
async function refreshCookiesBeforeDownload() {
  try {
    await Promise.race([
      syncCookies(false),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  } catch {
    // Çerez tazeleme başarısızsa indirme yine de başlasın.
  }
}

// ========================
// Dinamik Araç Çubuğu Rozeti (Badge) & Bildirimler
// ========================

async function refreshBadge() {
  const health = await bridgeFetch("/health", { auth: false, timeoutMs: 1800 });
  const basket = await getBasket();

  if (health.ok && health.data?.active_downloads > 0) {
    await chrome.action.setBadgeText({
      text: String(health.data.active_downloads),
    });
    await chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
    return;
  }

  const totalTracks = countBasketTracks(basket);
  if (totalTracks > 0) {
    await chrome.action.setBadgeText({ text: `+${totalTracks}` });
    await chrome.action.setBadgeBackgroundColor({ color: "#10b981" });
    return;
  }

  await chrome.action.setBadgeText({ text: "" });
}

async function notifyUser(title, message) {
  const cfg = await getConfig();
  if (!cfg.showNotifications) return;
  try {
    await chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title,
      message,
    });
  } catch {
    // Bazı tarayıcılarda bildirim izni kapalı olabilir
  }
}

// ========================
// Sağ Tık Bağlam Menüleri (Tüm Web'de Çalışır)
// ========================

async function refreshContextMenuTitles(configOverride = null) {
  const cfg = configOverride || (await getConfig());
  const videoPreset = getPresetById(resolveDefaultPresetId(cfg, false));
  const audioPreset = getPresetById(resolveDefaultPresetId(cfg, true));
  try {
    chrome.contextMenus.update("upd_dl_video", {
      title: `Hemen indir: Video (${videoPreset.shortBadge})`,
    });
    chrome.contextMenus.update("upd_dl_audio", {
      title: `Hemen indir: Ses (${audioPreset.shortBadge})`,
    });
  } catch {
    // Menü henüz oluşturulmamış olabilir
  }
}

async function setupContextMenus() {
  const cfg = await getConfig();
  const videoPreset = getPresetById(resolveDefaultPresetId(cfg, false));
  const audioPreset = getPresetById(resolveDefaultPresetId(cfg, true));
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "upd_root",
      title: "CrabDL",
      contexts: ["link", "page"],
    });

    chrome.contextMenus.create({
      id: "upd_dl_video",
      parentId: "upd_root",
      title: `Hemen indir: Video (${videoPreset.shortBadge})`,
      contexts: ["link", "page"],
    });

    chrome.contextMenus.create({
      id: "upd_dl_audio",
      parentId: "upd_root",
      title: `Hemen indir: Ses (${audioPreset.shortBadge})`,
      contexts: ["link", "page"],
    });

    chrome.contextMenus.create({
      id: "upd_analyze",
      parentId: "upd_root",
      title: "Masaüstünde aç ve çözümle",
      contexts: ["link", "page"],
    });

    chrome.contextMenus.create({
      id: "upd_basket",
      parentId: "upd_root",
      title: "Toplu indirme sepetine ekle",
      contexts: ["link", "page"],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  chrome.alarms.create(ALARM_SYNC, { periodInMinutes: 0.5 });
  chrome.alarms.create(ALARM_COOKIES, { periodInMinutes: 30 });
  refreshBadge();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(ALARM_SYNC, { periodInMinutes: 0.5 });
  chrome.alarms.create(ALARM_COOKIES, { periodInMinutes: 30 });
  refreshBadge();
  syncCookies(false).catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_SYNC) {
    refreshBadge();
  } else if (alarm.name === ALARM_COOKIES) {
    syncCookies(false).catch(() => {});
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const candidateUrl = info.linkUrl || info.pageUrl || tab?.url || "";
  const detected = detectMediaUrl(candidateUrl);

  if (!detected) {
    await notifyUser(
      "Desteklenmeyen Bağlantı",
      "Bu link bir YouTube veya Spotify içeriği değil."
    );
    return;
  }

  const title = info.linkUrl ? detected.id : tab?.title || detected.id;

  if (info.menuItemId === "upd_basket") {
    const current = await getBasket();
    const { basket, added, entry } = addItemToBasket(current, {
      url: detected.normalizedUrl,
      title,
    });
    await saveBasket(basket);
    if (entry && itemNeedsEnrichment(entry)) {
      await enrichBasketItems([entry]);
    }
    const latest = await getBasket();
    const savedItem = latest.find((i) => i.key === entry?.key);
    const displayTitle = savedItem?.title || title;
    await notifyUser(
      added ? "Sepete Eklendi" : "Zaten Sepette",
      `${displayTitle} (Sepet: ${latest.length} öğe)`
    );
    return;
  }

  if (info.menuItemId === "upd_analyze") {
    const res = await bridgeFetch("/analyze", {
      method: "POST",
      body: { url: detected.normalizedUrl },
    });
    if (!res.ok) {
      await notifyUser("Bağlantı Hatası", res.error);
    }
    return;
  }

  if (info.menuItemId === "upd_dl_video" || info.menuItemId === "upd_dl_audio") {
    const isAudio = info.menuItemId === "upd_dl_audio";
    const cfg = await getConfig();
    const preset = getPresetById(resolveDefaultPresetId(cfg, isAudio));
    const res = await bridgeFetch("/download", {
      method: "POST",
      body: {
        url: detected.normalizedUrl,
        title,
        format_type: preset.format_type,
        quality: preset.quality,
        ext: preset.ext,
        sponsorblock_enabled: cfg.sponsorblockOverride,
        download_subtitles: preset.format_type === "video" ? cfg.subtitlesOverride : false,
        focus: false,
      },
      timeoutMs: 8000,
    });
    if (res.ok) {
      await refreshBadge();
      await notifyUser("İndirme Başlatıldı", `${title} (${preset.shortBadge})`);
    } else {
      await notifyUser("İndirme Başlatılamadı", res.error);
    }
  }
});

// ========================
// Klavye Kısayolları (Alt+Shift+D, Alt+Shift+B)
// ========================

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return;
  let domInfo = null;
  if (tab.id) {
    try {
      domInfo = await chrome.tabs.sendMessage(tab.id, { type: "PAGE_MEDIA_INFO" });
    } catch {
      domInfo = null;
    }
  }
  const detected = detectMediaUrl(tab.url) || detectMediaUrl(domInfo?.media?.url);
  if (!detected) return;

  if (command === "add-to-basket-current") {
    const isList =
      detected.kind === "playlist" || detected.kind === "album" || detected.kind === "collection";
    const tracks = isList && Array.isArray(domInfo?.playlistItems) ? domInfo.playlistItems : [];
    const current = await getBasket();
    const { basket, added, updated, entry } = addItemToBasket(current, {
      url: detected.normalizedUrl,
      title:
        domInfo?.media?.title ||
        tab.title?.replace(/\s*-\s*YouTube(\s*Music)?$/i, "") ||
        detected.id,
      channel: domInfo?.media?.channel || "",
      thumbnail: domInfo?.media?.thumbnail || "",
      duration: domInfo?.media?.duration || 0,
      isMusic: detected.source === "spotify" || tab.url.includes("music.youtube.com"),
      tracks,
    });
    await saveBasket(basket);
    if (entry && itemNeedsEnrichment(entry)) {
      enrichBasketItems([entry]).catch(() => {});
    }
    const total = countBasketTracks(basket);
    const basketUnit = describeBasketSelection(basket, basket, null).contentUnitLower;
    await notifyUser(
      added || updated ? "Sepete Eklendi" : "Zaten Sepette",
      `${entry?.title || tab.title || detected.id} (Sepet: ${total} ${basketUnit})`
    );
    return;
  }

  if (command === "quick-download-current") {
    const cfg = await getConfig();
    const isMusic = detected.source === "spotify" || tab.url.includes("music.youtube.com");
    const preset = getPresetById(resolveDefaultPresetId(cfg, isMusic));
    const title =
      domInfo?.media?.title ||
      tab.title?.replace(/\s*-\s*YouTube(\s*Music)?$/i, "") ||
      detected.id;
    const res = await bridgeFetch("/download", {
      method: "POST",
      body: {
        url: detected.normalizedUrl,
        title,
        channel: domInfo?.media?.channel || undefined,
        thumbnail: domInfo?.media?.thumbnail || undefined,
        duration: domInfo?.media?.duration || undefined,
        format_type: preset.format_type,
        quality: preset.quality,
        ext: preset.ext,
        sponsorblock_enabled: cfg.sponsorblockOverride,
        download_subtitles: cfg.subtitlesOverride,
        focus: false,
      },
      timeoutMs: 8000,
    });
    if (res.ok) {
      await refreshBadge();
      await notifyUser("Hızlı İndirme Başlatıldı", `${title} (${preset.shortBadge})`);
    } else {
      await notifyUser("Masaüstü Bağlantısı Yok", res.error);
    }
  }
});

// ========================
// Content Script & Popup Mesaj Yönlendiricisi
// ========================

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "CONFIG_GET":
        return { ok: true, data: await getConfig() };

      case "CONFIG_SET": {
        const updated = await saveConfig(message.payload || {});
        if (
          message.payload &&
          ("defaultPresetId" in message.payload || "defaultAudioPresetId" in message.payload)
        ) {
          refreshContextMenuTitles(updated).catch(() => {});
        }
        return { ok: true, data: updated };
      }

      case "PAIR_APPLY": {
        const parsed = parsePairCode(message.raw || "");
        if (!parsed) {
          return { ok: false, error: "Geçersiz eşleştirme kodu veya token." };
        }
        const patch = { token: parsed.token };
        if (parsed.port) patch.port = parsed.port;
        const saved = await saveConfig(patch);
        const verify = await bridgeFetch("/status", { auth: true, timeoutMs: 2500 });
        await refreshBadge();
        return {
          ok: verify.ok,
          config: saved,
          status: verify.data || null,
          error: verify.error || null,
        };
      }

      case "PAIR_START":
        return pairStart();

      case "PAIR_STATE": {
        const st = await getPairState();
        if (st?.status === "pending" && !pairLoopRunning) runPairLoop();
        return { ok: true, data: st };
      }

      case "PAIR_CANCEL":
        await setPairState(null);
        return { ok: true };

      case "COOKIES_STATUS": {
        const cfg = await getConfig();
        const permitted = await hasCookiePermission();
        const app = await bridgeFetch("/cookies/status", { timeoutMs: 2500 });
        return {
          ok: true,
          data: {
            shareCookies: Boolean(cfg.shareCookies),
            permitted,
            syncedAt: cfg.cookiesSyncedAt || 0,
            app: app.ok ? app.data : null,
          },
        };
      }

      case "COOKIES_ENABLE": {
        // İzin, kullanıcı hareketi gerektiren popup tarafında istenir. Burada yalnızca doğrulanır.
        if (!(await hasCookiePermission())) {
          return { ok: false, code: "NO_PERMISSION", error: "Çerez izni verilmedi." };
        }
        await saveConfig({ shareCookies: true });
        const res = await syncCookies(true);
        if (!res.ok) await saveConfig({ shareCookies: false });
        return res;
      }

      case "COOKIES_DISABLE": {
        await saveConfig({ shareCookies: false, cookiesSyncedAt: 0 });
        const res = await bridgeFetch("/cookies/clear", { method: "POST", timeoutMs: 4000 });
        try {
          await chrome.permissions.remove(COOKIE_PERMISSION);
        } catch {
          // İzin zaten yoksa sorun değil.
        }
        return res.ok ? res : { ok: true, data: null, warning: res.error };
      }

      case "BRIDGE_HEALTH":
        return bridgeFetch("/health", { auth: false, timeoutMs: 2000 });

      case "BRIDGE_STATUS": {
        const res = await bridgeFetch("/status", { auth: true, timeoutMs: 2500 });
        if (res.ok) await refreshBadge();
        return res;
      }

      case "BRIDGE_ANALYZE":
        return bridgeFetch("/analyze", {
          method: "POST",
          body: { url: message.url },
          timeoutMs: 5000,
        });

      case "BRIDGE_DOWNLOAD": {
        await refreshCookiesBeforeDownload();
        const cfg = await getConfig();
        const res = await bridgeFetch("/download", {
          method: "POST",
          body: {
            ...message.payload,
            sponsorblock_enabled:
              message.payload.sponsorblock_enabled ?? cfg.sponsorblockOverride,
            download_subtitles:
              message.payload.download_subtitles ?? cfg.subtitlesOverride,
          },
          timeoutMs: 10000,
        });
        if (res.ok) await refreshBadge();
        return res;
      }

      case "BRIDGE_BATCH_DOWNLOAD": {
        await refreshCookiesBeforeDownload();
        const cfg = await getConfig();
        const res = await bridgeFetch("/download-batch", {
          method: "POST",
          body: {
            ...message.payload,
            sponsorblock_enabled:
              message.payload.sponsorblock_enabled ?? cfg.sponsorblockOverride,
            download_subtitles:
              message.payload.download_subtitles ?? cfg.subtitlesOverride,
          },
          timeoutMs: 15000,
        });
        if (res.ok) {
          if (message.clearBasket) {
            await saveBasket([]);
          } else {
            await refreshBadge();
          }
        }
        return res;
      }

      case "BRIDGE_TASK_ACTION": {
        const { action, taskId } = message;
        const res = await bridgeFetch(`/task/${action}`, {
          method: "POST",
          body: { task_id: taskId },
          timeoutMs: 4000,
        });
        if (res.ok) await refreshBadge();
        return res;
      }

      case "BRIDGE_OPEN_FILE":
        return bridgeFetch("/task/open", {
          method: "POST",
          body: { path: message.path },
          timeoutMs: 3000,
        });

      case "BRIDGE_FOCUS":
        return bridgeFetch("/focus", { method: "POST", timeoutMs: 3000 });

      case "MEDIA_OEMBED": {
        const meta = await fetchOembedMetadata(message.url || "");
        return { ok: Boolean(meta), data: meta };
      }

      case "BASKET_GET": {
        const current = await getBasket();
        if (current.some(itemNeedsEnrichment)) {
          enrichBasketItems(current).catch(() => {});
        }
        return { ok: true, data: current };
      }

      case "BASKET_ADD": {
        const current = await getBasket();
        const { basket, added, updated, entry } = addItemToBasket(current, message.item);
        await saveBasket(basket);
        if (entry && itemNeedsEnrichment(entry)) {
          enrichBasketItems([entry]).catch(() => {});
        }
        return { ok: true, added, updated, data: basket };
      }

      case "BASKET_ADD_BULK": {
        let basket = await getBasket();
        const addedEntries = [];
        // Liste sırasını korumak için sondan başa ekleyip üstte 1. parçanın görünmesini sağla
        const incoming = Array.isArray(message.items) ? [...message.items].reverse() : [];
        for (const rawItem of incoming) {
          const res = addItemToBasket(basket, rawItem);
          basket = res.basket;
          if (res.added && res.entry) addedEntries.push(res.entry);
        }
        await saveBasket(basket);
        if (addedEntries.some(itemNeedsEnrichment)) {
          enrichBasketItems(addedEntries).catch(() => {});
        }
        return { ok: true, addedCount: addedEntries.length, data: basket };
      }

      case "BASKET_REMOVE": {
        const current = await getBasket();
        const next = current.filter((item) => item.key !== message.key);
        await saveBasket(next);
        return { ok: true, data: next };
      }

      case "BASKET_REMOVE_TRACK": {
        const current = await getBasket();
        const next = removeTrackFromBasketItem(current, message.key, message.trackIndex);
        await saveBasket(next);
        return { ok: true, data: next };
      }

      case "BASKET_REMOVE_MANY": {
        const keys = new Set(message.keys || []);
        const current = await getBasket();
        const next = current.filter((item) => !keys.has(item.key));
        await saveBasket(next);
        return { ok: true, data: next };
      }

      case "BASKET_CLEAR": {
        await saveBasket([]);
        return { ok: true, data: [] };
      }

      default:
        return { ok: false, error: "Bilinmeyen mesaj tipi" };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err) }));

  return true; // Asenkron yanıt kanalı açık kalsın
});
