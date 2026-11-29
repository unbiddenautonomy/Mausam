import { describe, expect, it } from "vitest";
import { IDLE_UPDATE_MS, shouldAutoUpdate } from "./update";

describe("updating to a new version by itself", () => {
  it("waits for a new version, an idle screen and no open order", () => {
    const idle = IDLE_UPDATE_MS;
    expect(shouldAutoUpdate({ ready: true, idleMs: idle, orderOpen: false })).toBe(true);
    expect(shouldAutoUpdate({ ready: false, idleMs: idle, orderOpen: false })).toBe(false);
    expect(shouldAutoUpdate({ ready: true, idleMs: idle - 1, orderOpen: false })).toBe(false);
    expect(shouldAutoUpdate({ ready: true, idleMs: idle * 10, orderOpen: true })).toBe(false);
  });
});
