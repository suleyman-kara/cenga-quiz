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
    const demo = { pin: "100000", subscribe: () => () => undefined };
    w[DEMO_GLOBAL] = demo;
    expect(activeDemo()).toBe(demo);
  });
  it("returns the parent's demo inside the demo page's frames (via frameElement: same origin only)", () => {
    const demo = { pin: "100000", subscribe: () => () => undefined };
    const parentWin = { [DEMO_GLOBAL]: demo };
    vi.spyOn(window, "frameElement", "get").mockReturnValue({ ownerDocument: { defaultView: parentWin } } as unknown as Element);
    expect(activeDemo()).toBe(demo);
  });
  it("does not read window.parent directly (a cross-origin parent's named frames are readable)", () => {
    vi.spyOn(window, "parent", "get").mockReturnValue({ [DEMO_GLOBAL]: { subscribe: () => undefined } } as unknown as Window);
    expect(activeDemo()).toBeNull();
  });
  it("ignores a global that is not a demo game", () => {
    w[DEMO_GLOBAL] = { pin: "100000" } as never;
    expect(activeDemo()).toBeNull();
  });
  it("is null when framed by another site (cross-origin parent access throws)", () => {
    vi.spyOn(window, "parent", "get").mockReturnValue(
      new Proxy({}, { get: () => { throw new DOMException("Blocked", "SecurityError"); } }) as Window,
    );
    expect(activeDemo()).toBeNull();
  });
});
