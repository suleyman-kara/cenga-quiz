/** Demo mode must stay inside the demo: host gate only on the demo stage, separate player storage. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { DEMO_GLOBAL } from "./active";
import { DEMO_PIN, createDemoGame } from "./demoGame";
import sample from "../../quizzes/ornek.json";
import type { Quiz } from "../../shared/types";
import { translate } from "../i18n";
import { club } from "../club.config";

vi.mock("../game/host", () => ({ useHostAuth: vi.fn(() => ({ status: "loading", user: null, signOut: vi.fn() })) }));

import { HostGate } from "../host/HostGate";
import { loadLastSession, loadSession, saveSession } from "../game/session";

const w = window as unknown as Record<string, unknown>;
const t = (k: Parameters<typeof translate>[1]) => translate(club.locale, k);

function withDemo(path: string) {
  w[DEMO_GLOBAL] = createDemoGame({ quiz: sample as unknown as Quiz, theme: "default", bots: 0 });
  window.history.replaceState(null, "", path);
}
afterEach(() => {
  delete w[DEMO_GLOBAL];
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

describe("demo mode boundaries", () => {
  it("HostGate lets the demo host in only on the demo game's stage", () => {
    withDemo(`/host/game/${DEMO_PIN}`);
    render(<HostGate>{() => <p>SAHNE</p>}</HostGate>);
    expect(screen.getByText("SAHNE")).toBeInTheDocument();
  });

  it("other host pages inside the demo show a notice instead of touching real data", () => {
    withDemo("/host");
    render(<HostGate>{() => <p>PANEL</p>}</HostGate>);
    expect(screen.queryByText("PANEL")).toBeNull();
    expect(screen.getByText(t("demo.hostOnly"))).toBeInTheDocument();
  });

  it("player sessions saved in the demo never show up in the real app", () => {
    withDemo("/");
    saveSession({ pin: DEMO_PIN, name: "Sen" });
    expect(loadSession(DEMO_PIN)).toEqual({ pin: DEMO_PIN, name: "Sen" });
    delete w[DEMO_GLOBAL];
    expect(loadSession(DEMO_PIN)).toBeNull();
    expect(loadLastSession()).toBeNull();
  });
});
