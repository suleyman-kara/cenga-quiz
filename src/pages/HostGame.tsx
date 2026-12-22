import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import type { GameMeta, GameState, HostActionMap, RevealData, ShownQuestion } from "../../shared/types";
import {
  useAnswerUids,
  useGameState,
  useLeaderboard,
  useMeta,
  usePlayers,
  useQuestion,
  useQuestionOptions,
  useReveal,
  useServerNow,
} from "../game/hooks";
import { useConnectionLost } from "../game/connection";
import { HostGate } from "../host/HostGate";
import { displayPlayers, type DisplayPlayer } from "../host/displayNames";
import { allPlayersAnswered, answeredCount, revealDue, useAutoReveal } from "../host/useAutoReveal";
import { useWakeLock } from "../host/useWakeLock";
import { useStageShortcuts } from "../host/shortcuts";
import { useHostPresence } from "../game/presence";
import { shownQuestion } from "../game/question";
import { useStageSounds } from "../host/useStageSounds";
import { SoundLevelsControl, SoundOffBanner } from "../host/StageSoundControls";
import { withRetry } from "../host/retry";
import { friendlyError } from "../errors";
import { Layout } from "../components/Layout";
import { Logo } from "../components/Logo";
import { ChoiceShape } from "../components/ChoiceShape";
import { Countdown, remainingSeconds } from "../components/Countdown";
import { Loading } from "../components/Loading";
import { Leaderboard } from "../components/Leaderboard";
import { DoubleBadge } from "../components/DoubleBadge";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Podium } from "../components/Podium";
import { Confetti } from "../components/Confetti";
import { StageBackdrop } from "../components/StageBackdrop";
import { Snowfall } from "../components/Snowfall";
import { Garland } from "../components/Garland";
import { useGameTheme } from "../theme/useGameTheme";
import { choiceForId, someoneCorrect, tiltForId } from "../host/stageMoments";
import { JoinQr, joinUrl } from "../components/JoinQr";
import { club } from "../club.config";
import { hostCall } from "../firebase";
import { t } from "../i18n";
// only this lazily loaded page needs it; it must come after base.css + player.css (main.tsx)
import "../styles/stage.css";

export function HostGame() {
  const { pin = "" } = useParams();
  return <HostGate>{() => <BigScreen pin={pin} />}</HostGate>;
}

type PinAction = Exclude<keyof HostActionMap, "createGame">;

/** A transition lock older than this is stale (crashed call) and ignored, as in the rules. */
const LOCK_STALE_MS = 30_000;

/** "+N sn" button on the stage (the server accepts 5-120). */
const EXTEND_STEP_SECONDS = 15;

function BigScreen({ pin }: { pin: string }) {
  const meta = useMeta(pin);
  const state = useGameState(pin);
  const look = useGameTheme(meta?.theme);
  const questionNode = useQuestion(pin);
  // the host may read the options at once; the stage still shows them only when answering opens
  const question = shownQuestion(questionNode, useQuestionOptions(pin, questionNode?.index ?? -1, null));
  const reveal = useReveal(pin);
  const leaderboard = useLeaderboard(pin);
  const players = usePlayers(pin);
  // display-only (masked / duplicate-marked) labels; actions always use the uid
  const shown = displayPlayers(players);
  const qIndex = state?.qIndex ?? -1;
  const answerUids = useAnswerUids(pin, qIndex);
  const now = useServerNow();
  const lost = useConnectionLost();
  const awake = useWakeLock(state?.phase !== "ended");
  // phones show "the host lost connection" when this flag disappears mid-game
  useHostPresence(pin, !!state && state.phase !== "ended");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showError = useCallback((err: unknown) => setError(friendlyError(err)), []);

  /** Host actions are idempotent (qIndex-guarded): one retry covers lock contention. */
  const run = useCallback(
    async <A extends PinAction>(action: A, args: HostActionMap[A]["req"]) => {
      setBusy(true);
      setError(null);
      try {
        await withRetry(() => hostCall(action, args), { retries: 1, delayMs: 500 });
      } catch (err) {
        showError(err);
      } finally {
        setBusy(false);
      }
    },
    [showError],
  );

  // In-app confirmation: window.confirm would freeze timers and listeners while open, then let
  // the kick and a pending auto-reveal fire in the same tick.
  const [kickTarget, setKickTarget] = useState<{ one: DisplayPlayer } | { many: string[] } | null>(null);
  const kick = useCallback((p: DisplayPlayer) => setKickTarget({ one: p }), []);
  const kickMany = useCallback((uids: string[]) => uids.length > 0 && setKickTarget({ many: uids }), []);
  const confirmKick = () => {
    const target = kickTarget;
    setKickTarget(null);
    if (!target) return;
    if ("one" in target) void run("kickPlayer", { pin, uid: target.one.uid });
    else void run("kickPlayers", { pin, uids: target.many });
  };

  const inQuestion = state?.phase === "question";
  // paused by the host: every clock on this screen stands at pausedAt
  const paused = inQuestion && !!state?.pausedAt;
  const clockNow = paused ? state!.pausedAt! : now;
  const started = !!state && clockNow >= state.startedAt;
  const playerUids = players.map((p) => p.uid);
  const answered = answeredCount(playerUids, answerUids);
  const allAnswered = allPlayersAnswered(playerUids, answerUids);
  const doReveal = useCallback(() => hostCall("reveal", { pin, qIndex }), [pin, qIndex]);
  const auto = useAutoReveal({
    qIndex,
    active: inQuestion,
    due: inQuestion && !paused && started && !!state && revealDue({ endsAt: state.endsAt, now: clockNow, allAnswered }),
    // never in the same tick as a kick/lock/etc.: wait for it to finish, then re-evaluate
    paused: busy,
    reveal: doReveal,
    onError: showError,
  });
  const computing = !!state?.lock && state.lock.at > now - LOCK_STALE_MS;
  const timerRunning = inQuestion && !paused && !!state && started && now < state.endsAt;
  // Early reveal (time left, not everyone answered) asks first. The dialog is keyed by qIndex and
  // closes by itself once the auto-reveal fires or the question/phase changes, so a late confirm
  // can never send a second reveal (auto.reveal also ignores repeats for the same qIndex).
  const [revealAskFor, setRevealAskFor] = useState<number | null>(null);
  const [skipAskFor, setSkipAskFor] = useState<number | null>(null);
  const askingSkip = inQuestion && skipAskFor === qIndex;
  const togglePause = () => void run(paused ? "resumeQuestion" : "pauseQuestion", { pin, qIndex });
  const confirmSkip = () => {
    setSkipAskFor(null);
    if (askingSkip) void run("skipQuestion", { pin, qIndex });
  };
  const askingReveal = revealAskFor === qIndex && timerRunning && !allAnswered && !auto.sent;
  // once the dialog closed by itself, forget the request (it must never pop up again later)
  useEffect(() => {
    if (revealAskFor !== null && !askingReveal) setRevealAskFor(null);
  }, [revealAskFor, askingReveal]);
  const pressReveal = () => {
    if (timerRunning && !allAnswered) setRevealAskFor(qIndex);
    else auto.reveal();
  };
  const confirmReveal = () => {
    const ask = askingReveal;
    setRevealAskFor(null);
    if (ask) auto.reveal();
  };
  const sound = useStageSounds(
    state
      ? {
          phase: state.phase,
          qIndex: state.qIndex,
          players: players.length,
          secondsLeft: timerRunning ? remainingSeconds(state.endsAt, clockNow) : null,
          double: inQuestion && question?.index === state.qIndex && !!question.double,
        }
      : null,
  );

  let body: ReactNode;
  let controls: ReactNode = null;
  // keyboard / presentation remote: the step the main button would take (never "end game")
  let next: (() => void) | null = null;

  if (state === undefined) body = <Loading variant="text" />;
  else if (state === null)
    body = (
      <div className="center stack stage-missing">
        <p className="lead">{t("hostGame.notFound")}</p>
        <Link className="btn btn--primary" to="/host">
          {t("hostGame.backToPanel")}
        </Link>
      </div>
    );
  else
    switch (state.phase) {
      case "lobby":
        body = <LobbyStage pin={pin} meta={meta} players={shown} onKick={kick} busy={busy} />;
        if (!busy && players.length > 0) next = () => void run("startGame", { pin });
        controls = (
          <>
            <button
              type="button"
              className="btn btn--ghost btn--stage"
              aria-pressed={!!meta?.locked}
              disabled={busy || !meta}
              onClick={() => void run("setLobbyLocked", { pin, locked: !meta?.locked })}
            >
              {meta?.locked ? t("hostGame.unlockLobby") : t("hostGame.lockLobby")}
            </button>
            <button
              type="button"
              className="btn btn--primary btn--stage"
              disabled={busy || players.length === 0}
              onClick={() => void run("startGame", { pin })}
            >
              {t("hostGame.start")}
            </button>
          </>
        );
        break;
      case "question":
        body = (
          <QuestionStage
            state={state}
            meta={meta}
            question={question?.index === state.qIndex ? question : null}
            now={clockNow}
            answered={answered}
            total={players.length}
            paused={paused}
          />
        );
        if (!auto.sent && started && !paused) next = pressReveal;
        {
          const isLast = !!meta && state.qIndex >= meta.questionCount - 1;
          const ended = clockNow >= state.endsAt;
          controls = (
            <>
              <button
                type="button"
                className="btn btn--ghost btn--stage"
                aria-pressed={paused}
                disabled={busy || auto.sent || (!paused && ended)}
                onClick={togglePause}
              >
                {paused ? t("hostGame.resume") : t("hostGame.pause")}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--stage"
                disabled={busy || auto.sent || ended}
                onClick={() => void run("extendTime", { pin, qIndex: state.qIndex, seconds: EXTEND_STEP_SECONDS })}
              >
                {t("hostGame.extend", { seconds: EXTEND_STEP_SECONDS })}
              </button>
              {!isLast && (
                <button
                  type="button"
                  className="btn btn--ghost btn--stage"
                  disabled={busy || auto.sent}
                  onClick={() => setSkipAskFor(state.qIndex)}
                >
                  {t("hostGame.skip")}
                </button>
              )}
              <button
                type="button"
                className="btn btn--primary btn--stage"
                disabled={auto.sent || !started || paused}
                onClick={pressReveal}
              >
                {t("hostGame.reveal")}
              </button>
            </>
          );
        }
        break;
      case "reveal":
        if (!busy) next = () => void run("showLeaderboard", { pin, qIndex: state.qIndex });
        body = (
          <RevealStage
            state={state}
            meta={meta}
            question={question?.index === state.qIndex ? question : null}
            reveal={reveal?.qIndex === state.qIndex ? reveal : null}
          />
        );
        controls = (
          <button
            type="button"
            className="btn btn--primary btn--stage"
            disabled={busy}
            onClick={() => void run("showLeaderboard", { pin, qIndex: state.qIndex })}
          >
            {t("hostGame.showLeaderboard")}
          </button>
        );
        break;
      case "leaderboard": {
        const isLast = !!meta && state.qIndex >= meta.questionCount - 1;
        if (!busy && !isLast && meta) next = () => void run("nextQuestion", { pin, qIndex: state.qIndex });
        body = (
          <div className="stage-board stack">
            <QuestionHeader state={state} meta={meta} />
            <h1 className="stage-title">{t("leaderboard.title")}</h1>
            <Leaderboard entries={leaderboard?.top ?? []} limit={club.game.leaderboardSize} movement />
          </div>
        );
        controls = (
          <>
            {!isLast && (
              <button
                type="button"
                className="btn btn--primary btn--stage"
                disabled={busy}
                onClick={() => void run("nextQuestion", { pin, qIndex: state.qIndex })}
              >
                {t("hostGame.next")}
              </button>
            )}
            <button
              type="button"
              className={`btn btn--stage ${isLast ? "btn--primary" : "btn--ghost"}`}
              disabled={busy}
              onClick={() => void run("endGame", { pin })}
            >
              {t("hostGame.end")}
            </button>
          </>
        );
        break;
      }
      case "ended": {
        const final = club.finalScreen[club.locale];
        body = (
          <div className="stage-ended stack center">
            <Logo className="stage-ended__logo" />
            <div className="stage-ended__results">
              <Podium entries={leaderboard?.top ?? []} />
              <Leaderboard
                entries={leaderboard?.top ?? []}
                limit={club.game.leaderboardSize}
                detailed
                label={t("ended.topTitle", { count: club.game.leaderboardSize })}
                className="stage-ended__top"
              />
            </div>
            <div className="stage-ended__text">
              <h1 className="stage-title">{final.title}</h1>
              <p className="stage-lead">{final.message}</p>
            </div>
          </div>
        );
        controls = (
          <Link className="btn btn--ghost btn--stage" to="/host">
            {t("hostGame.backToPanel")}
          </Link>
        );
        break;
      }
    }

  const dialogOpen = kickTarget !== null || askingReveal || askingSkip;
  useStageShortcuts((s) => {
    if (dialogOpen) return;
    if (s === "pause") {
      if (inQuestion && !busy && !auto.sent) togglePause();
      return;
    }
    if (!next) return;
    if (s === "reveal" && state?.phase !== "question") return;
    next();
  });

  const ended = state?.phase === "ended";
  const moderating = !!state && state.phase !== "ended";
  return (
    <Layout
      variant="stage"
      showLogo={!ended}
      badge={look.badge && t(look.badge)}
      offline={lost}
      aside={
        !ended && state ? (
          <>
            {awake && (
              <span className="chip chip--stage chip--awake" title={t("hostGame.wakeLock")}>
                <span className="sr-only">{t("hostGame.wakeLock")}</span>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              </span>
            )}
            <button
              type="button"
              className="chip chip--stage chip--sound"
              aria-pressed={!sound.muted}
              aria-label={t("hostGame.sound")}
              title={t("hostGame.sound")}
              onClick={sound.toggle}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M4 9h4l5-4v14l-5-4H4z" />
                {sound.muted ? (
                  <path d="M16.5 9.5l5 5M21.5 9.5l-5 5" />
                ) : (
                  <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
                )}
              </svg>
            </button>
            <SoundLevelsControl sound={sound} />
          </>
        ) : undefined
      }
    >
      <StageBackdrop phase={state?.phase} />
      {look.decor === "snow" && (
        <>
          <Snowfall variant="stage" />
          <Garland variant="stage" />
        </>
      )}
      <div className="stage">
        {computing && (
          <p className="stage__computing" role="status">
            {t("common.computing")}
          </p>
        )}
        {state?.phase === "lobby" && sound.off && <SoundOffBanner onEnable={sound.enable} />}
        <div className="stage__body">{body}</div>
        {error && (
          <p className="stage__error" role="alert">
            {error}
          </p>
        )}
        {(controls || moderating) && (
          <div className="stage__controls">
            {moderating && <PlayersPanel players={shown} onKick={kick} onKickMany={kickMany} busy={busy} />}
            {controls}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={!!kickTarget}
        message={
          !kickTarget
            ? ""
            : ("one" in kickTarget
                ? t("hostGame.kickConfirm", { name: kickTarget.one.label })
                : t("hostGame.kickManyConfirm", { count: kickTarget.many.length })) +
              // the server locks the lobby with a kick (a new anonymous account could rejoin)
              (state?.phase === "lobby" ? ` ${t("hostGame.kickLocksLobby")}` : "")
        }
        confirmLabel={t("hostGame.kickConfirmOk")}
        cancelLabel={t("common.cancel")}
        onConfirm={confirmKick}
        onCancel={() => setKickTarget(null)}
      />
      <ConfirmDialog
        open={askingSkip}
        message={t("hostGame.skipConfirm")}
        confirmLabel={t("hostGame.skipOk")}
        cancelLabel={t("common.cancel")}
        onConfirm={confirmSkip}
        onCancel={() => setSkipAskFor(null)}
      />
      <ConfirmDialog
        open={askingReveal}
        message={t("hostGame.revealEarlyConfirm")}
        confirmLabel={t("hostGame.revealEarlyConfirmOk")}
        cancelLabel={t("common.cancel")}
        danger={false}
        onConfirm={confirmReveal}
        onCancel={() => setRevealAskFor(null)}
      />
    </Layout>
  );
}

function LobbyStage({
  pin,
  meta,
  players,
  onKick,
  busy,
}: {
  pin: string;
  meta: GameMeta | null | undefined;
  players: DisplayPlayer[];
  onKick: (p: DisplayPlayer) => void;
  busy: boolean;
}) {
  const full = meta?.full === true;
  return (
    <div className="stage-lobby">
      <div className="stage-lobby__join">
        {meta && <p className="stage-lobby__title">{meta.title}</p>}
        {/* The QR is the main way in; URL + PIN are the fallback for phones without a camera app. */}
        {!meta?.locked && (
          <figure className="stage-lobby__qr">
            <JoinQr url={joinUrl(window.location.origin, pin)} />
            <figcaption>{t("hostGame.qrHint")}</figcaption>
          </figure>
        )}
        <div className="stage-lobby__manual">
          <p className="stage-lobby__url">{t("hostGame.joinAt", { url: window.location.host })}</p>
          <div className="stage-lobby__ticket" data-locked={meta?.locked || undefined}>
            <p className="stage-lobby__pin-label">{t("hostGame.pin")}</p>
            <p className="stage-lobby__pin">{pin}</p>
          </div>
        </div>
        {meta?.locked && (
          <p className="stage-lobby__locked" role="status">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            {t("hostGame.lobbyLocked")}
          </p>
        )}
      </div>
      <div className="stage-lobby__players">
        <p className="stage-lobby__count" aria-live="polite">
          {t("hostGame.playersOfMax", { count: players.length, max: club.game.maxPlayers })}
          {full && <span className="stage-lobby__full">{t("hostGame.lobbyFull")}</span>}
        </p>
        {players.length === 0 ? (
          <div className="stage-lobby__empty">
            <span className="shape-row" aria-hidden="true">
              {club.choices.map((c, i) => (
                <span
                  key={c.id}
                  className="shape-row__item stage-wait"
                  data-choice={i}
                  style={{ "--i": i } as CSSProperties}
                >
                  <ChoiceShape index={i} />
                </span>
              ))}
            </span>
            <p className="muted">{t("hostGame.waitingPlayers")}</p>
          </div>
        ) : (
          <ul className="name-grid">
            {players.map((p) => (
              <li
                key={p.uid}
                data-choice={choiceForId(p.uid)}
                data-masked={p.masked || undefined}
                data-duplicate={p.duplicate || undefined}
                style={{ "--tilt": `${tiltForId(p.uid)}deg` } as CSSProperties}
              >
                <ChoiceShape index={choiceForId(p.uid)} />
                <PlayerLabel player={p} />
                <KickButton player={p} onKick={onKick} disabled={busy} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Masked/duplicate-aware name; never renders the raw name of a masked player. */
function PlayerLabel({ player }: { player: DisplayPlayer }) {
  return (
    <span className="player-label">
      <span>{player.label}</span>
      {player.duplicate && (
        <span className="dup-badge" title={t("hostGame.duplicateName")}>
          {t("hostGame.duplicateName")}
        </span>
      )}
    </span>
  );
}

function KickButton({
  player,
  onKick,
  disabled,
}: {
  player: DisplayPlayer;
  onKick: (p: DisplayPlayer) => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      className="kick-btn"
      aria-label={t("hostGame.kick", { name: player.label })}
      title={t("hostGame.kick", { name: player.label })}
      disabled={disabled}
      onClick={() => onKick(player)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M7 7l10 10M17 7L7 17" />
      </svg>
    </button>
  );
}

/**
 * Host moderation panel (lobby and mid-game): kick one player, or select several and remove them
 * in one kickPlayers call. The list renders only while open (it can hold hundreds of names).
 */
function PlayersPanel({
  players,
  onKick,
  onKickMany,
  busy,
}: {
  players: DisplayPlayer[];
  onKick: (p: DisplayPlayer) => void;
  onKickMany: (uids: string[]) => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  // players who left / were kicked drop out of the selection automatically
  const selected = players.filter((p) => picked.has(p.uid)).map((p) => p.uid);
  const toggle = (uid: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  return (
    <details className="stage-panel" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t("hostGame.playersPanel", { count: players.length })}</summary>
      {open && (
        <div className="stage-panel__pop">
          <ul className="stage-panel__list">
            {players.map((p) => (
              <li key={p.uid} data-masked={p.masked || undefined} data-duplicate={p.duplicate || undefined}>
                <label className="stage-panel__pick">
                  <input
                    type="checkbox"
                    checked={picked.has(p.uid)}
                    onChange={() => toggle(p.uid)}
                    aria-label={t("hostGame.select", { name: p.label })}
                  />
                  <PlayerLabel player={p} />
                </label>
                <KickButton player={p} onKick={onKick} disabled={busy} />
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn--danger btn--small stage-panel__bulk"
            disabled={busy || selected.length === 0}
            // kicked players drop out of `selected` on their own; a cancelled dialog keeps the choice
            onClick={() => onKickMany(selected)}
          >
            {t("hostGame.kickSelected", { count: selected.length })}
          </button>
        </div>
      )}
    </details>
  );
}

function QuestionHeader({ state, meta }: { state: GameState; meta: GameMeta | null | undefined }) {
  return (
    <div className="stage-kicker">
      <p>
        {meta
          ? t("hostGame.questionOf", { n: state.qIndex + 1, total: meta.questionCount })
          : t("player.questionN", { n: state.qIndex + 1 })}
      </p>
      {meta && meta.questionCount > 1 && (
        <span className="stage-steps" aria-hidden="true">
          {Array.from({ length: meta.questionCount }, (_, i) => (
            <span key={i} data-done={i < state.qIndex || undefined} data-current={i === state.qIndex || undefined} />
          ))}
        </span>
      )}
    </div>
  );
}

function QuestionStage({
  state,
  meta,
  question,
  now,
  answered,
  total,
  paused = false,
}: {
  state: GameState;
  meta: GameMeta | null | undefined;
  question: ShownQuestion | null;
  now: number;
  answered: number;
  total: number;
  /** host paused the question (`now` is then the frozen pausedAt) */
  paused?: boolean;
}) {
  if (!question) return <Loading />;
  const share = total > 0 ? Math.min(1, answered / total) : 0;
  const leadIn = now < state.startedAt;
  return (
    <div className="stage-question" data-double={question.double || undefined}>
      <div className="stage-question__head">
        <div>
          <QuestionHeader state={state} meta={meta} />
          {question.double && <DoubleBadge className="double-badge--stage" />}
          <h1 className="stage-question__text">{question.text}</h1>
        </div>
        {leadIn ? (
          <div className="stage-getready" role="status">
            <p className="stage-getready__title">{t("hostGame.getReady")}</p>
            <p className="stage-getready__num">{remainingSeconds(state.startedAt, now)}</p>
          </div>
        ) : (
          <Countdown endsAt={state.endsAt} totalSeconds={question.seconds} serverNow={now} size="lg" />
        )}
      </div>
      {paused && (
        <p className="stage-paused" role="status">
          {t("hostGame.paused")}
        </p>
      )}
      {question.imageUrl && <img className="stage-question__img" src={question.imageUrl} alt="" />}
      {/* options are only shown once answering opens (not during the "get ready" lead-in) */}
      {!leadIn && (
        <ul className="stage-options stage-options--in" data-count={question.options.length}>
          {question.options.map((opt, i) => (
            <li key={i} className="stage-option" data-choice={i} style={{ "--i": i } as CSSProperties}>
              <ChoiceShape index={i} />
              <span>{opt}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="stage-answered">
        <span className="stage-answered__bar" aria-hidden="true">
          <span style={{ transform: `scaleX(${share})` }} />
        </span>
        <p aria-live="polite">{t("hostGame.answered", { answered, total })}</p>
      </div>
    </div>
  );
}

function RevealStage({
  state,
  meta,
  question,
  reveal,
}: {
  state: GameState;
  meta: GameMeta | null | undefined;
  question: ShownQuestion | null;
  reveal: RevealData | null;
}) {
  if (!question || !reveal) return <Loading />;
  const max = Math.max(1, ...reveal.counts);
  const celebrate = someoneCorrect(reveal);
  return (
    <div className="stage-reveal" data-celebrate={celebrate || undefined}>
      {celebrate && <Confetti count={24} startMs={900} loops={1} className="confetti--reveal" />}
      <QuestionHeader state={state} meta={meta} />
      <h1 className="stage-question__text">{question.text}</h1>
      <p className="stage-reveal__verdict" data-celebrate={celebrate || undefined}>
        {celebrate
          ? t("hostGame.correctCount", { count: reveal.counts[reveal.correct] ?? 0 })
          : t("hostGame.nobodyCorrect")}
      </p>
      <ul className="dist">
        {question.options.map((opt, i) => {
          const count = reveal.counts[i] ?? 0;
          return (
            <li
              key={i}
              className="dist__row"
              data-choice={i}
              data-correct={i === reveal.correct ? "true" : "false"}
              style={{ "--i": i } as CSSProperties}
            >
              <div className="dist__bar-wrap">
                <span className="dist__count">
                  <span className="sr-only">{count}</span>
                  {/* counts tick up in CSS (same technique as the phone's points) */}
                  <span className="countup" aria-hidden="true">
                    <span className="countup__n" style={{ "--to": count } as CSSProperties} />
                  </span>
                </span>
                <span className="dist__bar" style={{ height: `${(count / max) * 100}%` }} />
              </div>
              <div className="dist__label">
                <ChoiceShape index={i} />
                <span className="dist__text">{opt}</span>
                {i === reveal.correct && (
                  <svg className="dist__check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
