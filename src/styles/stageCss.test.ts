/** stage.css is loaded only on the projector screen; phones and the host panel must not depend on it. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = join(__dirname, "..");
const read = (f: string) => readFileSync(join(src, f), "utf8");
const classesIn = (css: string) =>
  new Set([...css.replace(/\/\*[\s\S]*?\*\/|url\("[^"]*"\)/g, "").matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]));

const stage = classesIn(read("styles/stage.css"));
const everywhere = classesIn(read("styles/base.css") + read("styles/player.css"));

describe("stage.css", () => {
  it("is imported by HostGame only, not by the entry point", () => {
    expect(read("main.tsx")).not.toContain("stage.css");
    expect(read("pages/HostGame.tsx")).toContain('import "../styles/stage.css"');
  });

  it.each([
    "pages/JoinPage.tsx",
    "pages/PlayerGame.tsx",
    "pages/HostPage.tsx",
    "pages/QuizEditor.tsx",
    "pages/DemoPage.tsx",
    "host/HostGate.tsx",
    "components/Layout.tsx",
    "components/Confetti.tsx",
    "components/DoubleBadge.tsx",
    "components/ConfirmDialog.tsx",
    "components/FatalScreens.tsx",
  ])("no class used by %s is styled only there", (file) => {
    // every string literal that is a list of class names; words that are no class are harmless
    const words = [...read(file).matchAll(/["'`]([\w -]+)["'`]/g)].flatMap((m) => m[1].split(/\s+/));
    expect(words.filter((w) => stage.has(w) && !everywhere.has(w) && w !== "stage")).toEqual([]);
  });

  it("the phone's final top-10 list is styled without it", () => {
    for (const c of ["leaderboard", "row", "rank", "name", "score", "correct"].map((x, i) => (i ? `leaderboard__${x}` : x))) {
      expect(everywhere, c).toContain(c);
    }
  });
});
