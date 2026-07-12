/**
 * Non-looping animations with no `next` hold their final frame instead of
 * snapping to idle: a KO'd fighter lies still on the ground (no endless
 * flopping), and the jump animation holds its fall pose mid-air.
 */

import { describe, it, expect } from "vitest";
import {
  CHARACTERS,
  createGameState,
  step,
  type GameState,
  type InputMap,
  type InputState,
} from "../src/sim/index";

function emptyIn(): InputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    punch: false,
    kick: false,
    block: false,
  };
}

function closeQuartersState(): GameState {
  return createGameState(
    CHARACTERS,
    [
      { id: 0, characterId: "brawler", x: 400, depth: 100, facing: 1 },
      { id: 1, characterId: "brawler", x: 460, depth: 100, facing: -1 },
    ],
    7,
  );
}

function inputs(p0: Partial<InputState>): InputMap {
  return { 0: { ...emptyIn(), ...p0 }, 1: emptyIn() };
}

describe("animation hold", () => {
  it("a KO'd fighter plays the fall once and stays on the ground frame", () => {
    const s = closeQuartersState();
    s.fighters[1].health = 5; // next punch kills

    // One punch press (edge), then release.
    step(s, inputs({ punch: true }));
    for (let i = 0; i < 10 && s.fighters[1].alive; i++) step(s, inputs({}));
    expect(s.fighters[1].alive).toBe(false);
    expect(s.fighters[1].state).toBe("knockdown");

    // Run past the whole knockdown animation (44 ticks) plus plenty of slack.
    for (let i = 0; i < 120; i++) step(s, inputs({}));
    const kdFrames = s.characters.brawler.states.knockdown.frames;
    expect(s.fighters[1].state).toBe("knockdown");
    expect(s.fighters[1].frameIndex).toBe(kdFrames.length - 1);

    // ...and it stays there (no loop back to frame 0).
    step(s, inputs({}));
    expect(s.fighters[1].frameIndex).toBe(kdFrames.length - 1);
  });

  it("the jump animation holds its final (falling) frame while airborne", () => {
    const s = closeQuartersState();
    step(s, inputs({ jump: true }));
    expect(s.fighters[0].state).toBe("jump");

    // Jump anim is 4 frames x 5 ticks = 20 ticks; airtime is ~31 ticks.
    for (let i = 0; i < 25; i++) step(s, inputs({}));
    expect(s.fighters[0].state).toBe("jump");
    expect(s.fighters[0].height).toBeGreaterThan(0);
    expect(s.fighters[0].frameIndex).toBe(
      s.characters.brawler.states.jump.frames.length - 1,
    );

    // Lands back in idle.
    for (let i = 0; i < 30; i++) step(s, inputs({}));
    expect(s.fighters[0].state).toBe("idle");
  });
});
