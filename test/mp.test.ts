/**
 * MP bar for specials (TASKS.md Task 4, decided by Galvin 2026-12-07).
 * Specials cost MP, can't fire without enough (the button falls through to
 * the normal punch/jump), MP refills slowly, and a clean punch hit earns a
 * little back.
 */

import { describe, it, expect } from "vitest";
import {
  CHARACTERS,
  CHARACTER_LIST,
  MP_GAIN_PUNCH_HIT,
  MP_MAX,
  MP_REGEN_INTERVAL_TICKS,
  MP_ROUND_START,
  createGameState,
  step,
  type GameState,
  type InputMap,
  type InputState,
} from "../src/sim/index";
import type { CharacterDef, Special } from "../src/sim/characters/types";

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

/** P0 faces right at x=400; the dummy P1 stands `gap` px in front of it. */
function duel(characterId: string, gap = 60): GameState {
  return createGameState(
    CHARACTERS,
    [
      { id: 0, characterId, x: 400, depth: 100, facing: 1 },
      { id: 1, characterId: "brawler", x: 400 + gap, depth: 100, facing: -1 },
    ],
    3,
  );
}

function tap(s: GameState, p0: Partial<InputState>, p1: Partial<InputState> = {}): void {
  const map: InputMap = { 0: { ...emptyIn(), ...p0 }, 1: { ...emptyIn(), ...p1 } };
  step(s, map);
}

function idle(s: GameState, n: number): void {
  for (let i = 0; i < n; i++) tap(s, {});
}

function dirInput(dir: string): Partial<InputState> {
  if (dir === "forward") return { right: true };
  if (dir === "up") return { up: true };
  if (dir === "down") return { down: true };
  throw new Error(`unexpected direction ${dir}`);
}

/** Enter a special's input: block, block+direction, block+direction+button. */
function inputSpecial(s: GameState, sp: Special): void {
  const [, dir, btn] = sp.inputSequence;
  tap(s, { block: true });
  idle(s, 2);
  tap(s, { block: true, ...dirInput(dir) });
  idle(s, 2);
  tap(s, { block: true, ...dirInput(dir), [btn]: true });
}

function special(char: CharacterDef, state: string): Special {
  const sp = char.specials.find((x) => x.state === state);
  if (!sp) throw new Error(`${char.id} has no ${state}`);
  return sp;
}

/** Idle until P0 is back in a free state (the move has fully finished). */
function waitForIdle(s: GameState, max = 200): number {
  let n = 0;
  while (s.fighters[0].state !== "idle" && n < max) {
    tap(s, {});
    n++;
  }
  return n;
}

describe("MP data", () => {
  it("every special has the first-pass mpCost from TASKS.md", () => {
    const utility: Record<string, number> = { "yao:Flash": 15, "all-in-bay:River Bluff": 15 };
    const byMove: Record<string, number> = { special1: 20, special2: 30, special3: 40, special: 20 };
    for (const char of CHARACTER_LIST) {
      for (const sp of char.specials) {
        const expected = utility[`${char.id}:${sp.name}`] ?? byMove[sp.state];
        expect(sp.mpCost, `${char.id} ${sp.name}`).toBe(expected);
      }
    }
  });

  it("a round starts with a full bar", () => {
    const s = duel("bin");
    expect(MP_ROUND_START).toBe(100);
    expect(MP_MAX).toBe(100);
    for (const f of s.fighters) expect(f.mp).toBe(MP_ROUND_START);
  });
});

describe("MP cost", () => {
  for (const char of CHARACTER_LIST) {
    for (const sp of char.specials) {
      it(`${char.name} — ${sp.name} deducts ${sp.mpCost} MP when it starts`, () => {
        const s = duel(char.id);
        inputSpecial(s, sp);
        expect(s.fighters[0].state).toBe(sp.state);
        expect(s.fighters[0].mp).toBe(MP_ROUND_START - sp.mpCost);
      });
    }
  }

  it("without enough MP an attack-button special falls through to the normal punch", () => {
    const char = CHARACTERS["bin"];
    const sp = special(char, "special3"); // block + down + punch, 40 MP
    const s = duel(char.id, 400); // opponent far away: nothing lands
    s.fighters[0].mp = sp.mpCost - 1;
    inputSpecial(s, sp);
    expect(s.fighters[0].state).toBe("punch1");
    expect(s.fighters[0].mp).toBe(sp.mpCost - 1);
  });

  it("without enough MP a jump-button special falls through to the normal jump", () => {
    const char = CHARACTERS["brawler"];
    const sp = special(char, "special"); // Rising Fist: block + up + jump
    const s = duel(char.id, 400);
    s.fighters[0].mp = sp.mpCost - 1;
    inputSpecial(s, sp);
    expect(s.fighters[0].state).toBe("jump");
  });

  it("a refused special does not fire late once MP refills", () => {
    const char = CHARACTERS["bin"];
    const sp = special(char, "special1"); // 20 MP
    const s = duel(char.id, 400);
    s.fighters[0].mp = sp.mpCost - 1;
    inputSpecial(s, sp);
    expect(s.fighters[0].state).toBe("punch1");
    // Refill crosses the cost during the punch; the old input must not fire.
    for (let i = 0; i < 60; i++) {
      tap(s, {});
      expect(s.fighters[0].state).not.toBe(sp.state);
    }
    expect(s.fighters[0].mp).toBeGreaterThanOrEqual(sp.mpCost);
  });
});

describe("MP refill", () => {
  it(`refills 1 MP every ${MP_REGEN_INTERVAL_TICKS} ticks`, () => {
    const s = duel("bin", 400);
    s.fighters[0].mp = 50;
    idle(s, MP_REGEN_INTERVAL_TICKS - 1);
    expect(s.fighters[0].mp).toBe(50);
    idle(s, 1);
    expect(s.fighters[0].mp).toBe(51);
    idle(s, MP_REGEN_INTERVAL_TICKS * 10);
    expect(s.fighters[0].mp).toBe(61);
  });

  it("about 5 MP per second and never above the max", () => {
    const s = duel("bin", 400);
    s.fighters[0].mp = 0;
    idle(s, 60);
    expect(s.fighters[0].mp).toBe(5);
    s.fighters[0].mp = MP_MAX - 1;
    idle(s, MP_REGEN_INTERVAL_TICKS * 5);
    expect(s.fighters[0].mp).toBe(MP_MAX);
  });
});

describe("MP from punches", () => {
  /** P0 throws one punch1 at a dummy `gap` px away; returns P0's MP after. */
  function punchMp(gap: number, victimBlocks = false): { mp: number; hit: boolean } {
    const s = duel("bin", gap);
    s.fighters[0].mp = 50;
    const vicStart = s.fighters[1].health;
    const block = victimBlocks ? { block: true } : {};
    tap(s, {}, block);
    tap(s, { punch: true }, block);
    for (let i = 0; i < 40; i++) tap(s, {}, block);
    return { mp: s.fighters[0].mp, hit: s.fighters[1].health < vicStart };
  }

  it(`an unblocked punch hit gives +${MP_GAIN_PUNCH_HIT} MP`, () => {
    const whiff = punchMp(400);
    const hit = punchMp(60);
    expect(whiff.hit).toBe(false);
    expect(hit.hit).toBe(true);
    expect(hit.mp - whiff.mp).toBe(MP_GAIN_PUNCH_HIT);
  });

  it("a blocked punch gives no MP", () => {
    const whiff = punchMp(400);
    const blocked = punchMp(60, true);
    expect(blocked.hit).toBe(true); // chip damage: it connected
    expect(blocked.mp).toBe(whiff.mp);
  });

  it("a special that lands gives no MP back", () => {
    const char = CHARACTERS["bin"];
    const sp = special(char, "special1");
    const s = duel(char.id);
    const vicStart = s.fighters[1].health;
    inputSpecial(s, sp);
    const afterCost = s.fighters[0].mp;
    const ticks = waitForIdle(s);
    expect(s.fighters[1].health).toBeLessThan(vicStart);
    expect(s.fighters[0].mp).toBe(afterCost + Math.floor(ticks / MP_REGEN_INTERVAL_TICKS));
  });
});

describe("Task 4 done-check: three specials drain the bar", () => {
  it("chained specials drain the bar until one is refused; refill brings it back", () => {
    const char = CHARACTERS["bin"];
    const s = duel(char.id, 600); // nobody to hit: pure MP bookkeeping
    for (const state of ["special3", "special2", "special1"]) {
      const sp = special(char, state);
      inputSpecial(s, sp);
      expect(s.fighters[0].state, `${sp.name} should fire`).toBe(sp.state);
      waitForIdle(s);
    }
    const move1 = special(char, "special1");
    // Refill keeps running during specials (Galvin, 2026-12-07), and since
    // Task 5 made specials slower a frame-perfect chain of three leaves
    // 100 - 90 + refill = 23 MP, so one more move 1 still comes out.
    // Keep firing move 1 until the bar can't pay for it.
    let fired = 0;
    while (s.fighters[0].mp >= move1.mpCost && fired < 10) {
      inputSpecial(s, move1);
      expect(s.fighters[0].state).toBe(move1.state);
      waitForIdle(s);
      fired++;
    }
    expect(fired).toBeLessThanOrEqual(1);
    expect(s.fighters[0].mp).toBeLessThan(move1.mpCost);

    // Next one: refused, the punch comes out instead.
    inputSpecial(s, move1);
    expect(s.fighters[0].state).toBe("punch1");
    waitForIdle(s);

    // Wait for the bar to refill to the cost, then it works again.
    let guard = 0;
    while (s.fighters[0].mp < move1.mpCost && guard++ < 2000) tap(s, {});
    inputSpecial(s, move1);
    expect(s.fighters[0].state).toBe(move1.state);
  });
});
