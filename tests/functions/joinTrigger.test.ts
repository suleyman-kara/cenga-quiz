/**
 * Join/leave database triggers (functions emulator): meta.playerCount / meta.full /
 * meta.lastActivityAt are maintained; names stay as typed until the game starts. Triggers run
 * asynchronously, so assertions poll.
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { ref, set, remove, serverTimestamp } from "firebase/database";
import {
  adminDb,
  allowHost,
  disposeClients,
  readRoom,
  resetEmulators,
  saveQuiz,
  signInAnon,
  signInGoogle,
  type Client,
} from "./helpers";
import { club } from "../../src/club.config";
import type { GameMeta, PlayerEntry } from "../../shared/types";

let host: Client;
let pin: string;

async function newGame() {
  await allowHost("host@example.com");
  host = await signInGoogle("host1", "host@example.com");
  await saveQuiz("q1", host.uid);
  ({ pin } = await host.call("createGame", { quizId: "q1" }));
}

const join = (c: Client, name: string) =>
  set(ref(c.db, `games/${pin}/players/${c.uid}`), { name, joinedAt: serverTimestamp() });
const leave = (c: Client) => remove(ref(c.db, `games/${pin}/players/${c.uid}`));

async function eventually<T>(read: () => Promise<T>, pred: (v: T) => boolean, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  let v = await read();
  while (!pred(v)) {
    if (Date.now() > end) throw new Error(`condition not met in ${ms} ms; last value: ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 100));
    v = await read();
  }
  return v;
}
const meta = () => readRoom<GameMeta>(pin, "meta");
const players = async () => (await readRoom<Record<string, PlayerEntry> | null>(pin, "players")) ?? {};

describe("join/leave triggers", () => {
  beforeEach(resetEmulators);
  afterAll(disposeClients);

  it("leaves names as typed in the lobby; start makes them allowed and unique", async () => {
    await newGame();
    const [a, b, c] = await Promise.all([signInAnon(), signInAnon(), signInAnon()]);
    await join(a, "Ali");
    await join(b, "ALİ");
    await join(c, "s1kt1r");
    await eventually(meta, (v) => v.playerCount === 3);
    const lobby = await players();
    expect([a, b, c].map((p) => lobby[p.uid].name)).toEqual(["Ali", "ALİ", "s1kt1r"]);
    await host.call("startGame", { pin });
    const started = await players();
    expect([a, b, c].map((p) => started[p.uid].name)).toEqual(["Ali", "ALİ (2)", "Oyuncu 1"]);
    // the entry stays complete (joinedAt kept)
    expect(started[c.uid].joinedAt).toBe(lobby[c.uid].joinedAt);
  });

  it("maintains meta.playerCount and meta.lastActivityAt on joins and leaves", async () => {
    await newGame();
    const ps = await Promise.all([signInAnon(), signInAnon(), signInAnon()]);
    for (const [i, p] of ps.entries()) await join(p, `Kişi${i}`);
    const m = await eventually(meta, (v) => v.playerCount === 3);
    // concurrent joins: lastActivityAt is one of the join times (only the 6 h abandon check uses it)
    const joins = Object.values(await players()).map((p) => p.joinedAt);
    expect(joins).toContain((await meta()).lastActivityAt);
    expect(m.full).toBe(false);
    expect(m.hostUid).toBeTruthy();
    await leave(ps[0]);
    expect((await eventually(meta, (v) => v.playerCount === 2)).playerCount).toBe(2);
  });

  it("marks the lobby full at club.game.maxPlayers (joins rejected) and reopens it when someone leaves", async () => {
    await newGame();
    // pretend maxPlayers - 1 players are already counted (joining 300 real players is too slow here)
    await adminDb().ref(`games/${pin}/meta/playerCount`).set(club.game.maxPlayers - 1);
    const [last, late] = await Promise.all([signInAnon(), signInAnon()]);
    await join(last, "Sonuncu");
    expect(await eventually(meta, (v) => v.full === true)).toMatchObject({ playerCount: club.game.maxPlayers });
    await expect(join(late, "Geç")).rejects.toThrow();
    await leave(last);
    expect(await eventually(meta, (v) => v.full === false)).toMatchObject({ playerCount: club.game.maxPlayers - 1 });
    await join(late, "Geç");
    expect(await eventually(meta, (v) => v.full === true)).toBeTruthy();
  });

  it("does not resurrect a room or a player that is gone by the time the trigger runs", async () => {
    await newGame();
    const p = await signInAnon();
    await join(p, "Ali");
    await adminDb().ref(`games/${pin}`).remove();
    await new Promise((r) => setTimeout(r, 1500));
    expect(await readRoom(pin)).toBeNull();
  });

  it("a burst of simultaneous joins, identical names included: each counted once, full exactly at the limit", async () => {
    await newGame();
    const N = 25;
    // pretend the lobby has room for exactly N more
    await adminDb().ref(`games/${pin}/meta/playerCount`).set(club.game.maxPlayers - N);
    const ps = await Promise.all(Array.from({ length: N }, () => signInAnon()));
    await Promise.all(ps.map((p, i) => join(p, i % 5 === 0 ? `Kişi${i}` : "Ali")));
    const m = await eventually(meta, (v) => (v.playerCount ?? 0) >= club.game.maxPlayers && v.full === true, 30_000);
    expect(m.playerCount).toBe(club.game.maxPlayers);
    // a name written by the trigger or an event counted twice would show up here
    await new Promise((r) => setTimeout(r, 1500));
    expect(await meta()).toMatchObject({ playerCount: club.game.maxPlayers, full: true });
    const typed = Object.values(await players()).map((p) => p.name);
    expect(typed).toHaveLength(N);
    expect(typed.filter((n) => n === "Ali")).toHaveLength(20);

    await host.call("startGame", { pin });
    const names = Object.values(await players()).map((p) => p.name.toLocaleLowerCase("tr"));
    expect(new Set(names).size).toBe(N);
    expect(await meta()).toMatchObject({ playerCount: N, full: false });
  });

  it("leaving and joining again, and a kick, are counted", async () => {
    await newGame();
    const [a, b] = await Promise.all([signInAnon(), signInAnon()]);
    await join(a, "Deniz");
    await eventually(meta, (v) => v.playerCount === 1);
    await leave(a);
    await eventually(meta, (v) => v.playerCount === 0);
    await join(a, "Deniz");
    await join(b, "DENİZ");
    await eventually(meta, (v) => v.playerCount === 2);
    await host.call("kickPlayer", { pin, uid: b.uid });
    await eventually(meta, (v) => v.playerCount === 1);
    expect(Object.keys(await players())).toEqual([a.uid]);
  });

  it("start recounts the players (a lost trigger cannot leave the count wrong)", async () => {
    await newGame();
    const [a, b] = await Promise.all([signInAnon(), signInAnon()]);
    await join(a, "Ece");
    await join(b, "Efe");
    await eventually(meta, (v) => v.playerCount === 2);
    await adminDb().ref(`games/${pin}/meta`).update({ playerCount: 77, full: true });
    await host.call("startGame", { pin });
    expect(await meta()).toMatchObject({ playerCount: 2, full: false });
  });
});

