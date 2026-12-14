import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Tema seçicide radyo HTML'de önizlemeden önce gelir. Yerleşim açıkça verilmezse
// radyo kendi satırına düşüp önizlemenin üstüne biner: önizleme üstte, radyo ve ad altta olmalı.
const css = readFileSync(join(__dirname, "player.css"), "utf8");
const block = (sel: string) =>
  [...css.matchAll(new RegExp(`^${sel.replace(/[.>]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`, "gm"))]
    .map((m) => m[1])
    .join("\n");

describe("tema seçici yerleşimi", () => {
  it("önizleme ilk satırda, tüm genişlikte", () => {
    expect(block(".theme-picker__preview")).toMatch(/grid-row:\s*1;/);
    expect(block(".theme-picker__preview")).toMatch(/grid-column:\s*1 \/ -1;/);
  });
  it("radyo ve ad ikinci satırda yan yana", () => {
    expect(block(".theme-picker__option > input")).toMatch(/grid-row:\s*2;/);
    expect(block(".theme-picker__option > input")).toMatch(/grid-column:\s*1;/);
    expect(block(".theme-picker__name")).toMatch(/grid-row:\s*2;/);
    expect(block(".theme-picker__name")).toMatch(/grid-column:\s*2;/);
  });
});
