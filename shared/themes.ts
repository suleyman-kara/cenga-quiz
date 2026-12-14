/**
 * Quiz themes: the ids a quiz may carry. Shared by the editor, validation, Cloud Functions and
 * rules tests; the visuals of each theme live in the client (src/theme/themes.ts).
 * "default" is the club's own look and is never stored (an absent theme means default).
 */
export const THEME_IDS = ["default", "newyear"] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = "default";

export function isThemeId(v: unknown): v is ThemeId {
  return typeof v === "string" && (THEME_IDS as readonly string[]).includes(v);
}
