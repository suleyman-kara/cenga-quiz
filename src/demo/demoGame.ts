/**
 * In-browser demo game for the test page (/demo). It runs the REAL server logic
 * (functions/src/core: plan* transitions, scoring, name sanitizing) on an in-memory room
 * instead of Realtime Database + Cloud Functions, so the real stage and phone pages can be
 * driven end to end without Firebase. Bots join and answer; the phone player is DEMO_UID.
 */
import type { AnswerEntry, GameMeta, HostAction, HostActionMap, LockAction, PlayerEntry, Quiz } from "../../shared/types";
import { DEFAULT_THEME, type ThemeId } from "../../shared/themes";
import {
  planEnd,
  planExtend,
  planKickMany,
  planNext,
  planPause,
  planResume,
  planReveal,
  planSetLobbyLocked,
  planShowLeaderboard,
  planSkip,
  planStart,
  type OpContext,
} from "../../functions/src/core/ops";
import { applyPatch, newRoom, type Patch, type Room } from "../../functions/src/core/room";
import { stepStatus } from "../../functions/src/core/transitions";
import { GameError } from "../../functions/src/core/errors";
import { club } from "../club.config";
import { gamePath } from "../game/paths";

export const DEMO_PIN = "100000";
/** the phone player's uid (the demo's "signed-in user") */
export const DEMO_UID = "demo-me";
const HOST_UID = "demo-host";

const BOT_NAMES = [
  "Ayşe", "Mehmet", "Zeynep", "Can", "Elif", "Burak", "Deniz", "Ece", "Emre", "Selin",
  "Kaan", "Derya", "Mert", "İrem", "Onur", "Buse", "Arda", "Gizem", "Tolga", "Melis",
  "Ozan", "Ceren", "Barış", "Nehir", "Umut", "Pelin", "Efe", "Sude", "Kerem",
];
export const MAX_BOTS = BOT_NAMES.length;

export type GameCheckResult =
  | { kind: "ok" }
  | { kind: "rejoin"; name: string }
  | { kind: "notFound" | "started" | "banned" | "locked" | "full" };

export interface DemoOptions {
  quiz: Quiz;
  theme: ThemeId;
  /** simulated players besides the phone player (0..MAX_BOTS) */
  bots: number;
  /** cap every question at this many seconds (quick runs) */
  seconds?: number;
  now?: () => number;
  /** setTimeout-like; returns a cancel function */
  schedule?: (fn: () => void, ms: number) => () => void;
  random?: () => number;
}

export interface DemoGame {
  readonly pin: string;
  readonly uid: string;
  read(path: string): unknown;
  subscribe(path: string, cb: (value: unknown) => void): () => void;
  hostCall<A extends HostAction>(action: A, req: HostActionMap[A]["req"]): Promise<HostActionMap[A]["res"]>;
  checkGame(pin: string): Promise<GameCheckResult>;
  joinGame(name: string): Promise<void>;
  submitAnswer(qIndex: number, choice: number): Promise<void>;
  leaveLobby(): Promise<void>;
  setTheme(theme: ThemeId): void;
  dispose(): void;
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

/** Step actions carry the qIndex the host screen is on; a repeat answers `already` like the server. */
const STEP: Partial<Record<HostAction, LockAction>> = {
  reveal: "reveal",
  showLeaderboard: "showLeaderboard",
  nextQuestion: "next",
  pauseQuestion: "pause",
  resumeQuestion: "resume",
  extendTime: "extend",
  skipQuestion: "skip",
};

export function createDemoGame(opts: DemoOptions): DemoGame {
  const now = opts.now ?? Date.now;
  const schedule = opts.schedule ?? defaultSchedule;
  const random = opts.random ?? Math.random;
  const quiz: Quiz = opts.seconds
    ? { ...opts.quiz, questions: opts.quiz.questions.map((q) => ({ ...q, seconds: opts.seconds })) }
    : opts.quiz;

  const meta: GameMeta = {
    hostUid: HOST_UID,
    quizId: "demo",
    title: quiz.title,
    createdAt: now(),
    questionCount: quiz.questions.length,
  };
  if (opts.theme !== DEFAULT_THEME) meta.theme = opts.theme;
  let room: Room = { ...newRoom(meta, now()), hostOnline: true } as Room;

  const subs = new Set<{ path: string; cb: (v: unknown) => void; last: string }>();
  const timers = new Set<() => void>();
  let disposed = false;

  const at = (path: string): unknown => {
    if (path.startsWith(".info/")) return path === ".info/connected" ? true : 0;
    const prefix = `${gamePath(DEMO_PIN)}`;
    if (path !== prefix && !path.startsWith(`${prefix}/`)) return null;
    let v: unknown = room;
    for (const part of path.slice(prefix.length).split("/").filter(Boolean)) {
      if (v === null || typeof v !== "object") return null;
      v = (v as Record<string, unknown>)[part];
    }
    return v ?? null;
  };

  const notify = () => {
    for (const s of subs) {
      const v = at(s.path);
      const json = JSON.stringify(v);
      if (json !== s.last) {
        s.last = json;
        s.cb(v);
      }
    }
  };

  const apply = (patch: Patch) => {
    room = applyPatch(room, patch);
    notify();
    afterChange();
  };

  const later = (fn: () => void, ms: number) => {
    const cancel = schedule(() => {
      timers.delete(cancel);
      if (!disposed) fn();
    }, ms);
    timers.add(cancel);
  };

  const players = () => (room.players ?? {}) as Record<string, PlayerEntry>;
  /** What the join/leave database triggers keep up to date in production. */
  const recount = (): Patch => {
    const count = Object.keys(players()).length;
    return { "meta/playerCount": count, "meta/full": count >= club.game.maxPlayers, "meta/lastActivityAt": now() };
  };
  const withRecount = (patch: Patch) => {
    room = applyPatch(room, patch);
    apply(recount());
  };
  const join = (uid: string, name: string) => withRecount({ [`players/${uid}`]: { name, joinedAt: now() } });

  // bots trickle into the lobby (each join plays the stage's join sound)
  const botCount = Math.max(0, Math.min(MAX_BOTS, Math.floor(opts.bots)));
  for (let i = 0; i < botCount; i++) {
    later(() => {
      // the same rules as a real join: open lobby, not full, not kicked
      if (room.state?.phase === "lobby" && !room.meta?.locked && !room.meta?.full && !room.banned?.[`bot-${i}`]) {
        join(`bot-${i}`, BOT_NAMES[i]);
      }
    }, 1200 + i * (700 + Math.floor(random() * 900)));
  }

  // bots answer each question once it opens: most of them right, a few never
  let answeredFor = -1;
  function afterChange() {
    const s = room.state;
    if (!s || s.phase !== "question" || s.qIndex === answeredFor) return;
    answeredFor = s.qIndex;
    const q = quiz.questions[s.qIndex];
    const span = Math.max(1000, s.endsAt - s.startedAt);
    for (const uid of Object.keys(players())) {
      if (!uid.startsWith("bot-")) continue;
      const r = random();
      if (r > 0.92) continue;
      const choice = r < 0.62 ? q.correct : Math.floor(random() * q.options.length);
      const delay = s.startedAt - now() + 400 + Math.floor(random() * span * 0.75);
      later(() => writeAnswer(uid, s.qIndex, choice), Math.max(0, delay));
    }
  }

  function writeAnswer(uid: string, qIndex: number, choice: number) {
    const s = room.state;
    // what the rules allow: the open question, not paused, only once
    if (!s || s.phase !== "question" || s.qIndex !== qIndex || s.pausedAt || now() < s.startedAt) return false;
    const answers = (room.answers as Record<string, Record<string, AnswerEntry>> | undefined)?.[qIndex];
    if (answers?.[uid]) return false;
    apply({ [`answers/${qIndex}/${uid}`]: { choice, at: now() } satisfies AnswerEntry });
    return true;
  }

  const ctx = (): OpContext => ({
    uid: HOST_UID,
    now: now(),
    config: club.game,
    quiz,
    namePrefix: club.locale === "en" ? "Player" : "Oyuncu",
  });

  function run<A extends HostAction>(action: A, req: HostActionMap[A]["req"]): HostActionMap[A]["res"] {
    const r = req as Record<string, unknown>;
    const step = STEP[action];
    if (step && room.state && stepStatus(room.state, step, r.qIndex as number) === "already") {
      return { ok: true, already: true } as HostActionMap[A]["res"];
    }
    if (action === "endGame" && room.state?.phase === "ended") {
      return { ok: true, already: true, resultId: "demo" } as HostActionMap[A]["res"];
    }
    switch (action) {
      case "startGame":
        apply(planStart(room, ctx()));
        break;
      case "reveal":
        apply(planReveal(room, ctx()));
        break;
      case "showLeaderboard":
        apply(planShowLeaderboard(room, ctx()));
        break;
      case "nextQuestion":
        apply(planNext(room, ctx()));
        break;
      case "endGame":
        apply(planEnd(room, ctx()));
        return { ok: true, resultId: "demo" } as HostActionMap[A]["res"];
      case "kickPlayer":
        withRecount(planKickMany(room, ctx(), [r.uid as string]));
        break;
      case "kickPlayers":
        withRecount(planKickMany(room, ctx(), r.uids as string[]));
        break;
      case "setLobbyLocked":
        apply(planSetLobbyLocked(room, ctx(), r.locked as boolean));
        return { ok: true, locked: r.locked as boolean } as HostActionMap[A]["res"];
      case "pauseQuestion":
        apply(planPause(room, ctx()));
        break;
      case "resumeQuestion":
        apply(planResume(room, ctx()));
        break;
      case "extendTime":
        apply(planExtend(room, ctx(), r.seconds as number));
        break;
      case "skipQuestion":
        apply(planSkip(room, ctx()));
        break;
      default:
        throw new GameError("invalid-argument", `Demo bu işlemi desteklemiyor: ${action}`);
    }
    return { ok: true } as HostActionMap[A]["res"];
  }

  return {
    pin: DEMO_PIN,
    uid: DEMO_UID,
    read: at,
    subscribe(path, cb) {
      const s = { path, cb, last: "" };
      const v = at(path);
      s.last = JSON.stringify(v);
      subs.add(s);
      cb(v);
      return () => subs.delete(s);
    },
    async hostCall(action, req) {
      try {
        return run(action, req);
      } catch (err) {
        // shaped like a callable HttpsError, so the stage shows the server's Turkish message
        if (err instanceof GameError) throw Object.assign(new Error(err.message), { code: `functions/${err.code}` });
        throw err;
      }
    },
    async checkGame(pin) {
      if (pin !== DEMO_PIN || !room.meta || room.state?.phase === "ended") return { kind: "notFound" };
      if (room.banned?.[DEMO_UID]) return { kind: "banned" };
      const me = players()[DEMO_UID];
      if (me) return { kind: "rejoin", name: me.name };
      if (room.state?.phase !== "lobby") return { kind: "started" };
      if (room.meta.locked) return { kind: "locked" };
      if (room.meta.full) return { kind: "full" };
      return { kind: "ok" };
    },
    async joinGame(name) {
      const check = await this.checkGame(DEMO_PIN);
      if (check.kind !== "ok") throw new GameError("permission-denied", "PERMISSION_DENIED");
      join(DEMO_UID, name);
    },
    async submitAnswer(qIndex, choice) {
      if (!writeAnswer(DEMO_UID, qIndex, choice)) throw new GameError("permission-denied", "PERMISSION_DENIED");
    },
    async leaveLobby() {
      if (room.state?.phase !== "lobby") throw new GameError("permission-denied", "PERMISSION_DENIED");
      if (!players()[DEMO_UID]) return;
      withRecount({ [`players/${DEMO_UID}`]: null });
    },
    setTheme(theme) {
      apply({ "meta/theme": theme === DEFAULT_THEME ? null : theme });
    },
    dispose() {
      disposed = true;
      for (const cancel of timers) cancel();
      timers.clear();
      subs.clear();
    },
  };
}
