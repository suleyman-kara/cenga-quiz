/**
 * Demo mode switch for the test page (/demo). The page puts an in-memory demo game on its window
 * and shows the real stage and phone pages in same-origin frames; every Firebase touchpoint
 * (hooks, actions, hostCall, presence, connection, HostGate) asks `activeDemo()` first and, when
 * it gets one, is served by the demo instead. Outside /demo this is always null. Type-only import:
 * the demo engine itself is loaded only by the /demo page.
 */
import type { DemoGame } from "./demoGame";

export const DEMO_GLOBAL = "__clubQuizDemo";

type DemoWindow = Window & { [DEMO_GLOBAL]?: DemoGame };

export function activeDemo(): DemoGame | null {
  if (typeof window === "undefined") return null;
  try {
    const own = (window as DemoWindow)[DEMO_GLOBAL];
    if (own) return own;
    const parent = window.parent as DemoWindow | null;
    // a cross-origin parent (someone framing the app) throws here → not a demo
    if (parent && parent !== window) return parent[DEMO_GLOBAL] ?? null;
  } catch {
    return null;
  }
  return null;
}
