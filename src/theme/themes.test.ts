import { describe, it, expect, afterEach } from "vitest";
import { club } from "../club.config";
import { THEME_IDS } from "../../shared/themes";
import { applyTheme, contrastRatio } from "./applyTheme";
import { translate } from "../i18n";
import { THEMES, applyGameTheme, themeOf, themedClub } from "./themes";

describe("THEMES", () => {
  it("defines a look and a tr/en name for every theme id", () => {
    expect(Object.keys(THEMES).sort()).toEqual([...THEME_IDS].sort());
    for (const id of THEME_IDS) {
      expect(translate("tr", `theme.${id}`).length).toBeGreaterThan(0);
      expect(translate("en", `theme.${id}`)).not.toBe(`theme.${id}`);
    }
  });

  it("default is the club's own look", () => {
    expect(themedClub(club, "default")).toEqual(club);
  });

  it("newyear recolours stage and choices but keeps shapes, ids and labels", () => {
    const ny = themedClub(club, "newyear");
    expect(ny.colors.stage).not.toBe(club.colors.stage);
    ny.choices.forEach((c, i) => {
      expect(c.id).toBe(club.choices[i].id);
      expect(c.svgPath).toBe(club.choices[i].svgPath);
      expect(c.label).toEqual(club.choices[i].label);
    });
    expect(new Set(ny.choices.map((c) => c.color.toLowerCase())).size).toBe(4);
    expect(club.colors.stage).not.toBe(ny.colors.stage); // base config is not mutated
  });

  it.each(THEME_IDS)("%s: every choice colour reaches 4.5:1 against white text and shapes", (id) => {
    for (const c of themedClub(club, id).choices) {
      expect(contrastRatio(c.color, "#ffffff"), `${id} ${c.id} ${c.color}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("newyear has a tr/en badge next to the logo; the club theme has none", () => {
    expect(THEMES.default.badge).toBeUndefined();
    const key = THEMES.newyear.badge!;
    expect(translate("tr", key)).toBe("Yılbaşı Özel");
    expect(translate("en", key)).toBe("New Year Special");
  });

  it.each(THEME_IDS)("%s: all colours are 6-digit hex", (id) => {
    const t = themedClub(club, id);
    for (const v of [...Object.values(t.colors), ...t.choices.map((c) => c.color)]) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe("themeOf", () => {
  it("falls back to default for missing or unknown values", () => {
    expect(themeOf("newyear")).toBe("newyear");
    for (const v of [undefined, null, "", "halloween", 3]) expect(themeOf(v)).toBe("default");
  });
});

describe("applyGameTheme", () => {
  const root = document.documentElement;
  afterEach(() => applyGameTheme("default")());

  it("sets the theme's CSS variables and data-theme, and the cleanup restores the club look", () => {
    applyTheme(club);
    const bar = () => document.head.querySelector('meta[name="theme-color"]')!.getAttribute("content");
    const ny = themedClub(club, "newyear");
    const restore = applyGameTheme("newyear");
    expect(root.dataset.theme).toBe("newyear");
    expect(root.style.getPropertyValue("--choice-0")).toBe(ny.choices[0].color);
    expect(root.style.getPropertyValue("--color-stage")).toBe(ny.colors.stage);
    expect(bar()).toBe(ny.colors.primary);
    restore();
    expect(bar()).toBe(club.colors.primary);
    expect(root.dataset.theme).toBeUndefined();
    expect(root.style.getPropertyValue("--choice-0")).toBe(club.choices[0].color);
    expect(root.style.getPropertyValue("--color-stage")).toBe(club.colors.stage);
  });
});
