/** Join/leave triggers against a small in-memory database (no emulator needed). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { applyPatch } from "../core/room";
import type { GameMeta } from "../../../shared/types";

const store = vi.hoisted(() => ({ root: {} as Record<string, unknown>, onUpdate: undefined as undefined | (() => void) }));

/** ServerValue.increment(n) as the Admin SDK encodes it. */
const incrementBy = (v: unknown) => (v as { ".sv"?: { increment?: number } } | null)?.[".sv"]?.increment;

vi.mock("./firebase", () => {
  const at = (path: string): unknown =>
    path.split("/").reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], store.root) ?? null;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const ref = (path: string): unknown => ({
    child: (p: string) => ref(`${path}/${p}`),
    async get() {
      await tick();
      const v = at(path);
      return { exists: () => v !== null, val: () => v };
    },
    async update(values: Record<string, unknown>) {
      await tick();
      const patch = Object.entries(values).map(([k, v]) => {
        const by = incrementBy(v);
        return [`${path}/${k}`, by === undefined ? v : ((at(`${path}/${k}`) as number | null) ?? 0) + by];
      });
      store.root = applyPatch(store.root, Object.fromEntries(patch));
      store.onUpdate?.();
    },
    async remove() {
      await tick();
      store.root = applyPatch(store.root, { [path]: null });
    },
  });
  return { database: async () => ({ ref }), firestore: vi.fn() };
});

const { onPlayerJoined, onPlayerLeft } = await import("./joins");
const { gameConfig } = await import("./config");

const PIN = "123456";
const MAX = gameConfig.maxPlayers;
const meta = () => (store.root.games as Record<string, { meta: GameMeta }>)[PIN].meta;
const setRoom = (m: Partial<GameMeta>, players?: Record<string, unknown>) =>
  void (store.root = { games: { [PIN]: { meta: { createdAt: 1, ...m }, ...(players ? { players } : {}) } } });

describe("join/leave triggers", () => {
  beforeEach(() => {
    store.onUpdate = undefined;
    setRoom({});
  });

  it("many simultaneous joins, identical names included: counted once each, full at the limit, names untouched", async () => {
    const names = ["Ali", "ALİ", "Ali", "s1kt1r"];
    const players = Object.fromEntries(
      Array.from({ length: MAX }, (_, i) => [`u${i}`, { name: names[i % names.length], joinedAt: 1000 + i }]),
    );
    setRoom({}, players);
    const uids = Object.keys(players);
    await Promise.all(uids.slice(1).map((uid) => onPlayerJoined(PIN, players[uid])));
    expect(meta()).toMatchObject({ playerCount: MAX - 1, full: false });
    expect(await onPlayerJoined(PIN, players.u0)).toEqual({ counted: true, playerCount: MAX });
    expect(meta()).toMatchObject({ playerCount: MAX, full: true });
    // nothing but meta is written: names are fixed when the game starts (planStart)
    expect((store.root.games as Record<string, { players: unknown }>)[PIN].players).toEqual(players);
    expect(Object.keys(store.root)).toEqual(["games"]);

    await Promise.all(uids.slice(0, 40).map(() => onPlayerLeft(PIN)));
    expect(meta()).toMatchObject({ playerCount: MAX - 40, full: false });
  });

  it("the count never goes below 0 and a rejoin counts again", async () => {
    expect(await onPlayerLeft(PIN)).toBe(0);
    expect(meta().playerCount).toBe(0);
    await onPlayerJoined(PIN, { name: "Ali", joinedAt: 5 });
    expect(meta()).toMatchObject({ playerCount: 1, lastActivityAt: 5 });
  });

  it("never re-creates a room that was removed before or while the trigger ran", async () => {
    store.root = {};
    expect(await onPlayerJoined(PIN, { name: "Ali", joinedAt: 5 })).toEqual({ counted: false, playerCount: null });
    expect(await onPlayerLeft(PIN)).toBeNull();
    expect(store.root).toEqual({});

    for (const run of [() => onPlayerJoined(PIN, { name: "Ali", joinedAt: 5 }), () => onPlayerLeft(PIN)]) {
      setRoom({ playerCount: 3 });
      // the cleanup job removes the room just before the counter is written: a ghost meta appears
      store.onUpdate = () => {
        store.onUpdate = undefined;
        store.root = { games: { [PIN]: { meta: { playerCount: 1 } } } };
      };
      await run();
      expect(store.root).toEqual({});
    }
  });
});
