import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render } from "@testing-library/react";
import { Snowfall } from "./Snowfall";
import { mockReducedMotion, restoreMatchMedia } from "../test/reducedMotion";

afterEach(restoreMatchMedia);

describe("<Snowfall>", () => {
  it("is decorative and stays cheap: fewer flakes on phones than on the stage", () => {
    const stage = render(<Snowfall variant="stage" />).container.querySelector(".snowfall")!;
    expect(stage).toHaveAttribute("aria-hidden", "true");
    const nStage = stage.querySelectorAll(".snowfall__flake").length;
    const phone = render(<Snowfall variant="phone" />).container.querySelector(".snowfall--phone")!;
    const nPhone = phone.querySelectorAll(".snowfall__flake").length;
    expect(nStage).toBeGreaterThan(0);
    expect(nStage).toBeLessThanOrEqual(40);
    expect(nPhone).toBeGreaterThan(0);
    expect(nPhone).toBeLessThan(nStage);
  });

  it("stops falling under reduced motion", () => {
    const mq = mockReducedMotion(false);
    const { container } = render(<Snowfall variant="stage" />);
    const root = () => container.querySelector(".snowfall")!;
    expect(root()).not.toHaveClass("snowfall--still");
    act(() => mq.set(true));
    expect(root()).toHaveClass("snowfall--still");
  });
});

describe("snowflake shape", () => {
  it("flakes are big enough for the six-armed shape to read", () => {
    for (const variant of ["stage", "phone"] as const) {
      const flakes = render(<Snowfall variant={variant} />).container.querySelectorAll<HTMLElement>(".snowfall__flake");
      for (const f of flakes) expect(parseInt(f.style.getPropertyValue("--size"), 10)).toBeGreaterThanOrEqual(10);
    }
  });

  it("CSS draws a snowflake with a mask, not a round dot", () => {
    const css = readFileSync(join(__dirname, "../styles/base.css"), "utf8");
    const flake = [...css.matchAll(/^\.snowfall__flake\s*\{([^}]*)\}/gm)].map((m) => m[1]).join("\n");
    expect(flake).toMatch(/mask:\s*url\("data:image\/svg\+xml/);
    expect(flake).not.toMatch(/border-radius:\s*50%/);
  });
});

describe("Snowfall layering (CSS)", () => {
  // jsdom does not paint: guard the stacking contexts that keep the z-index -1 snow above the
  // opaque layout backgrounds on both the phone and the stage.
  const css = (f: string) => readFileSync(join(__dirname, "../styles", f), "utf8");
  // all rule blocks for exactly this selector (a file may declare it more than once)
  const block = (src: string, sel: string) =>
    [...src.matchAll(new RegExp(`^\\${sel}\\s*\\{([^}]*)\\}`, "gm"))].map((m) => m[1]).join("\n");
  it.each([
    ["base.css", ".layout--app"],
    ["stage.css", ".layout--stage"],
  ])("%s %s isolates its children", (file, sel) => {
    expect(block(css(file), sel)).toMatch(/isolation:\s*isolate/);
  });
});
