import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import type { GameState, Leaderboard, PlayerScore, RevealData, ShownQuestion } from "../../shared/types";
import {
  useBanned,
  useGameState,
  useHostOnline,
  useLeaderboard,
  useMyPlayer,
  useMeta,
  useMyScore,
  usePlayerUid,
  useQuestion,
  useQuestionOptions,
  useReveal,
  useServerNow,
} from "../game/hooks";
import { fetchOwnAnswer, leaveLobby, submitAnswer } from "../game/actions";
import { useConnectionLost } from "../game/connection";
import { answeredChoice, clearSession, finishSession, loadSession, markAnswered } from "../game/session";
import { useWakeLock } from "../host/useWakeLock";
import { shownQuestion } from "../game/question";
import { isPermissionDenied } from "../errors";
import { Layout } from "../components/Layout";
import { ChoiceButton } from "../components/ChoiceButton";
import { ChoiceShape } from "../components/ChoiceShape";
import { Countdown, remaining, remainingSeconds } from "../components/Countdown";
import { Loading } from "../components/Loading";
import { StreakBadge } from "../components/StreakBadge";
import { GapLine, MoveLine } from "../components/GapLine";
import { DoubleBadge } from "../components/DoubleBadge";
import { Leaderboard as LeaderboardList, isHotStreak } from "../components/Leaderboard";
import { Confetti } from "../components/Confetti";
import { Snowfall } from "../components/Snowfall";
import { Garland } from "../components/Garland";
import { useGameTheme } from "../theme/useGameTheme";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { club } from "../club.config";
import { t } from "../i18n";

/**
 * Player screen. Subscribes ONLY to state, question, reveal, leaderboard and
 * the player's own score / player entry / banned flag (see TRAFFIC RULE in game/hooks.ts).
 */
export function PlayerGame() {
  const { pin = "" } = useParams();
  const navigate = useNavigate();
  const session = loadSession(pin);
  const uid = usePlayerUid();
  const state = useGameState(pin);
  const questionNode = useQuestion(pin);
  // options become readable at startedAt (rules): until then the phone shows only the text
  const current = !!state && questionNode?.index === state.qIndex;
  const options = useQuestionOptions(pin, questionNode?.index ?? -1, current ? state!.startedAt : null);
  const question = shownQuestion(questionNode, current ? options : undefined);
  const reveal = useReveal(pin);
  const leaderboard = useLeaderboard(pin);
  const score = useMyScore(pin, uid);
  const me = useMyPlayer(pin, uid);
  const banned = useBanned(pin, uid);
  const lost = useConnectionLost();
  const now = useServerNow();
  const hostOnline = useHostOnline(pin);
  const meta = useMeta(pin);
  const look = useGameTheme(meta?.theme);
  const [askLeave, setAskLeave] = useState(false);

  // Kicked (banned/{uid}) or dropped by the server at start (capacity): own entry is gone.
  const removed = banned === true || (me === null && !!state && state.phase !== "ended");
  const over = state === null || state?.phase === "ended";
  // a locked phone drops the realtime connection: keep the screen on while the game runs
  useWakeLock(!!session && !!state && !over && !removed);
  // a finished game must not capture the next visit to the join screen
  useEffect(() => {
    if (over) finishSession(pin);
  }, [over, pin]);
  // mid-game only (a lobby simply waits); a short blip is not worth a notice
  const running = !!state && !over && state.phase !== "lobby" && !removed;
  const hostAway = useAfter(running && hostOnline === null, HOST_AWAY_MS);

  if (!session) return <Navigate to={`/?pin=${pin}`} replace />;

  const leave = () => {
    clearSession(pin);
    navigate("/", { replace: true });
  };
  // wrong game or a typo in the name: leave the lobby and join again
  const leaveAndRejoin = async () => {
    setAskLeave(false);
    await leaveLobby(pin).catch(() => undefined);
    clearSession(pin);
    navigate(`/?pin=${pin}`, { replace: true });
  };

  const name = me?.name ?? session.name;
  const computing = !!state?.lock && state.lock.at > now - 30_000;

  let body: ReactNode;
  if (state === undefined) body = <Loading variant="text" />;
  else if (removed)
    body = (
      <div className="card center stack gone" role="status">
        <p className="lead">{t("player.kicked")}</p>
        <button type="button" className="btn btn--primary" onClick={leave}>
          {t("player.backToJoin")}
        </button>
      </div>
    );
  else if (state === null)
    body = (
      <div className="card center stack gone">
        <p className="lead">{t("player.gameGone")}</p>
        <button type="button" className="btn btn--primary" onClick={leave}>
          {t("player.backToJoin")}
        </button>
      </div>
    );
  else
    switch (state.phase) {
      case "lobby":
        body = (
          <div className="player-lobby center stack">
            <div className="orbit">
              <span className="orbit__ring" aria-hidden="true">
                {club.choices.map((c, i) => (
                  <span key={c.id} className="orbit__item" data-choice={i} style={{ "--i": i } as CSSProperties}>
                    <ChoiceShape index={i} />
                  </span>
                ))}
              </span>
              <p className="name-badge">{name}</p>
            </div>
            <h1 className="headline">{t("player.lobbyTitle")}</h1>
            <p className="lead muted">{t("player.lobbyHint")}</p>
            {typeof meta?.playerCount === "number" && meta.playerCount > 0 && (
              <p className="lobby-count">{t("player.lobbyCount", { count: meta.playerCount })}</p>
            )}
            <span className="wait-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => setAskLeave(true)}>
              {t("player.leaveLobby")}
            </button>
          </div>
        );
        break;
      case "question":
        body = (
          <QuestionView
            key={state.qIndex}
            pin={pin}
            state={state}
            question={question?.index === state.qIndex ? question : null}
            // paused by the host: the clock stands at pausedAt
            now={state.pausedAt ? Math.min(now, state.pausedAt) : now}
            lost={lost}
          />
        );
        break;
      case "reveal":
        body = (
          <>
            <VerdictCelebration score={score} />
            <RevealView score={score} reveal={reveal} question={question} />
          </>
        );
        break;
      case "leaderboard":
        body = <RankView score={score} leaderboard={leaderboard} />;
        break;
      case "ended":
        body = <EndedView score={score} leaderboard={leaderboard} onLeave={leave} />;
        break;
    }

  return (
    <Layout
      offline={lost}
      badge={look.badge && t(look.badge)}
      aside={
        state?.phase === "lobby" ? (
          <span className="chip">{t("join.pinChip", { pin })}</span>
        ) : (
          <span className="chip">{name}</span>
        )
      }
    >
      <section className="player">
        {look.decor === "snow" && (
        <>
          <Snowfall variant="phone" />
          <Garland variant="phone" />
        </>
      )}
        {hostAway && !lost && (
          <p className="host-away" role="status">
            {t("player.hostAway")}
          </p>
        )}
        {computing && !removed && (
          <p className="computing" role="status">
            {t("common.computing")}
          </p>
        )}
        <span className="sr-only" aria-live="polite" data-phase-announcer>
          {state?.phase === "question" && !removed && question?.index === state.qIndex
            ? `${t("player.questionN", { n: state.qIndex + 1 })}: ${question.text}`
            : ""}
        </span>
        {body}
      </section>
      <ConfirmDialog
        open={askLeave && state?.phase === "lobby"}
        message={t(meta?.locked ? "player.leaveConfirmLocked" : "player.leaveConfirm")}
        confirmLabel={t("player.leaveOk")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => void leaveAndRejoin()}
        onCancel={() => setAskLeave(false)}
      />
    </Layout>
  );
}

/** The host's screen has to be gone this long before the players are told. */
export const HOST_AWAY_MS = 10_000;

/** true once `cond` has held for `ms` in a row. */
function useAfter(cond: boolean, ms: number): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    setDone(false);
    if (!cond) return;
    const id = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(id);
  }, [cond, ms]);
  return cond && done;
}

type Submission =
  | { kind: "idle" }
  | { kind: "sending"; choice: number }
  | { kind: "sent"; choice: number }
  | { kind: "failed" }
  | { kind: "rejected" };

/** A write neither confirmed nor refused after this long is checked against the server. */
export const SEND_VERIFY_MS = 8000;

/** PERMISSION_DENIED within the last second is the deadline (clock skew), not a retryable glitch. */
function isTooLate(err: unknown, state: GameState, now: number): boolean {
  return isPermissionDenied(err) && state.endsAt - now < 1000;
}

/** Screen-reader announcement only at 10 and 5 seconds left (not every tick). */
function announcement(secs: number): string {
  if (secs <= 0 || secs > 10) return "";
  return t("player.secondsLeft", { seconds: secs <= 5 ? 5 : 10 });
}

function QuestionView({
  pin,
  state,
  question,
  now,
  lost,
}: {
  pin: string;
  state: GameState;
  question: ShownQuestion | null;
  now: number;
  /** realtime connection dropped: writes are queued by the SDK and sent on reconnect */
  lost: boolean;
}) {
  const [sub, setSub] = useState<Submission>(() => {
    const prev = answeredChoice(pin, state.qIndex);
    return prev === null ? { kind: "idle" } : { kind: "sent", choice: prev };
  });
  // bumped after a failed send so the ChoiceButtons remount (their fired-once guard resets)
  const [attempt, setAttempt] = useState(0);
  const nowRef = useRef(now);
  nowRef.current = now;
  const lostRef = useRef(lost);
  lostRef.current = lost;
  const alive = useRef(true);
  const verifyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    alive.current = true;
    return () => {
      // A new question/phase while pending: the answer counts as not sent (nothing persisted).
      alive.current = false;
      clearTimeout(verifyTimer.current);
    };
  }, []);

  /** Asks the server whether our answer is recorded; if so, shows it as sent. Resolves to found. */
  const verify = async (): Promise<boolean> => {
    let choice: number | null = null;
    try {
      choice = await fetchOwnAnswer(pin, state.qIndex);
    } catch {
      return false;
    }
    if (choice === null) return false;
    markAnswered(pin, state.qIndex, choice);
    if (alive.current) setSub({ kind: "sent", choice });
    return true;
  };

  // Reloaded before markAnswered ran (or storage unavailable): the server may still have it.
  useEffect(() => {
    if (answeredChoice(pin, state.qIndex) !== null) return;
    void fetchOwnAnswer(pin, state.qIndex)
      .then((choice) => {
        if (choice === null || !alive.current) return;
        markAnswered(pin, state.qIndex, choice);
        setSub((cur) => (cur.kind === "sent" ? cur : { kind: "sent", choice }));
      })
      .catch(() => undefined);
  }, []);

  const leadIn = now < state.startedAt;
  const timeUp = remaining(state.endsAt, now) === 0;

  if (!question) return <Loading />;

  const busy = sub.kind === "sending" || sub.kind === "sent" || sub.kind === "rejected";
  const failedOrRejected = (err: unknown) => {
    // Past endsAt (typically PERMISSION_DENIED from the rules): the answer was not received.
    if (remaining(state.endsAt, nowRef.current) === 0 || isTooLate(err, state, nowRef.current)) {
      setSub({ kind: "rejected" });
    } else {
      setSub({ kind: "failed" });
      setAttempt((a) => a + 1);
    }
  };
  const choose = (i: number) => {
    if (busy || timeUp || leadIn || state.pausedAt || question.options.length < question.optionCount) return;
    setSub({ kind: "sending", choice: i });
    navigator.vibrate?.(30);
    let settled = false;
    let waitedOffline = false;
    clearTimeout(verifyTimer.current);
    // While offline the SDK keeps the write queued and sends it on reconnect: wait for the
    // connection instead of failing, then give the write the usual time to be confirmed.
    const arm = (ms: number) => {
      verifyTimer.current = setTimeout(() => {
        if (settled || !alive.current) return;
        if (lostRef.current) {
          waitedOffline = true;
          arm(1000);
          return;
        }
        if (waitedOffline) {
          waitedOffline = false;
          arm(SEND_VERIFY_MS);
          return;
        }
        void verify().then((found) => {
          if (!found && !settled && alive.current) failedOrRejected(null);
        });
      }, ms);
    };
    arm(SEND_VERIFY_MS);
    submitAnswer(pin, state.qIndex, i).then(
      () => {
        settled = true;
        clearTimeout(verifyTimer.current);
        // Only a write the server accepted counts as answered.
        markAnswered(pin, state.qIndex, i);
        if (alive.current) setSub({ kind: "sent", choice: i });
      },
      async (err: unknown) => {
        settled = true;
        clearTimeout(verifyTimer.current);
        if (!alive.current) return;
        // The write-once rule also denies a resend of an answer the server already accepted.
        if (isPermissionDenied(err) && (await verify())) return;
        if (alive.current) failedOrRejected(err);
      },
    );
  };

  // answering opened but the options are still on their way (a few ms): shapes only, not tappable
  const loading = question.options.length < question.optionCount;
  const paused = !!state.pausedAt;
  const locked = busy || timeUp || leadIn || loading || paused;
  const picked = sub.kind === "sending" || sub.kind === "sent" ? sub.choice : null;
  const secs = remainingSeconds(state.endsAt, now);
  return (
    <div
      className="player-question"
      data-locked={locked || undefined}
      data-leadin={leadIn || undefined}
      data-double={question.double || undefined}
    >
      {/* 2× questions: a soft pulsing tint around the screen edge (decorative) */}
      {question.double && <span className="double-edge" aria-hidden="true" />}
      <div className="player-question__top">
        <span className="chip">{t("player.questionN", { n: state.qIndex + 1 })}</span>
        {question.double && <DoubleBadge className="double-badge--phone" />}
        {!leadIn && <Countdown endsAt={state.endsAt} totalSeconds={question.seconds} serverNow={now} />}
      </div>
      <span className="sr-only" aria-live="polite" data-countdown-announcer>
        {leadIn ? "" : announcement(secs)}
      </span>
      <h1 className="player-question__text">{question.text}</h1>
      {question.imageUrl && <QuestionImage key={question.imageUrl} url={question.imageUrl} big={leadIn} />}
      {leadIn ? (
        <div className="getready" role="status">
          <p className="getready__title">{t("player.getReady")}</p>
          <p className="getready__num" aria-hidden="true">
            {remainingSeconds(state.startedAt, now)}
          </p>
        </div>
      ) : paused && sub.kind !== "sent" && sub.kind !== "sending" ? (
        <div className="locked locked--timeup" role="status">
          <svg className="locked__clock" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M9 6v12M15 6v12" />
          </svg>
          <p className="locked__title">{t("hostGame.paused")}</p>
          <p className="locked__hint">{t("player.paused")}</p>
        </div>
      ) : sub.kind === "sending" && picked !== null ? (
        <div className="locked locked--sending" data-choice={picked} role="status">
          <span className="locked__spinner" aria-hidden="true" />
          <p className="locked__title">{t(lost ? "player.sendingOffline" : "player.sending")}</p>
          <p className="locked__choice">{question.options[picked]}</p>
        </div>
      ) : sub.kind === "sent" && picked !== null ? (
        <div className="locked" data-choice={picked} role="status">
          <span className="locked__shape" aria-hidden="true">
            <ChoiceShape index={picked} />
          </span>
          <p className="locked__title">{t("player.answerLocked")}</p>
          <p className="locked__choice">{question.options[picked]}</p>
          <p className="locked__hint">{t("player.waitReveal")}</p>
        </div>
      ) : (
        (timeUp || sub.kind === "rejected") && (
          <div className="locked locked--timeup" role="status">
            <svg className="locked__clock" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2.5 2.5M10 2h4" />
            </svg>
            <p className="locked__title">{t(sub.kind === "rejected" ? "player.answerRejected" : "player.timeUp")}</p>
          </div>
        )
      )}
      {lost && !leadIn && !timeUp && (sub.kind === "idle" || sub.kind === "failed") && (
        <p className="offline-hint" role="status">
          {t("player.offlineAnswerHint")}
        </p>
      )}
      {sub.kind === "failed" && !timeUp && !lost && (
        <p className="field__error" role="alert">
          {t("player.sendFailed")}
        </p>
      )}
      {/* options appear only once answering opens (not during the "get ready" lead-in) */}
      {!leadIn && (
        <div className="choice-grid choice-grid--in" data-count={question.optionCount} data-locked={locked || undefined}>
          {Array.from({ length: question.optionCount }, (_, i) => question.options[i] ?? "").map((opt, i) => (
            <ChoiceButton
              key={`${attempt}-${i}`}
              index={i}
              text={opt}
              onSelect={choose}
              disabled={locked}
              selected={picked === i}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The question's image on the phone, so players can answer without the big screen.
 * Big during the "get ready" lead-in (no options yet), small while answering so the options fit.
 * A tap opens it full screen (the countdown keeps running); a broken link hides it.
 */
function QuestionImage({ url, big }: { url: string; big: boolean }) {
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  // zoomed during "get ready": close when answering opens, or the overlay hides the options and timer
  useEffect(() => {
    if (!big) setOpen(false);
  }, [big]);
  if (failed) return null;
  return (
    <>
      <button
        type="button"
        className="player-question__img"
        data-big={big || undefined}
        aria-label={t("player.imageZoom")}
        onClick={() => setOpen(true)}
      >
        <img src={url} alt="" onError={() => setFailed(true)} />
        <svg className="player-question__zoom" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" />
        </svg>
      </button>
      {open && <ImageZoom url={url} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Full-screen image: one big button, so a tap anywhere (or Escape) closes it. */
function ImageZoom({ url, onClose }: { url: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <div
      className="img-zoom"
      role="dialog"
      aria-modal="true"
      aria-label={t("player.imageZoomed")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <button ref={closeRef} type="button" className="img-zoom__btn" aria-label={t("player.imageClose")} onClick={onClose}>
        <img src={url} alt="" />
        <svg className="img-zoom__x" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}

/** Phones: a short double buzz when correct, one longer buzz when wrong (once per question). */
function useVerdictBuzz(verdict: "correct" | "wrong" | "noAnswer", qIndex: number | undefined) {
  const done = useRef<number | null>(null);
  useEffect(() => {
    if (qIndex === undefined || verdict === "noAnswer" || done.current === qIndex) return;
    done.current = qIndex;
    navigator.vibrate?.(verdict === "correct" ? [35, 60, 35] : 160);
  }, [verdict, qIndex]);
}

/**
 * Correct answer: a full-screen colour flash plus shape confetti. Rendered beside (not inside)
 * .verdict, whose entry transform would otherwise confine these fixed layers to its box.
 */
function VerdictCelebration({ score }: { score: PlayerScore | null | undefined }) {
  if (!score?.lastAnswered || !score.lastCorrect) return null;
  return (
    <>
      <span className="verdict-flash" aria-hidden="true" />
      <Confetti count={18} startMs={250} loops={1} className="confetti--phone" />
    </>
  );
}

function RevealView({
  score,
  reveal,
  question,
}: {
  score: PlayerScore | null | undefined;
  reveal: RevealData | null | undefined;
  question: ShownQuestion | null | undefined;
}) {
  useVerdictBuzz(!score?.lastAnswered ? "noAnswer" : score.lastCorrect ? "correct" : "wrong", reveal?.qIndex);
  if (!score) return <Loading variant="text" />;
  const verdict = !score.lastAnswered ? "noAnswer" : score.lastCorrect ? "correct" : "wrong";
  const correctText =
    reveal && question && question.index === reveal.qIndex ? question.options[reveal.correct] : undefined;
  const pointsText = t("player.points", { points: score.lastDelta });
  // split "+{points} puan" around the number so the number can count up in CSS
  const [before = "", after = ""] = t("player.points", { points: "\u0000" }).split("\u0000");
  const hot = score.lastCorrect && isHotStreak(score.streak);
  return (
    <div className={`verdict verdict--${verdict} center`} role="status" data-hot={hot || undefined}>
      <span className="verdict__icon" aria-hidden="true">
        {verdict === "correct" && (
          <span className="verdict__burst">
            {Array.from({ length: 10 }, (_, i) => (
              <span
                key={i}
                className="verdict__spark"
                data-choice={i % club.choices.length}
                style={{ "--i": i } as CSSProperties}
              >
                <ChoiceShape index={i % club.choices.length} />
              </span>
            ))}
          </span>
        )}
        <svg viewBox="0 0 24 24" focusable="false">
          {verdict === "correct" ? (
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          ) : verdict === "wrong" ? (
            <path d="M7 7l10 10M17 7L7 17" />
          ) : (
            <>
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2.5 2.5M10 2h4" />
            </>
          )}
        </svg>
      </span>
      <h1 className="headline">
        {t(verdict === "correct" ? "player.correct" : verdict === "wrong" ? "player.wrong" : "player.noAnswer")}
      </h1>
      <p className="verdict__points">
        <span className="sr-only">{pointsText}</span>
        <span className="countup" aria-hidden="true" style={{ "--to": score.lastDelta } as CSSProperties}>
          {before}
          <span className="countup__n" />
          <span className="countup__unit">{after}</span>
        </span>
      </p>
      {score.lastCorrect && score.streak >= 2 && <StreakBadge streak={score.streak} hot={hot} />}
      {!score.lastCorrect && correctText !== undefined && reveal && (
        <p className="verdict__answer" data-choice={reveal.correct}>
          <ChoiceShape index={reveal.correct} />
          <span>{t("player.correctWas", { answer: correctText })}</span>
        </p>
      )}
      <div className="verdict__stats">
        <p>{t("player.rank", { rank: score.rank })}</p>
        <p>{t("player.score", { score: score.score })}</p>
      </div>
      <MoveLine score={score} />
      <GapLine score={score} />
    </div>
  );
}

function RankView({
  score,
  leaderboard,
}: {
  score: PlayerScore | null | undefined;
  leaderboard: Leaderboard | null | undefined;
}) {
  if (!score) return <Loading variant="text" />;
  return (
    <div className="rank center stack">
      <span className="rank__medal" aria-hidden="true" data-top={score.rank <= 3 || undefined}>
        {score.rank}
      </span>
      <h1 className="headline">{t("player.rank", { rank: score.rank })}</h1>
      {leaderboard && <p className="muted">{t("player.ofPlayers", { count: leaderboard.playerCount })}</p>}
      <p className="rank__score">{t("player.score", { score: score.score })}</p>
      <MoveLine score={score} />
      <GapLine score={score} />
      {score.streak >= 2 && <StreakBadge streak={score.streak} hot={isHotStreak(score.streak)} />}
    </div>
  );
}

function EndedView({
  score,
  leaderboard,
  onLeave,
}: {
  score: PlayerScore | null | undefined;
  leaderboard: Leaderboard | null | undefined;
  onLeave: () => void;
}) {
  const final = club.finalScreen[club.locale];
  return (
    <div className="ended center stack">
      {score && (
        <div className="ended__result">
          <p className="ended__rank">{t("player.finalRank", { rank: score.rank })}</p>
          <p className="ended__score">{t("player.score", { score: score.score })}</p>
        </div>
      )}
      <h1 className="headline">{final.title}</h1>
      <p className="lead muted">{final.message}</p>
      {leaderboard && leaderboard.top.length > 0 && (
        <section className="ended__top">
          <h2 className="ended__top-title">{t("ended.topTitle", { count: club.game.leaderboardSize })}</h2>
          <LeaderboardList
            entries={leaderboard.top}
            limit={club.game.leaderboardSize}
            detailed
            label={t("ended.topTitle", { count: club.game.leaderboardSize })}
          />
        </section>
      )}
      <ul className="social">
        {club.social.map((s) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.label}
            </a>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn--ghost" onClick={onLeave}>
        {t("player.backToJoin")}
      </button>
    </div>
  );
}
