/** Order of reads and the state lock in host transitions (rooms.ts replaced by an in-memory room). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { quiz } from "../core/fixtures";
import type { Room } from "../core/room";
import type { GameState } from "../../../shared/types";

const io = vi.hoisted(() => ({ room: {} as Record<string, unknown>, log: [] as string[] }));

vi.mock("./hostAuth", () => ({ requireHostIdentity: vi.fn(), requireAllowedHost: async () => "host" }));
vi.mock("./firebase", () => ({ database: vi.fn(), firestore: vi.fn() }));
vi.mock("./rooms", () => ({
  loadLiveQuiz: async () => quiz,
  readHead: async () => ({ meta: io.room.meta, state: io.room.state }),
  readParts: async (_pin: string, parts: string[]) => {
    io.log.push(`read ${parts.join(",")}`);
    return Object.fromEntries(parts.map((p) => [p, io.room[p]]));
  },
  acquireLock: async (_pin: string, by: string, validate: (s: GameState, now: number) => void) => {
    validate(io.room.state as GameState, Date.now());
    io.log.push("lock");
    return { state: io.room.state, lock: { by, at: 1 } };
  },
  releaseLock: async () => void io.log.push("release"),
  writePatch: async () => void io.log.push("write"),
  updateRoom: vi.fn(),
}));

const { reveal, startGame } = await import("./callables");

const PIN = "123456";
const openQuestion = (state: Partial<GameState> = {}): Room => ({
  meta: { hostUid: "host", quizId: "q1", title: "Deneme", createdAt: 1, questionCount: 2 },
  state: { phase: "question", qIndex: 0, startedAt: Date.now() - 1000, endsAt: Date.now() + 9000, updatedAt: 1, ...state },
  players: { p1: { name: "Ali", joinedAt: 1 } },
  answers: { 0: { p1: { choice: 2, at: Date.now() - 500 } } },
});
const setRoom = (room: Room) => void (io.room = { ...room });

describe("reveal: big nodes are read once, under the lock", () => {
  beforeEach(() => void (io.log.length = 0));

  it("locks first, then reads players/answers/scores/banned a single time", async () => {
    setRoom(openQuestion());
    expect(await reveal(undefined, { pin: PIN, qIndex: 0 })).toEqual({ ok: true });
    expect(io.log).toEqual(["lock", "read players,answers,scores,banned", "write"]);
  });

  it.each([
    ["paused", { pausedAt: Date.now() }, "Soru duraklatıldı; önce devam ettirin."],
    ["lead-in", { startedAt: Date.now() + 60_000 }, "Cevaplama başlamadan cevap gösterilemez."],
    ["wrong phase", { phase: "lobby" as const }, '"reveal" bu aşamada yapılamaz (lobby).'],
  ])("%s: refused before the lock, nothing read or written", async (_name, state, message) => {
    setRoom(openQuestion(state));
    await expect(reveal(undefined, { pin: PIN, qIndex: 0 })).rejects.toMatchObject({ code: "failed-precondition", message });
    expect(io.log).toEqual([]);
  });

  it("an already revealed question answers 'already' without locking", async () => {
    setRoom(openQuestion({ phase: "reveal" }));
    expect(await reveal(undefined, { pin: PIN, qIndex: 0 })).toEqual({ ok: true, already: true });
    expect(io.log).toEqual([]);
  });

  it("start still checks the players before the lock", async () => {
    setRoom({ ...openQuestion({ phase: "lobby", qIndex: -1 }), players: undefined });
    await expect(startGame(undefined, { pin: PIN })).rejects.toMatchObject({ code: "failed-precondition" });
    expect(io.log).toEqual(["read players,banned"]);
  });
});
