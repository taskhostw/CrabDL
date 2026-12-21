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
import { SettingsPanel, rateLimitToStepIndex } from "@/components/settings/SettingsPanel";
import { FaqView } from "@/components/faq/FaqView";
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
    expect(html).toContain("Bağlantı Çözümle");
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
    expect(html).toContain("Henüz İndirme Geçmişi Yok");
  });

  it("Medya Kırpıcı ekranı hatasız render edilir", () => {
    const html = renderToString(React.createElement(TrimmerView));
    expect(html).toContain("Medya Kırpıcı");
    expect(html).toContain("Medya dosyası seç");
  });

  it("Ayarlar ekranı tüm kategori sekmeleriyle hatasız render edilir", () => {
    const generalHtml = renderToString(React.createElement(SettingsPanel));
    expect(generalHtml).toContain("Genel");
    expect(generalHtml).toContain("İndirme");
    expect(generalHtml).toContain("Adlandırma");
    expect(generalHtml).toContain("Tarayıcı ve Ağ");
    expect(generalHtml).toContain("Motor ve Sistem");
    expect(generalHtml).toContain("Görünüm ve Dil");
    expect(generalHtml).toContain("Sistem ve Başlangıç");
    expect(generalHtml).toContain("Küçültünce tepsiye gönder");

    const downloadsHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "downloads" })
    );
    expect(downloadsHtml).toContain("Varsayılan Kalite ve Biçim");
    expect(downloadsHtml).toContain("Varsayılan Ses Kalitesi (Tüm Platformlar)");
    expect(downloadsHtml).toContain("İndirme Ayarları");
    expect(downloadsHtml).toContain("İçerik İşleme");

    const namingHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "naming" })
    );
    expect(namingHtml).toContain("Dosya Adlandırma");
    expect(namingHtml).toContain("Canlı Önizleme");
    expect(namingHtml).toContain("Dosya Adı Blokları");
    expect(namingHtml).toContain("Blok Ekle (Birleştirmek İçin Tıklayın)");
    expect(namingHtml).toContain("Sezen Aksu");

    const bridgeHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "bridge" })
    );
    expect(bridgeHtml).toContain("Tarayıcı Eklentisini Kur");
    expect(bridgeHtml).toContain("Chrome Web Store");
    expect(bridgeHtml).toContain("Eklenti klasörünü aç");
    expect(bridgeHtml).toContain("Tarayıcı Eklentisi Bağlantısı");
    expect(bridgeHtml).toContain("Ağ ve Hız Sınırı");
    expect(bridgeHtml).toContain('id="rate-limit-slider"');
    expect(bridgeHtml).toContain("Sınırsız");

    const systemHtml = renderToString(
      React.createElement(SettingsPanel, { initialTab: "system" })
    );
    expect(systemHtml).toContain("Güncellemeler ve İndirme Motoru");
    expect(systemHtml).toContain("Motorları onar veya yeniden kur");
    expect(systemHtml).toContain("Sistem Tanılaması");
    expect(systemHtml).toContain("yalnızca burada görünen anonim teknik bilgiler paylaşılır");
    expect(systemHtml).not.toContain("https://example.com/reports");
  });

  it("hız sınırı kaydırıcı eşlemesi standart ve özel değerleri doğru çözer", () => {
    expect(rateLimitToStepIndex("")).toEqual({ index: 0, isCustom: false });
    expect(rateLimitToStepIndex("500K")).toEqual({ index: 1, isCustom: false });
    expect(rateLimitToStepIndex("5M")).toEqual({ index: 4, isCustom: false });
    expect(rateLimitToStepIndex("100m")).toEqual({ index: 8, isCustom: false });
    expect(rateLimitToStepIndex("3M")).toEqual({ index: 3, isCustom: true });
  });

  it("Hata Bildirimi ekranı öncelik renkleri, yeni rapor ve gönderilen raporlarım sekmeleriyle hatasız render edilir", () => {
    const html = renderToString(React.createElement(BugReportView));
    expect(html).toContain("Yeni Rapor");
    expect(html).toContain("Gönderilen Raporlarım");
    expect(html).toContain("Hata Bildir veya İyileştirme Öner");
    expect(html).toContain("Anonim Tanılama Önizlemesi");
    expect(html).toContain("Sorunun Oluşma Adımları (İsteğe Bağlı)");
    expect(html).not.toContain("Yeniden oluşturma adımları");
    expect(html).toContain("bg-emerald-500");
    expect(html).toContain("bg-amber-500");
    expect(html).toContain("bg-orange-500");
    expect(html).toContain("bg-rose-500");
    expect(html).not.toContain("Günlük kalan hak:");

    const submittedHtml = renderToString(
      React.createElement(BugReportView, { initialTab: "submitted" })
    );
    expect(submittedHtml).toContain("Gönderilen Raporlar ve Canlı Durum");
    expect(submittedHtml).toContain("Henüz Gönderilmiş Rapor Yok");
  });

  it("SSS (FAQ) ekranı tüm kategoriler ve arama çubuğuyla hatasız render edilir", () => {
    const html = renderToString(React.createElement(FaqView));
    expect(html).toContain("Sıkça Sorulan Sorular");
    expect(html).toContain("Başlangıç");
    expect(html).toContain("İndirme");
    expect(html).toContain("Eklenti");
    expect(html).toContain("Çerezler");
    expect(html).toContain("CrabDL nedir ve hangi platformları destekler?");
    expect(html).toContain("Aradığınız Cevabı Bulamadınız mı?");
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
