/**
 * In demo mode every Firebase touchpoint of the real pages is served by the in-memory demo
 * game; Firebase itself must never be called.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { DEMO_GLOBAL } from "./active";
import { DEMO_PIN, DEMO_UID, createDemoGame, type DemoGame } from "./demoGame";
import sample from "../../quizzes/ornek.json";
import type { Quiz } from "../../shared/types";

const { boom } = vi.hoisted(() => ({
  boom: () => {
    throw new Error("Firebase must not be used in demo mode");
  },
}));
vi.mock("../firebase", () => ({
  auth: { currentUser: null, authStateReady: boom },
  db: {},
  hostCall: vi.fn(boom),
  checkHostEmail: vi.fn(boom),
}));
vi.mock("firebase/database", () => ({
  get: vi.fn(boom), onValue: vi.fn(boom), ref: vi.fn(), set: vi.fn(boom), remove: vi.fn(boom),
  serverTimestamp: vi.fn(), onDisconnect: vi.fn(boom), goOffline: vi.fn(), goOnline: vi.fn(),
}));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: vi.fn(boom), signInAnonymously: vi.fn(boom) }));
vi.mock("../game/host", () => ({ useHostAuth: vi.fn(boom) }));

import { useGameState, usePlayerUid, useQuestionOptions, useServerNow, useMeta } from "../game/hooks";
import { checkGame, joinGame, submitAnswer, fetchOwnAnswer, leaveLobby, ensureUid } from "../game/actions";
import { useConnectionLost } from "../game/connection";
import { useHostPresence } from "../game/presence";
import { HostGate } from "../host/HostGate";

const w = window as unknown as Record<string, unknown>;
let game: DemoGame;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  game = createDemoGame({ quiz: sample as unknown as Quiz, theme: "newyear", bots: 3 });
  w[DEMO_GLOBAL] = game;
});
afterEach(() => {
  game.dispose();
  delete w[DEMO_GLOBAL];
  vi.useRealTimers();
});

describe("demo mode touchpoints", () => {
  it("hooks read the demo room and update live; the user is the demo player", async () => {
    const { result } = renderHook(() => ({ state: useGameState(DEMO_PIN), meta: useMeta(DEMO_PIN), uid: usePlayerUid(), now: useServerNow() }));
    expect(result.current.state?.phase).toBe("lobby");
    expect(result.current.meta?.theme).toBe("newyear");
    expect(result.current.uid).toBe(DEMO_UID);
    expect(typeof result.current.now).toBe("number");
    await act(async () => {
      vi.advanceTimersByTime(20_000);
      await game.hostCall("startGame", { pin: DEMO_PIN });
    });
    expect(result.current.state?.phase).toBe("question");
  });

  it("options appear once the question opens", async () => {
    await act(async () => {
      vi.advanceTimersByTime(20_000);
      await game.hostCall("startGame", { pin: DEMO_PIN });
    });
    const openAt = (game.read(`games/${DEMO_PIN}/state`) as { startedAt: number }).startedAt;
    const { result } = renderHook(() => useQuestionOptions(DEMO_PIN, 0, openAt));
    expect(result.current).toBeUndefined();
    await act(async () => {
      vi.advanceTimersByTime(openAt - Date.now() + 50);
    });
    await waitFor(() => expect(result.current).toEqual((sample as unknown as Quiz).questions[0].options));
  });

  it("player actions and host calls go to the demo game", async () => {
    expect(await ensureUid()).toBe(DEMO_UID);
    expect(await checkGame(DEMO_PIN)).toEqual({ kind: "ok" });
    expect(await joinGame(DEMO_PIN, "Sen")).toBe(DEMO_UID);
    await leaveLobby(DEMO_PIN);
    await joinGame(DEMO_PIN, "Sen");
    await game.hostCall("startGame", { pin: DEMO_PIN });
    vi.advanceTimersByTime(5_000);
    await submitAnswer(DEMO_PIN, 0, 1);
    expect(await fetchOwnAnswer(DEMO_PIN, 0)).toBe(1);
  });

  it("connection is up, presence is a no-op, HostGate lets the demo host in", () => {
    const { result } = renderHook(() => {
      useHostPresence(DEMO_PIN, true);
      return useConnectionLost();
    });
    expect(result.current).toBe(false);
    window.history.replaceState(null, "", `/host/game/${DEMO_PIN}`);
    render(<HostGate>{(user) => <p>içeride: {user.email}</p>}</HostGate>);
    expect(screen.getByText(/içeride/)).toBeInTheDocument();
    window.history.replaceState(null, "", "/");
  });
});
