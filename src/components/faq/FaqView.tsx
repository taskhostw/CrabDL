import { useMemo, useState } from "react";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import {
  FAQ_CATEGORIES,
  FAQ_ITEMS,
  type FaqActionLink,
  type FaqCategoryId,
} from "@/lib/faqData";
import {
  ArrowRight,
  Bug,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleHelp,
  Cookie,
  Download,
  Plug,
  Rocket,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from "lucide-react";

const CATEGORY_ICONS: Record<FaqCategoryId, LucideIcon> = {
  getting_started: Rocket,
  downloads: Download,
  extension: Plug,
  cookies: Cookie,
  tools_system: SlidersHorizontal,
  privacy_troubleshoot: ShieldCheck,
};

function normalizeSearch(text: string): string {
  return text
    .replace(/[İı]/g, "i")
    .toLowerCase()
    .replace(/\u0307/g, "")
    .trim();
}

export interface FaqViewProps {
  initialCategory?: FaqCategoryId | "all";
}

/**
 * Arama destekli, kategorize edilmiş, iki dilli (TR/EN) Sıkça Sorulan Sorular merkezi.
 */
export function FaqView({ initialCategory }: FaqViewProps) {
  const language = useSettingsStore((s) => s.settings.language);
  const setView = useAppStore((s) => s.setView);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);
  const t = useTranslation(language);

  const [selectedCategory, setSelectedCategory] = useState<FaqCategoryId | "all">(
    initialCategory ?? "all"
  );
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<Set<string>>(
    () => new Set([FAQ_ITEMS[0]?.id ?? ""])
  );

  const categoryMap = useMemo(() => {
    const map = new Map<FaqCategoryId, (typeof FAQ_CATEGORIES)[number]>();
    for (const c of FAQ_CATEGORIES) map.set(c.id, c);
    return map;
  }, []);

  const countsByCategory = useMemo(() => {
    const counts = new Map<FaqCategoryId, number>();
    for (const item of FAQ_ITEMS) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, []);

  const filteredItems = useMemo(() => {
    const normQ = normalizeSearch(query);
    return FAQ_ITEMS.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (!normQ) return true;
      const haystack = normalizeSearch(
        `${item.question[language]} ${item.answer[language]} ${item.tags.join(" ")}`
      );
      return haystack.includes(normQ);
    });
  }, [language, query, selectedCategory]);

  const allExpanded =
    filteredItems.length > 0 && filteredItems.every((i) => openIds.has(i.id));

  const toggleItem = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (allExpanded) {
      setOpenIds(new Set());
    } else {
      setOpenIds(new Set(filteredItems.map((i) => i.id)));
    }
  };

  const handleAction = (action: FaqActionLink) => {
    if (action.kind === "settings_tab" && action.settingsTab) {
      openSettingsTab(action.settingsTab);
    } else if (action.kind === "view" && action.view) {
      setView(action.view);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl pb-8 space-y-5">
      {/* Üst Başlık ve Canlı Arama Paneli */}
      <section className="panel p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="icon-tile border-primary/25 bg-primary/15 text-primary">
              <CircleHelp size={18} />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">
                {t("faq.heroTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground max-w-2xl leading-relaxed">
                {t("faq.heroDesc")}
              </p>
            </div>
          </div>

          <span className="num rounded-lg border border-border bg-secondary/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            {t("faq.countBadge", {
              shown: filteredItems.length,
              total: FAQ_ITEMS.length,
            })}
          </span>
        </div>

        {/* Arama Çubuğu + Hepsini Aç/Kapat */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              size={14}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("faq.searchPlaceholder")}
              className="field-input pl-9 pr-9 py-2 text-xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("faq.clearSearch")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleToggleAll}
            disabled={filteredItems.length === 0}
            className="btn-secondary py-2 px-3.5 text-xs shrink-0"
          >
            {allExpanded ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />}
            <span>{allExpanded ? t("faq.collapseAll") : t("faq.expandAll")}</span>
          </button>
        </div>

        {/* Kategori Filtre Şeridi */}
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={
              selectedCategory === "all" ? "pill-chip-active" : "pill-chip"
            }
          >
            <span>{t("faq.allCategories")}</span>
            <span className="num opacity-75">({FAQ_ITEMS.length})</span>
          </button>

          {FAQ_CATEGORIES.map((cat) => {
            const CatIcon = CATEGORY_ICONS[cat.id];
            const active = selectedCategory === cat.id;
            const count = countsByCategory.get(cat.id) ?? 0;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? cat.badgeClass
                    : "border-border bg-background/70 text-muted-foreground hover:border-foreground/25 hover:text-foreground"
                }`}
              >
                <CatIcon size={12} className={active ? "" : cat.accentClass} />
                <span>{cat.shortLabel[language]}</span>
                <span className="num opacity-75">({count})</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Soru / Cevap Listesi */}
      {filteredItems.length === 0 ? (
        <section className="panel p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-secondary/50 text-muted-foreground">
            <Search size={18} />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">{t("faq.noResults")}</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {t("faq.noResultsDesc")}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedCategory("all");
              }}
              className="btn-secondary py-2 px-3.5 text-xs"
            >
              {t("faq.resetFilters")}
            </button>
            <button
              type="button"
              onClick={() => setView("bugreport")}
              className="btn-primary py-2 px-4 text-xs"
            >
              <Bug size={13} />
              {t("faq.openBugReport")}
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => {
            const cat = categoryMap.get(item.category)!;
            const CatIcon = CATEGORY_ICONS[item.category];
            const isOpen = openIds.has(item.id);
            return (
              <article
                key={item.id}
                className={`panel overflow-hidden transition-colors ${
                  isOpen ? "border-primary/35" : "hover:border-foreground/20"
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleItem(item.id)}
                  className="w-full px-5 py-4 text-left flex items-start justify-between gap-4 hover:bg-secondary/35 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${cat.badgeClass}`}
                    >
                      <CatIcon size={10} />
                      {cat.label[language]}
                    </span>
                    <h3 className="text-[13.5px] font-semibold text-foreground leading-snug">
                      {item.question[language]}
                    </h3>
                  </div>
                  <span
                    className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      isOpen
                        ? "border-primary/30 bg-primary/15 text-primary"
                        : "border-border bg-secondary/50 text-muted-foreground"
                    }`}
                  >
                    {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-border/70 bg-secondary/20 px-5 py-4 space-y-3">
                    <p className="text-xs leading-relaxed text-foreground/90 whitespace-pre-wrap">
                      {item.answer[language]}
                    </p>
                    {item.action && (
                      <div>
                        <button
                          type="button"
                          onClick={() => handleAction(item.action!)}
                          className="btn-secondary py-1.5 px-3 text-xs text-primary hover:border-primary/40"
                        >
                          <span>{item.action.label[language]}</span>
                          <ArrowRight size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Alt Destek Kartı */}
      <section className="panel p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="icon-tile border-rose-500/25 bg-rose-500/15 text-rose-500">
            <Bug size={17} />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {t("faq.stillNeedHelpTitle")}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("faq.stillNeedHelpDesc")}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setView("bugreport")}
          className="btn-primary px-4 py-2 text-xs shrink-0"
        >
          <Bug size={13} />
          <span>{t("faq.openBugReport")}</span>
        </button>
      </section>
    </div>
  );
}
