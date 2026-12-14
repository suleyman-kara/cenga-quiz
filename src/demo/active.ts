/**
 * Demo mode switch for the test page (/demo). The page puts an in-memory demo game on its window
 * and shows the real stage and phone pages in same-origin frames; every Firebase touchpoint
 * (hooks, actions, hostCall, presence, connection, HostGate, session storage) asks `activeDemo()`
 * first and, when it gets one, is served by the demo instead. Outside /demo this is always null.
 * Type-only import: the demo engine itself is loaded only by the /demo page.
 */
import type { DemoGame } from "./demoGame";

export const DEMO_GLOBAL = "__clubQuizDemo";

type DemoWindow = Window & { [DEMO_GLOBAL]?: unknown };

const isDemo = (v: unknown): v is DemoGame =>
  typeof v === "object" && v !== null && typeof (v as DemoGame).subscribe === "function";

export function activeDemo(): DemoGame | null {
  if (typeof window === "undefined") return null;
  try {
    const own = (window as DemoWindow)[DEMO_GLOBAL];
    if (own !== undefined) return isDemo(own) ? own : null;
    // frameElement is null unless the parent is same-origin, so another site framing the app
    // (or naming one of its own frames like the global) can never switch demo mode on
    const parent = window.frameElement?.ownerDocument?.defaultView as DemoWindow | null | undefined;
    const theirs = parent?.[DEMO_GLOBAL];
    return isDemo(theirs) ? theirs : null;
  } catch {
    return null;
  }
}
