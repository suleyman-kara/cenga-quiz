import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_THEME, THEME_IDS, isThemeId } from "./themes";

const ROOT = join(__dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("THEME_IDS", () => {
  it("starts with the default theme", () => {
    expect(THEME_IDS[0]).toBe(DEFAULT_THEME);
  });
  it("isThemeId accepts only known ids", () => {
    for (const id of THEME_IDS) expect(isThemeId(id)).toBe(true);
    for (const v of ["", "Default", "halloween", 1, null, undefined]) expect(isThemeId(v)).toBe(false);
  });
  it("matches the JSON schema enum", () => {
    const schema = JSON.parse(read("quizzes/quiz.schema.json"));
    expect(schema.properties.theme.enum.filter((v: unknown) => v !== null)).toEqual([...THEME_IDS]);
  });
  it("matches the Firestore rules list", () => {
    const m = read("rules/firestore.rules").match(/d\.theme in \[([^\]]*)\]/);
    expect(m, "theme list not found in firestore.rules").not.toBeNull();
    const ids = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    expect(ids).toEqual([...THEME_IDS]);
  });
});
