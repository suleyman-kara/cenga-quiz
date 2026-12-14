import type { ClubConfig } from "../club.config";
import { club } from "../club.config";
import { DEFAULT_THEME, isThemeId, type ThemeId } from "../../shared/themes";
import { buildThemeVars } from "./applyTheme";
import type { MessageKey } from "../i18n";

type ChoiceColors = readonly [string, string, string, string];

/**
 * A quiz theme: changes only colours and decoration on top of the club config. Choice shapes,
 * labels, logo and fonts stay the club's. Every choice colour must keep 4.5:1 against white
 * (themes.test.ts checks it). Display names are i18n keys `theme.<id>`.
 */
export interface ThemeLook {
  colors?: Partial<ClubConfig["colors"]>;
  choiceColors?: ChoiceColors;
  /** Extra decoration on the stage and phones. */
  decor: "none" | "snow";
  /** Short label shown next to the logo on the stage and phones during a game. */
  badge?: MessageKey;
}

export const THEMES: Record<ThemeId, ThemeLook> = {
  default: {
    decor: "none",
  },
  newyear: {
    colors: {
      stage: "#0B1D3A", // gece mavisi: karın göründüğü koyu zemin
      primary: "#C8102E", // yılbaşı kırmızısı (beyazla 5.9:1)
      primaryDark: "#9E0C24",
      primaryBright: "#E3263B",
      accent: "#2E9E4F", // çam yeşili (doğru cevap)
    },
    // kırmızı, çam yeşili, koyu altın, gece mavisi: hepsi beyazla ≥ 5.3:1
    choiceColors: ["#C8102E", "#17663A", "#8A6400", "#2C4F8C"],
    decor: "snow",
    badge: "theme.newyear.badge",
  },
};

/** Unknown or missing values (old games, older clients) mean the club's default look. */
export function themeOf(v: unknown): ThemeId {
  return isThemeId(v) ? v : DEFAULT_THEME;
}

/** Pure: the club config with the theme's colours applied. */
export function themedClub(base: ClubConfig, id: ThemeId): ClubConfig {
  const t = THEMES[id];
  if (!t.colors && !t.choiceColors) return base;
  const choices = base.choices.map((c, i) => ({ ...c, color: t.choiceColors?.[i] ?? c.color }));
  return {
    ...base,
    colors: { ...base.colors, ...t.colors },
    choices: choices as unknown as ClubConfig["choices"],
  };
}

/**
 * Applies a game's theme to the document (CSS variables, data-theme on <html> and the browser
 * bar colour). Returns a cleanup that puts the club's own look back.
 */
export function applyGameTheme(id: ThemeId, doc: Document = document): () => void {
  const root = doc.documentElement;
  const set = (theme: ThemeId) => {
    const cfg = themedClub(club, theme);
    for (const [k, v] of Object.entries(buildThemeVars(cfg))) root.style.setProperty(k, v);
    doc.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", cfg.colors.primary);
    if (theme === DEFAULT_THEME) delete root.dataset.theme;
    else root.dataset.theme = theme;
  };
  set(id);
  return () => set(DEFAULT_THEME);
}
