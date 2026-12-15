import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Telefondaki soru görseli: küçük ekranlarda şıkları aşağı itmemeli, büyütme de
// "bağlantı koptu" uyarısının üstüne binmemeli. jsdom yerleşim ölçmediği için kurallar CSS'ten okunur.
const player = readFileSync(join(__dirname, "player.css"), "utf8");
const base = readFileSync(join(__dirname, "base.css"), "utf8");
const block = (css: string, sel: string) =>
  [...css.matchAll(new RegExp(`^${sel.replace(/[.[\]"]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`, "gm"))]
    .map((m) => m[1])
    .join("\n");
const zIndex = (css: string, sel: string) => Number(/z-index:\s*(-?\d+)/.exec(block(css, sel))?.[1]);

describe("telefonda soru görseli", () => {
  it("yükseklik tarayıcı çubuklarını hesaba katar (svh) ve piksel sınırı vardır", () => {
    expect(block(player, ".player-question__img img")).toMatch(/height:\s*min\(\d+svh,\s*\d+px\)/);
    expect(block(player, ".player-question__img[data-big] img")).toMatch(/height:\s*min\(\d+svh,\s*\d+px\)/);
  });

  it("svh desteklemeyen eski tarayıcılar için vh yedeği önce gelir", () => {
    expect(block(player, ".player-question__img img")).toMatch(/height:\s*\d+vh;[\s\S]*height:\s*min\(/);
  });

  it("kısa ekranda (≤640px) görsel ve şıklar küçülür: 4 şık 360x640 telefonda kaydırmadan görünür", () => {
    const short = /@media \(max-height: 640px\) \{([\s\S]*?)\n\}/.exec(player)?.[1] ?? "";
    expect(short).toMatch(/\.player-question__img img\s*\{[^}]*height:\s*min\(\d+svh/);
    expect(short).toMatch(/\.choice-grid\s*\{[^}]*grid-auto-rows:\s*minmax\(96px, 1fr\)/);
    expect(short).toMatch(/\.choice-btn\s*\{[^}]*min-height:\s*96px/);
    // the base 120px rules come later in the file would win over the media query
    expect(player.indexOf("@media (max-height: 640px)")).toBeGreaterThan(player.indexOf("\n.choice-btn {"));
    expect(player.indexOf("@media (max-height: 640px)")).toBeGreaterThan(player.indexOf("\n.choice-grid {"));
  });

  it("büyütme, bağlantı uyarısının altında kalır", () => {
    expect(zIndex(player, ".img-zoom")).toBeLessThan(zIndex(base, ".conn-banner"));
  });
});
