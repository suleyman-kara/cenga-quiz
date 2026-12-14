import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render } from "@testing-library/react";
import { Garland } from "./Garland";
import { mockReducedMotion, restoreMatchMedia } from "../test/reducedMotion";

afterEach(restoreMatchMedia);

describe("<Garland>", () => {
  it("is decorative; fewer bulbs on phones than on the stage", () => {
    const stage = render(<Garland variant="stage" />).container.querySelector(".garland")!;
    expect(stage).toHaveAttribute("aria-hidden", "true");
    const nStage = stage.querySelectorAll(".garland__bulb").length;
    const phone = render(<Garland variant="phone" />).container.querySelector(".garland--phone")!;
    const nPhone = phone.querySelectorAll(".garland__bulb").length;
    expect(nStage).toBeGreaterThan(nPhone);
    expect(nStage).toBeLessThanOrEqual(30);
    expect(nPhone).toBeGreaterThan(0);
  });

  it("stops twinkling under reduced motion", () => {
    const mq = mockReducedMotion(false);
    const { container } = render(<Garland variant="stage" />);
    const root = () => container.querySelector(".garland")!;
    expect(root()).not.toHaveClass("garland--still");
    act(() => mq.set(true));
    expect(root()).toHaveClass("garland--still");
  });
});

describe("New Year decorations (CSS)", () => {
  const css = (f: string) => readFileSync(join(__dirname, "../styles", f), "utf8");
  // the rule body for a selector list that contains `sel` (exact text)
  const ruleWith = (src: string, sel: string) => {
    const i = src.indexOf(sel);
    if (i < 0) return "";
    return src.slice(src.indexOf("{", i) + 1, src.indexOf("}", i));
  };

  it("answer tiles get a snow cap that never takes taps", () => {
    const phone = ruleWith(css("player.css"), ':root[data-theme="newyear"] .choice-btn::before');
    expect(phone).toMatch(/content:/);
    expect(phone).toMatch(/pointer-events:\s*none/);
    const stage = ruleWith(css("stage.css"), ':root[data-theme="newyear"] .stage-option::before');
    expect(stage).toMatch(/content:/);
    expect(stage).toMatch(/pointer-events:\s*none/);
  });

  it("the logo wears a Santa hat", () => {
    const hat = ruleWith(css("base.css"), ':root[data-theme="newyear"] .layout__brand::before');
    expect(hat).toMatch(/background:\s*url\("data:image\/svg\+xml/);
    expect(hat).toMatch(/pointer-events:\s*none/);
  });
});
