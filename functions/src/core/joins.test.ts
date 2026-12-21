import { describe, it, expect } from "vitest";
import { fullAfterCount } from "./joins";

describe("join/leave triggers", () => {
  it("fullAfterCount: full at maxPlayers, open below", () => {
    expect(fullAfterCount(299, 300)).toBe(false);
    expect(fullAfterCount(300, 300)).toBe(true);
    expect(fullAfterCount(301, 300)).toBe(true);
  });
});
