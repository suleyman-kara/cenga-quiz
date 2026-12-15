import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Quiz } from "../../shared/types";
import { THEME_IDS, type ThemeId } from "../../shared/themes";
import { DEMO_GLOBAL } from "../demo/active";
import { DEMO_PIN, MAX_BOTS, createDemoGame, type DemoGame } from "../demo/demoGame";
import { clearSession } from "../game/session";
import { createStageAudio, type StageAudio } from "../host/audioEngine";
import { SOUNDS, type MusicState, type SoundName } from "../host/sound";
import { DEFAULT_LEVELS } from "../host/useStageSounds";
import { joinUrl } from "../components/JoinQr";
import { Layout } from "../components/Layout";
import { themedClub } from "../theme/themes";
import { club } from "../club.config";
import { t, type MessageKey } from "../i18n";
import { en } from "../i18n/en";
import sample from "../../quizzes/ornek.json";

/** Demo-only image for the planets question, so the phone's question image can be tried too. */
export const DEMO_IMAGE_URL = "/demo-gorsel.svg";
const DEMO_IMAGE_QUESTION = 2;

/** The sample quiz plus one picture question (sample files only take https:// images). */
export const DEMO_QUIZ: Quiz = {
  ...(sample as unknown as Quiz),
  questions: (sample as unknown as Quiz).questions.map((q, i) =>
    i === DEMO_IMAGE_QUESTION ? { ...q, imageUrl: DEMO_IMAGE_URL } : q,
  ),
};

const STAGE = { w: 1280, h: 720 };
const PHONE = { w: 390, h: 780 };

const MUSIC: { key: MessageKey; state: MusicState | null }[] = [
  { key: "demo.musicLobby", state: { track: "lobby", double: false, urgent: false } },
  { key: "demo.musicQuestion", state: { track: "question", double: false, urgent: false } },
  { key: "demo.musicDouble", state: { track: "question", double: true, urgent: false } },
  { key: "demo.musicUrgent", state: { track: "question", double: false, urgent: true } },
  { key: "demo.musicStop", state: null },
];

type DemoWindow = Window & { [DEMO_GLOBAL]?: DemoGame };

/**
 * Test page (/demo): the REAL stage (/host/game/:pin) and phone (/?pin=) pages in frames, driven
 * by an in-memory demo game that runs the real server logic with simulated players. Nothing here
 * re-implements a screen, so new screens, animations and sounds show up without touching this
 * page. Plus a board with every sound effect and music loop.
 */
export function DemoPage() {
  const [theme, setTheme] = useState<ThemeId>("newyear");
  // settings apply on "Start over": changing them must not swap the game under running frames
  const [bots, setBots] = useState("11");
  const [short, setShort] = useState(true);
  const [run, setRun] = useState(0);
  const [game, setGame] = useState<DemoGame | null>(null);
  const settings = useRef({ theme, bots, short });
  settings.current = { theme, bots, short };

  // a fresh game per run; frames are mounted (keyed by run) only after it is on window
  useLayoutEffect(() => {
    const s = settings.current;
    const count = Math.max(0, Math.min(MAX_BOTS, Math.floor(Number(s.bots)) || 0));
    const g = createDemoGame({ quiz: DEMO_QUIZ, theme: s.theme, bots: count, seconds: s.short ? 8 : undefined });
    (window as DemoWindow)[DEMO_GLOBAL] = g;
    clearSession(DEMO_PIN); // the phone starts on the join page every run
    setGame(g);
    return () => {
      clearSession(DEMO_PIN); // demo keys, while demo mode is still on
      g.dispose();
      delete (window as DemoWindow)[DEMO_GLOBAL];
    };
  }, [run]);

  useEffect(() => game?.setTheme(theme), [game, theme]);

  return (
    <Layout>
      <section className="demo stack">
        <h1 className="headline">{t("demo.title")}</h1>
        <p className="muted">{t("demo.intro")}</p>
        <p>{t("demo.howto")}</p>

        <div className="demo__controls card">
          <div className="demo__control">
            <span className="field__label" id="demo-theme">
              {t("editor.theme")}
            </span>
            <div className="demo__themes" role="radiogroup" aria-labelledby="demo-theme">
              {THEME_IDS.map((id) => (
                <label key={id} className="demo__theme">
                  <input type="radio" name="demo-theme" value={id} checked={theme === id} onChange={() => setTheme(id)} />
                  <span
                    className="demo__swatch"
                    style={{ background: themedClub(club, id).colors.stage }}
                    aria-hidden="true"
                  />
                  {t(`theme.${id}`)}
                </label>
              ))}
            </div>
          </div>
          <label className="demo__control">
            <span className="field__label">{t("demo.bots")}</span>
            <input
              className="text-input demo__number"
              type="number"
              min={0}
              max={MAX_BOTS}
              value={bots}
              onChange={(e) => setBots(e.target.value)}
            />
          </label>
          <label className="demo__control demo__check">
            <input type="checkbox" checked={short} onChange={(e) => setShort(e.target.checked)} />
            {t("demo.short")}
          </label>
          <button type="button" className="btn" onClick={() => setRun((n) => n + 1)}>
            {t("demo.restart")}
          </button>
        </div>

        <p className="muted">{t("demo.restartHint")}</p>

        {game && (
          <div className="demo__frames" key={run}>
            <Frame title={t("demo.stage")} src={`/host/game/${DEMO_PIN}`} size={STAGE} className="demo__frame--stage" />
            <Frame title={t("demo.phone")} src={joinUrl("", DEMO_PIN)} size={PHONE} className="demo__frame--phone" />
          </div>
        )}

        <SoundBoard />
      </section>
    </Layout>
  );
}

/** A frame rendered at a real device size and scaled down to the space available. */
function Frame({ title, src, size, className }: { title: string; src: string; size: { w: number; h: number }; className: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / size.w)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [size.w]);
  return (
    <figure className={`demo__frame ${className}`}>
      <figcaption className="field__label">{title}</figcaption>
      <div ref={box} className="demo__viewport" style={{ height: size.h * scale }}>
        <iframe
          title={title}
          src={src}
          allow="autoplay; screen-wake-lock"
          style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}
        />
      </div>
    </figure>
  );
}

/** "Katılım (join)"; a sound added later without a translation still shows by its id. */
function soundLabel(name: SoundName): string {
  const key = `demo.sound.${name}`;
  return key in en ? `${t(key as MessageKey)} (${name})` : `(${name})`;
}

/** Every effect (from the app's SOUNDS registry) and every music loop, one click each. */
function SoundBoard() {
  const audio = useRef<StageAudio | null>(null);
  useEffect(() => {
    const a = createStageAudio();
    a.setLevels(DEFAULT_LEVELS.music, DEFAULT_LEVELS.sfx);
    audio.current = a;
    return () => {
      a.dispose();
      audio.current = null;
    };
  }, []);
  const withAudio = (fn: (a: StageAudio) => void) => {
    const a = audio.current;
    if (!a) return;
    a.unlock(); // the click is the user gesture browsers require
    fn(a);
  };
  return (
    <section className="demo__sounds card stack" aria-labelledby="demo-sounds">
      <h2 className="subhead" id="demo-sounds">
        {t("demo.sounds")}
      </h2>
      <div className="demo__row">
        <span className="field__label">{t("demo.effects")}</span>
        {(Object.keys(SOUNDS) as SoundName[]).map((name) => (
          <button key={name} type="button" className="btn btn--ghost btn--small" onClick={() => withAudio((a) => a.play(name))}>
            {soundLabel(name)}
          </button>
        ))}
      </div>
      <div className="demo__row">
        <span className="field__label">{t("demo.music")}</span>
        {MUSIC.map(({ key, state }) => (
          <button key={key} type="button" className="btn btn--ghost btn--small" onClick={() => withAudio((a) => a.setMusic(state))}>
            {t(key)}
          </button>
        ))}
      </div>
    </section>
  );
}

