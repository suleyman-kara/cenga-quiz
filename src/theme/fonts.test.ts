/** Fonts are self-hosted: club.config names them, public/club/fonts.css must supply them. */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { club } from "../club.config";

const root = join(__dirname, "../..");
const cssDir = join(root, "public/club");
const css = readFileSync(join(cssDir, "fonts.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => {
  const prop = (name: string) => body.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim() ?? "";
  const [min, max = min] = prop("font-weight").split(/\s+/).map(Number);
  return { family: prop("font-family").replace(/["']/g, ""), min, max };
});

describe("self-hosted fonts", () => {
  it("has an @font-face for every family and weight in club.fonts", () => {
    for (const { family, weights } of Object.values(club.fonts)) {
      for (const w of weights) {
        expect(faces.some((f) => f.family === family && f.min <= w && w <= f.max), `${family} ${w}`).toBe(true);
      }
    }
  });

  it("references only local files that exist", () => {
    const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).not.toMatch(/^(https?:)?\/\//);
      expect(existsSync(url.startsWith("/") ? join(root, "public", url) : join(cssDir, url)), url).toBe(true);
    }
  });

  it("is linked from index.html", () => {
    expect(readFileSync(join(root, "index.html"), "utf8")).toContain('<link rel="stylesheet" href="/club/fonts.css" />');
  });
});
