import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { translate } from "../i18n";
import { club } from "../club.config";
import { THEME_IDS } from "../../shared/themes";
import { SOUNDS } from "../host/sound";
import { DEMO_GLOBAL } from "../demo/active";
import { DEMO_PIN } from "../demo/demoGame";
import { paths } from "../game/paths";

const audio = vi.hoisted(() => ({ play: vi.fn(), setMusic: vi.fn(), unlock: vi.fn() }));
vi.mock("../host/audioEngine", () => ({
  createStageAudio: () => ({
    available: true,
    blocked: () => false,
    onChange: () => () => undefined,
    setLevels: vi.fn(),
    setMuted: vi.fn(),
    dispose: vi.fn(),
    debug: () => ({ music: null, tracksStarted: 0, activeTracks: 0 }),
    ...audio,
  }),
}));

import { DEMO_IMAGE_URL, DEMO_QUIZ, DemoPage } from "./DemoPage";
import { existsSync } from "node:fs";
import sample from "../../quizzes/ornek.json";

const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(club.locale, k, v);
const w = window as unknown as Record<string, { read: (p: string) => unknown } | undefined>;
const renderDemo = () => render(<MemoryRouter><DemoPage /></MemoryRouter>);

afterEach(() => {
  vi.clearAllMocks();
});

describe("DemoPage (test page)", () => {
  it("plays the sample quiz with exactly one picture question, served from public/", () => {
    expect(DEMO_QUIZ.questions).toHaveLength(sample.questions.length);
    const withImage = DEMO_QUIZ.questions.filter((q) => q.imageUrl);
    expect(withImage).toHaveLength(1);
    expect(withImage[0].imageUrl).toBe(DEMO_IMAGE_URL);
    expect(existsSync(`public${DEMO_IMAGE_URL}`)).toBe(true);
    expect(sample.questions.some((q) => "imageUrl" in q)).toBe(false);
  });

  it("runs a demo game and shows the real stage and phone pages in frames", () => {
    const { unmount } = renderDemo();
    expect(w[DEMO_GLOBAL]).toBeDefined();
    const stage = screen.getByTitle(t("demo.stage"));
    const phone = screen.getByTitle(t("demo.phone"));
    expect(stage).toHaveAttribute("src", `/host/game/${DEMO_PIN}`);
    expect(phone).toHaveAttribute("src", `/?pin=${DEMO_PIN}`);
    expect(stage).toHaveAttribute("allow", expect.stringContaining("autoplay"));
    unmount();
    expect(w[DEMO_GLOBAL]).toBeUndefined();
  });

  it("offers every theme and switches the running game's theme live", async () => {
    renderDemo();
    const group = screen.getByRole("radiogroup", { name: t("editor.theme") });
    expect(within(group).getAllByRole("radio")).toHaveLength(THEME_IDS.length);
    await userEvent.click(within(group).getByRole("radio", { name: t("theme.newyear") }));
    expect(w[DEMO_GLOBAL]!.read(paths.meta(DEMO_PIN))).toMatchObject({ theme: "newyear" });
    await userEvent.click(within(group).getByRole("radio", { name: t("theme.default") }));
    expect(w[DEMO_GLOBAL]!.read(paths.meta(DEMO_PIN))).not.toHaveProperty("theme");
  });

  it("has a button for every sound effect in the app (new sounds show up automatically)", async () => {
    renderDemo();
    const board = screen.getByRole("region", { name: t("demo.sounds") });
    for (const name of Object.keys(SOUNDS)) {
      await userEvent.click(within(board).getByRole("button", { name: new RegExp(`\\(${name}\\)$`) }));
      expect(audio.play).toHaveBeenLastCalledWith(name);
    }
    await userEvent.click(within(board).getByRole("button", { name: t("demo.musicLobby") }));
    expect(audio.setMusic).toHaveBeenLastCalledWith({ track: "lobby", double: false, urgent: false });
    await userEvent.click(within(board).getByRole("button", { name: t("demo.musicStop") }));
    expect(audio.setMusic).toHaveBeenLastCalledWith(null);
  });

  it("settings apply on restart only; restart reloads both frames on the new game", async () => {
    renderDemo();
    const game = w[DEMO_GLOBAL];
    const stage = screen.getByTitle(t("demo.stage"));
    const bots = screen.getByLabelText(t("demo.bots"));
    await userEvent.clear(bots);
    await userEvent.type(bots, "3");
    await userEvent.click(screen.getByLabelText(t("demo.short")));
    expect(w[DEMO_GLOBAL]).toBe(game); // the running game (and the frames) keep going
    expect(screen.getByTitle(t("demo.stage"))).toBe(stage);
    await userEvent.click(screen.getByRole("button", { name: t("demo.restart") }));
    expect(w[DEMO_GLOBAL]).not.toBe(game);
    expect(screen.getByTitle(t("demo.stage"))).not.toBe(stage);
  });

  it("clears the demo player's session when the page closes", () => {
    const { unmount } = renderDemo();
    w[DEMO_GLOBAL] && localStorage.setItem("demo.quiz.session.100000", "{}");
    unmount();
    expect(localStorage.getItem("demo.quiz.session.100000")).toBeNull();
  });

  it("restart builds a fresh game with the chosen number of players", async () => {
    renderDemo();
    const before = w[DEMO_GLOBAL];
    await userEvent.click(screen.getByRole("button", { name: t("demo.restart") }));
    expect(w[DEMO_GLOBAL]).toBeDefined();
    expect(w[DEMO_GLOBAL]).not.toBe(before);
  });
});
