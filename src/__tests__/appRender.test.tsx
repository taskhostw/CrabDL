import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import React from "react";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (p: string) => `asset://localhost/${p}`,
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => undefined),
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn().mockResolvedValue(undefined),
}));

import App from "@/App";
import { HistoryView } from "@/components/history/HistoryView";
import { TrimmerView } from "@/components/trimmer/TrimmerView";
import { SettingsPanel } from "@/components/settings/SettingsPanel";
import { BugReportView } from "@/components/bugreport/BugReportView";
import { EngineHealthBannerView } from "@/components/common/EngineHealthBanner";
import { SplashScreen } from "@/components/common/SplashScreen";

describe("App UI Render Smoke Testleri (Zustand v5 & Tüm Sekmeler)", () => {
  it("ana uygulama kabuğu (İndirici) hatasız ve boş ekran olmadan render edilir", () => {
    const html = renderToString(React.createElement(App));
    expect(html.length).toBeGreaterThan(200);
    expect(html).not.toContain("Arayüzde beklenmeyen bir hata oluştu");
    expect(html).toContain("CrabDL");
    expect(html).toContain("/crabdl-mascot.png");
    expect(html).toContain("Bağlantı çözümle");
  });

  it("SplashScreen açılış yükleme ekranı transparan yengeç maskotunu gösterir ve gizlenince boş döner", () => {
    const shown = renderToString(
      React.createElement(SplashScreen, {
        visible: true,
        fadingOut: false,
        stage: "engine",
        language: "tr",
      })
    );
    expect(shown).toContain("CrabDL");
    expect(shown).toContain("/crabdl-mascot.png");
    expect(shown).toContain("yt-dlp ve FFmpeg motorları denetleniyor...");

    const hidden = renderToString(
      React.createElement(SplashScreen, {
        visible: false,
        fadingOut: true,
        stage: "ready",
        language: "tr",
      })
    );
    expect(hidden).toBe("");
  });

  it("Geçmiş ekranı hatasız render edilir", () => {
    const html = renderToString(React.createElement(HistoryView));
    expect(html).toContain("Henüz indirme geçmişi yok");
  });

  it("Medya Kırpıcı ekranı hatasız render edilir", () => {
    const html = renderToString(React.createElement(TrimmerView));
    expect(html).toContain("Medya kırpıcı");
    expect(html).toContain("Medya dosyası seç");
  });

  it("Ayarlar ekranı tüm kategori sekmeleriyle hatasız render edilir", () => {
    const generalHtml = renderToString(React.createElement(SettingsPanel));
    expect(generalHtml).toContain("Genel");
    expect(generalHtml).toContain("İndirme");
    expect(generalHtml).toContain("Adlandırma");
    expect(generalHtml).toContain("Tarayıcı ve Ağ");
    expect(generalHtml).toContain("Motor ve Sistem");
    expect(generalHtml).toContain("Görünüm ve dil");

    const downloadsHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "downloads" })
    );
    expect(downloadsHtml).toContain("Varsayılan kalite ve biçim");
    expect(downloadsHtml).toContain("Varsayılan ses kalitesi (tüm platformlar)");

    const namingHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "naming" })
    );
    expect(namingHtml).toContain("Dosya adlandırma");

    const bridgeHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "bridge" })
    );
    expect(bridgeHtml).toContain("Tarayıcı eklentisi bağlantısı");
    expect(bridgeHtml).toContain("Ağ ve hız sınırı");

    const systemHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "system" })
    );
    expect(systemHtml).toContain("Motorları onar veya yeniden kur");
    expect(systemHtml).toContain("Sistem tanılaması");
  });

  it("Hata Bildirimi ekranı hatasız render edilir", () => {
    const html = renderToString(React.createElement(BugReportView));
    expect(html).toContain("Hata bildir veya iyileştirme öner");
    expect(html).toContain("Anonim tanılama önizlemesi");
  });

  it("EngineHealthBannerView eksik motorda kurulum şeridini, hazır motorda boş sonucu döner", () => {
    const missingHtml = renderToString(
      React.createElement(EngineHealthBannerView, {
        engineHealth: {
          ready: false,
          managed_dir: "C:\\Users\\test\\AppData\\Local\\bin",
          ytdlp: {
            name: "yt-dlp",
            available: false,
            version: null,
            source: "system_path",
            path: "yt-dlp",
            writable: false,
          },
          ffmpeg: {
            name: "ffmpeg",
            available: false,
            version: null,
            source: "system_path",
            path: "ffmpeg",
            writable: false,
          },
        },
        progress: null,
        isInstalling: false,
        errorMsg: null,
        language: "tr",
        onInstall: () => undefined,
      })
    );
    expect(missingHtml).toContain("Medya motoru kurulumu gerekli");
    expect(missingHtml).toContain("yt-dlp + FFmpeg");
    expect(missingHtml).toContain("Şimdi indir ve kur");

    const readyHtml = renderToString(
      React.createElement(EngineHealthBannerView, {
        engineHealth: {
          ready: true,
          managed_dir: "C:\\Users\\test\\AppData\\Local\\bin",
          ytdlp: {
            name: "yt-dlp",
            available: true,
            version: "2026.01.01",
            source: "managed",
            path: "yt-dlp.exe",
            writable: true,
          },
          ffmpeg: {
            name: "ffmpeg",
            available: true,
            version: "ffmpeg version 7.1",
            source: "bundled",
            path: "ffmpeg.exe",
            writable: true,
          },
        },
        progress: null,
        isInstalling: false,
        errorMsg: null,
        language: "tr",
        onInstall: () => undefined,
      })
    );
    expect(readyHtml).toBe("");
  });
});
