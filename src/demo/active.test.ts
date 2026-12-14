import { describe, it, expect, afterEach, vi } from "vitest";
import { activeDemo, DEMO_GLOBAL } from "./active";

const w = window as unknown as Record<string, unknown>;
afterEach(() => {
  delete w[DEMO_GLOBAL];
  vi.restoreAllMocks();
});

describe("activeDemo", () => {
  it("is null in the normal app", () => {
    expect(activeDemo()).toBeNull();
  });
  it("returns the demo of this window (the /demo page itself)", () => {
    const demo = { pin: "100000" };
    w[DEMO_GLOBAL] = demo;
    expect(activeDemo()).toBe(demo);
  });
  it("returns the parent's demo inside the demo page's frames", () => {
    const demo = { pin: "100000" };
    vi.spyOn(window, "parent", "get").mockReturnValue({ [DEMO_GLOBAL]: demo } as unknown as Window);
    expect(activeDemo()).toBe(demo);
  });
  it("is null when framed by another site (cross-origin parent access throws)", () => {
    vi.spyOn(window, "parent", "get").mockReturnValue(
      new Proxy({}, { get: () => { throw new DOMException("Blocked", "SecurityError"); } }) as Window,
    );
    expect(activeDemo()).toBeNull();
  });
});
