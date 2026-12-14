import { useLayoutEffect } from "react";
import { THEMES, applyGameTheme, themeOf, type ThemeLook } from "./themes";

/**
 * Applies a live game's theme (from GameMeta.theme) while the page is mounted. A layout effect,
 * so the club look does not flash for a frame once meta has arrived.
 */
export function useGameTheme(theme: unknown): ThemeLook {
  const id = themeOf(theme);
  useLayoutEffect(() => applyGameTheme(id), [id]);
  return THEMES[id];
}
