/**
 * IO side of the join/leave database triggers on games/{pin}/players/{uid}: they only keep
 * meta.playerCount, meta.full and meta.lastActivityAt current.
 *
 * Joins arrive in a burst, so the count uses a server-side increment: no transaction on the shared
 * meta node and no read of the whole players list. Names stay as typed until the game starts (the
 * stage masks blocked ones and marks duplicates); the start transition makes every name allowed and
 * unique, and recounts the players (core/ops.planStart).
 */
import { ServerValue } from "firebase-admin/database";
import type { PlayerEntry } from "../../../shared/types";
import { fullAfterCount } from "../core/joins";
import { gameConfig } from "./config";
import { database } from "./firebase";

/**
 * The room was removed while this trigger ran (cleanup, a crashed create): undo what our writes
 * re-created — a ghost meta with only the counter.
 */
async function roomGone(pin: string): Promise<boolean> {
  const db = await database();
  if ((await db.ref(`games/${pin}/meta/createdAt`).get()).exists()) return false;
  await db.ref(`games/${pin}/meta`).remove();
  return true;
}

/** meta.full from the current count (written only when it changes). */
async function syncFull(pin: string): Promise<number | null> {
  const db = await database();
  const meta = db.ref(`games/${pin}/meta`);
  const [count, full] = await Promise.all([meta.child("playerCount").get(), meta.child("full").get()]);
  if (!count.exists()) return null;
  const playerCount = Math.max(0, Number(count.val()) || 0);
  const shouldBeFull = fullAfterCount(playerCount, gameConfig.maxPlayers);
  if (full.val() !== shouldBeFull) await meta.update({ full: shouldBeFull });
  return playerCount;
}

export interface JoinOutcome {
  /** false: the room was gone, nothing written */
  counted: boolean;
  playerCount: number | null;
}

export async function onPlayerJoined(pin: string, entry: unknown): Promise<JoinOutcome> {
  const db = await database();
  const meta = db.ref(`games/${pin}/meta`);
  // a room removed meanwhile is never re-created (the increment below would write into it)
  if (!(await meta.child("createdAt").get()).exists()) return { counted: false, playerCount: null };
  const at = (entry as Partial<PlayerEntry> | null)?.joinedAt;
  const joinedAt = typeof at === "number" ? at : Date.now();
  // lastActivityAt only feeds the 6 h abandon check: a concurrent join's time is close enough
  await meta.update({ playerCount: ServerValue.increment(1), lastActivityAt: joinedAt });
  const playerCount = await syncFull(pin);
  return (await roomGone(pin)) ? { counted: false, playerCount: null } : { counted: true, playerCount };
}

export async function onPlayerLeft(pin: string): Promise<number | null> {
  const db = await database();
  const meta = db.ref(`games/${pin}/meta`);
  if (!(await meta.child("createdAt").get()).exists()) return null;
  await meta.update({ playerCount: ServerValue.increment(-1) });
  // never below 0 (a lost join event, or a leave delivered twice)
  const count = Number((await meta.child("playerCount").get()).val()) || 0;
  if (count < 0) await meta.update({ playerCount: 0 });
  const playerCount = await syncFull(pin);
  return (await roomGone(pin)) ? null : playerCount;
}
