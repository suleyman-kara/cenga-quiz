import { describe, it, expect, beforeEach } from "vitest";
import type { GameState, PlayerEntry, RevealData } from "../../shared/types";
import { paths } from "../game/paths";
import { DEMO_PIN, DEMO_UID, createDemoGame, type DemoGame } from "./demoGame";
import sample from "../../quizzes/ornek.json";
import type { Quiz } from "../../shared/types";

/** Manual clock + timer queue so the demo runs deterministically. */
function fakeTime(start = 1_000_000) {
  let now = start;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let seq = 0;
  return {
    now: () => now,
    schedule: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.push({ at: now + ms, fn, id });
      return () => {
        timers = timers.filter((t) => t.id !== id);
      };
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        now = next.at;
        next.fn();
      }
      now = end;
    },
  };
}

const quiz = sample as unknown as Quiz;
let time: ReturnType<typeof fakeTime>;
let game: DemoGame;
const state = () => game.read(paths.state(DEMO_PIN)) as GameState;

beforeEach(() => {
  time = fakeTime();
  game = createDemoGame({ quiz, theme: "newyear", bots: 5, now: time.now, schedule: time.schedule, random: () => 0.3 });
});

describe("demo game", () => {
  it("starts as a themed lobby that bots join one by one; the host is online", () => {
    expect(state().phase).toBe("lobby");
    expect(game.read(paths.meta(DEMO_PIN))).toMatchObject({ title: quiz.title, theme: "newyear", questionCount: quiz.questions.length });
    expect(game.read(paths.hostOnline(DEMO_PIN))).toBe(true);
    expect(Object.keys((game.read(paths.players(DEMO_PIN)) as object | null) ?? {})).toHaveLength(0);
    time.advance(60_000);
    expect(Object.keys(game.read(paths.players(DEMO_PIN)) as object)).toHaveLength(5);
    expect(game.read(paths.meta(DEMO_PIN))).toMatchObject({ playerCount: 5 });
  });

  it("the phone player joins through the real join checks and gets the demo uid", async () => {
    expect(await game.checkGame(DEMO_PIN)).toEqual({ kind: "ok" });
    expect(await game.checkGame("111111")).toEqual({ kind: "notFound" });
    await game.joinGame("Sen");
    expect((game.read(paths.player(DEMO_PIN, DEMO_UID)) as PlayerEntry).name).toBe("Sen");
    expect(await game.checkGame(DEMO_PIN)).toEqual({ kind: "rejoin", name: "Sen" });
  });

  it("a duplicate or blocked name stays as typed in the lobby and is changed by start, like the server", async () => {
    for (const [typed, final] of [["AYŞE", "AYŞE (2)"], ["s1kt1r", "Oyuncu 1"]]) {
      const g = createDemoGame({ quiz, theme: "default", bots: 1, now: time.now, schedule: time.schedule, random: () => 0.3 });
      time.advance(5_000); // the first bot, "Ayşe", is in
      const myName = () => (g.read(paths.player(DEMO_PIN, DEMO_UID)) as PlayerEntry).name;
      await g.joinGame(typed);
      expect(myName()).toBe(typed);
      await g.hostCall("startGame", { pin: DEMO_PIN });
      expect(myName()).toBe(final);
      g.dispose();
    }
  });

  it("runs the real server transitions: start → answers → reveal → leaderboard → next → end", async () => {
    time.advance(60_000);
    await game.joinGame("Sen");
    await game.hostCall("startGame", { pin: DEMO_PIN });
    expect(state().phase).toBe("question");
    expect(state().qIndex).toBe(0);
    // options only after the lead-in, like the rules
    time.advance(state().startedAt - time.now());
    expect(game.read(paths.options(DEMO_PIN, 0))).toEqual(quiz.questions[0].options);

    await game.submitAnswer(0, quiz.questions[0].correct);
    time.advance(30_000); // bots answer during the question
    expect(Object.keys(game.read(paths.answers(DEMO_PIN, 0)) as object).length).toBeGreaterThanOrEqual(2);

    await game.hostCall("reveal", { pin: DEMO_PIN, qIndex: 0 });
    expect(state().phase).toBe("reveal");
    expect((game.read(paths.reveal(DEMO_PIN)) as RevealData).correct).toBe(quiz.questions[0].correct);
    expect((game.read(paths.score(DEMO_PIN, DEMO_UID)) as { score: number }).score).toBeGreaterThan(0);

    await game.hostCall("showLeaderboard", { pin: DEMO_PIN, qIndex: 0 });
    expect(state().phase).toBe("leaderboard");
    await game.hostCall("nextQuestion", { pin: DEMO_PIN, qIndex: 0 });
    expect(state().qIndex).toBe(1);
    expect(await game.hostCall("endGame", { pin: DEMO_PIN })).toMatchObject({ ok: true });
    expect(state().phase).toBe("ended");
  });

  it("a repeated step (double click) answers already, like the server", async () => {
    time.advance(60_000);
    await game.hostCall("startGame", { pin: DEMO_PIN });
    time.advance(60_000);
    await game.hostCall("reveal", { pin: DEMO_PIN, qIndex: 0 });
    expect(await game.hostCall("reveal", { pin: DEMO_PIN, qIndex: 0 })).toEqual({ ok: true, already: true });
  });

  it("pause, extra time, skip, lock and kick use the same plans", async () => {
    time.advance(60_000);
    const uids = Object.keys(game.read(paths.players(DEMO_PIN)) as object);
    await game.hostCall("setLobbyLocked", { pin: DEMO_PIN, locked: true });
    expect(game.read(paths.meta(DEMO_PIN))).toMatchObject({ locked: true });
    await game.hostCall("kickPlayer", { pin: DEMO_PIN, uid: uids[0] });
    expect(game.read(paths.player(DEMO_PIN, uids[0]))).toBeNull();
    await game.hostCall("startGame", { pin: DEMO_PIN });
    time.advance(state().startedAt - time.now() + 1000);
    const endsAt = state().endsAt;
    await game.hostCall("extendTime", { pin: DEMO_PIN, qIndex: 0, seconds: 15 });
    expect(state().endsAt).toBe(endsAt + 15_000);
    await game.hostCall("pauseQuestion", { pin: DEMO_PIN, qIndex: 0 });
    expect(state().pausedAt).toBeDefined();
    await game.hostCall("resumeQuestion", { pin: DEMO_PIN, qIndex: 0 });
    await game.hostCall("skipQuestion", { pin: DEMO_PIN, qIndex: 0 });
    expect(state().qIndex).toBe(1);
  });

  it("keeps playerCount right on kicks and leaves; bots never join a locked lobby or after a kick", async () => {
    time.advance(1_500); // first bot is in (1.2 s), the second not yet
    const first = Object.keys(game.read(paths.players(DEMO_PIN)) as object);
    expect(first).toHaveLength(1);
    await game.joinGame("Sen");
    await game.leaveLobby();
    await game.leaveLobby(); // not in the room: no change
    expect(game.read(paths.meta(DEMO_PIN))).toMatchObject({ playerCount: 1 });
    await game.hostCall("kickPlayer", { pin: DEMO_PIN, uid: first[0] });
    expect(game.read(paths.meta(DEMO_PIN))).toMatchObject({ playerCount: 0 });
    await game.hostCall("setLobbyLocked", { pin: DEMO_PIN, locked: true });
    time.advance(60_000);
    expect(game.read(paths.players(DEMO_PIN))).toBeNull();
    await game.hostCall("setLobbyLocked", { pin: DEMO_PIN, locked: false });
    time.advance(60_000);
    expect(game.read(paths.player(DEMO_PIN, first[0]))).toBeNull(); // banned stays out
  });

  it("server refusals carry the callable error code and the Turkish message", async () => {
    await expect(game.hostCall("startGame", { pin: DEMO_PIN })).rejects.toMatchObject({
      code: "functions/failed-precondition",
      message: "Başlatmak için en az bir oyuncu gerekli.",
    });
  });

  it("switching the theme updates meta live", () => {
    game.setTheme("default");
    expect(game.read(paths.meta(DEMO_PIN))).not.toHaveProperty("theme");
    game.setTheme("newyear");
    expect(game.read(paths.meta(DEMO_PIN))).toMatchObject({ theme: "newyear" });
  });

  it("subscribers get the current value at once and only real changes afterwards", () => {
    const seen: unknown[] = [];
    const off = game.subscribe(paths.state(DEMO_PIN), (v) => seen.push((v as GameState).phase));
    expect(seen).toEqual(["lobby"]);
    time.advance(60_000); // joins change players/meta, not state
    expect(seen).toEqual(["lobby"]);
    off();
    expect(game.read(".info/serverTimeOffset")).toBe(0);
  });

  it("short mode caps question time for quick checks", async () => {
    const fast = createDemoGame({ quiz, theme: "default", bots: 2, now: time.now, schedule: time.schedule, random: () => 0.5, seconds: 8 });
    time.advance(60_000);
    await fast.hostCall("startGame", { pin: DEMO_PIN });
    const s = fast.read(paths.state(DEMO_PIN)) as GameState;
    expect(s.endsAt - s.startedAt).toBe(8_000);
  });
});
