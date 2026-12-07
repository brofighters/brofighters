/**
 * TASKS.md Task 5 — slower pace, commitment, guard break (Galvin 2026-12-07).
 *  - punches and specials have the first-pass startup / recovery numbers
 *  - the 3-punch combo still connects on a standing opponent
 *  - a whiffed special leaves the fighter open to a punch
 *  - guard: blocked hits drain it by full damage, the hit that empties it
 *    goes through and stuns, it refills while not blocking
 */

import { describe, it, expect } from "vitest";
import {
  CHARACTERS,
  CHARACTER_LIST,
  DEFAULT_JUMP_VELOCITY,
  GRAVITY,
  GUARD_BREAK_STUN_TICKS,
  GUARD_MAX,
  GUARD_REGEN_INTERVAL_TICKS,
  createGameState,
  resetRound,
  step,
  type GameState,
  type InputMap,
  type InputState,
} from "../src/sim/index";
import type { CharacterDef, Frame, Special } from "../src/sim/characters/types";

function emptyIn(): InputState {
  return { left: false, right: false, up: false, down: false, jump: false, punch: false, kick: false, block: false };
}

function duel(characterId: string, gap = 60, victimId = "brawler"): GameState {
  return createGameState(
    CHARACTERS,
    [
      { id: 0, characterId, x: 400, depth: 100, facing: 1 },
      { id: 1, characterId: victimId, x: 400 + gap, depth: 100, facing: -1 },
    ],
    3,
  );
}

function tap(s: GameState, p0: Partial<InputState> = {}, p1: Partial<InputState> = {}): void {
  const map: InputMap = { 0: { ...emptyIn(), ...p0 }, 1: { ...emptyIn(), ...p1 } };
  step(s, map);
}

function dirInput(dir: string): Partial<InputState> {
  if (dir === "forward") return { right: true };
  if (dir === "up") return { up: true };
  if (dir === "down") return { down: true };
  throw new Error(`unexpected direction ${dir}`);
}

/** P0 enters a special while P1 does `p1` every tick (e.g. holds block). */
function inputSpecial(s: GameState, sp: Special, p1: Partial<InputState> = {}): void {
  const [, dir, btn] = sp.inputSequence;
  tap(s, { block: true }, p1);
  tap(s, {}, p1);
  tap(s, {}, p1);
  tap(s, { block: true, ...dirInput(dir) }, p1);
  tap(s, {}, p1);
  tap(s, {}, p1);
  tap(s, { block: true, ...dirInput(dir), [btn]: true }, p1);
}

function frameMap(c: CharacterDef): Record<string, Frame> {
  return Object.fromEntries(c.frames.map((f) => [f.id, f]));
}

/** Startup = ticks before the first hit frame; recovery = ticks after the last. */
function timing(c: CharacterDef, state: string): { startup: number; recovery: number } {
  const fr = frameMap(c);
  const frames = c.states[state].frames.map((id) => fr[id]);
  const hits = frames.map((f, i) => (f.hitboxes?.length ? i : -1)).filter((i) => i >= 0);
  const sum = (a: Frame[]) => a.reduce((t, f) => t + f.durationTicks, 0);
  return { startup: sum(frames.slice(0, hits[0])), recovery: sum(frames.slice(hits[hits.length - 1] + 1)) };
}

/** Utility specials have no hit frame; measure from their last launch frame. */
function lastLaunchRecovery(c: CharacterDef, state: string): number {
  const fr = frameMap(c);
  const frames = c.states[state].frames.map((id) => fr[id]);
  const launches = frames.map((f, i) => (f.impulse && !f.id.endsWith("_r") ? i : -1)).filter((i) => i >= 0);
  return frames.slice(launches[launches.length - 1] + 1).reduce((t, f) => t + f.durationTicks, 0);
}

function isAttack(c: CharacterDef, state: string): boolean {
  const fr = frameMap(c);
  return c.states[state].frames.some((id) => fr[id].hitboxes?.length);
}

describe("Task 5 frame data", () => {
  for (const c of CHARACTER_LIST) {
    it(`${c.name}: punch startup 5/5/9 ticks, recovery 8/9/22 ticks`, () => {
      expect(timing(c, "punch1")).toEqual({ startup: 5, recovery: 8 });
      expect(timing(c, "punch2")).toEqual({ startup: 5, recovery: 9 });
      expect(timing(c, "punch3")).toEqual({ startup: 9, recovery: 22 });
    });

    for (const sp of c.specials) {
      it(`${c.name} — ${sp.name}: >= 14 ticks wind-up, >= 30 ticks recovery`, () => {
        if (isAttack(c, sp.state)) {
          const t = timing(c, sp.state);
          expect(t.startup).toBeGreaterThanOrEqual(14);
          expect(t.recovery).toBeGreaterThanOrEqual(30);
        } else {
          expect(lastLaunchRecovery(c, sp.state)).toBeGreaterThanOrEqual(30);
        }
      });
    }
  }

  it("the jump is floatier at about the same height", () => {
    const peak = (v: number, g: number) => {
      let h = 0;
      let top = 0;
      while (v > 0) {
        v -= g;
        h += v;
        top = Math.max(top, h);
      }
      return top;
    };
    expect(Math.abs(peak(DEFAULT_JUMP_VELOCITY, GRAVITY) - peak(14, 0.9))).toBeLessThan(5);
    const s = duel("brawler", 600);
    tap(s, { jump: true });
    let air = 1;
    while (s.fighters[0].height > 0 || s.fighters[0].vheight > 0) {
      tap(s);
      air++;
    }
    expect(air).toBeGreaterThanOrEqual(37); // ~0.65 s (was 31 ticks, ~0.52 s)
    expect(air).toBeLessThanOrEqual(40);
  });
});

describe("Task 5: the punch combo still connects on a standing opponent", () => {
  const COMBO_DAMAGE = 6 + 7 + 12;

  for (const c of CHARACTER_LIST) {
    it(`${c.name}: mashing punch lands all three hits`, () => {
      const s = duel(c.id, 60);
      const start = s.fighters[1].health;
      for (let i = 0; i < 80; i++) tap(s, { punch: i % 2 === 0 });
      expect(start - s.fighters[1].health).toBe(COMBO_DAMAGE);
    });

    it(`${c.name}: pressing 6 ticks after each hit lands all three hits`, () => {
      const s = duel(c.id, 60);
      const vic = s.fighters[1];
      const start = vic.health;
      tap(s, { punch: true });
      let lastHealth = vic.health;
      let pressAt = -1;
      for (let t = 0; t < 120; t++) {
        if (vic.health < lastHealth) {
          lastHealth = vic.health;
          pressAt = t + 6;
        }
        tap(s, { punch: t === pressAt });
      }
      expect(start - vic.health).toBe(COMBO_DAMAGE);
    });
  }
});

describe("Task 5: a whiffed special can be punished", () => {
  /**
   * P0 throws the special at nothing. When its last hit frame ends, a
   * punisher appears right behind P0 and punches. The punch must land while
   * P0 is still stuck in the move.
   */
  function punishLands(c: CharacterDef, sp: Special, delay: number): boolean {
    const s = duel(c.id, 1100);
    const a = s.fighters[0];
    const p = s.fighters[1];
    inputSpecial(s, sp);
    if (a.state !== sp.state) throw new Error(`${sp.name} did not fire`);
    const fr = frameMap(c);
    const ids = c.states[sp.state].frames;
    const lastHit = ids.map((id, i) => (fr[id].hitboxes?.length ? i : -1)).filter((i) => i >= 0).pop()!;
    while (a.state === sp.state && a.frameIndex <= lastHit) tap(s);
    for (let i = 0; i < delay; i++) tap(s);
    if (a.state !== sp.state) return false;
    p.x = a.x - a.facing * 45;
    p.depth = a.depth;
    p.facing = a.facing;
    tap(s, {}, { punch: true });
    for (let i = 0; i < 20; i++) {
      if (a.state === "hit" || a.state === "knockdown") return true;
      if (a.state !== sp.state) return false;
      tap(s);
    }
    return false;
  }

  for (const c of CHARACTER_LIST) {
    for (const sp of c.specials) {
      if (!isAttack(c, sp.state)) continue;
      it(`${c.name} — ${sp.name}: a punch started in recovery lands for >= 12 different start ticks`, () => {
        let landed = 0;
        for (let d = 0; d < 40; d++) if (punishLands(c, sp, d)) landed++;
        expect(landed).toBeGreaterThanOrEqual(12); // >= 200 ms to react
      });
    }
  }
});

describe("Task 5: guard break", () => {
  const brawler = CHARACTERS["brawler"];
  const risingFist = brawler.specials[0];

  /** P0 mashes one full 3-punch combo into a blocking P1, then waits it out. */
  function blockedCombo(s: GameState): void {
    let i = 0;
    while (s.fighters[0].state !== "punch3" && i < 80) tap(s, { punch: i++ % 2 === 0 }, { block: true });
    while (s.fighters[0].state !== "idle" && i++ < 160) tap(s, {}, { block: true });
  }

  it("starts full and resets full each round", () => {
    const s = duel("brawler");
    expect(s.fighters[1].guard).toBe(GUARD_MAX);
    s.fighters[1].guard = 3;
    resetRound(s, [
      { id: 0, characterId: "brawler", x: 400, depth: 100, facing: 1 },
      { id: 1, characterId: "brawler", x: 460, depth: 100, facing: -1 },
    ]);
    expect(s.fighters[1].guard).toBe(GUARD_MAX);
  });

  it("a blocked hit drains guard by the hit's full damage", () => {
    const s = duel("brawler");
    tap(s, { punch: true }, { block: true });
    for (let i = 0; i < 12; i++) tap(s, {}, { block: true });
    expect(s.fighters[1].state).toBe("block");
    expect(s.fighters[1].guard).toBe(GUARD_MAX - 6);
  });

  it("a full blocked punch combo (25) does not break guard", () => {
    const s = duel("brawler");
    const vic = s.fighters[1];
    const start = vic.health;
    blockedCombo(s);
    expect(GUARD_MAX - vic.guard).toBe(25);
    expect(vic.state).toBe("block");
    expect(start - vic.health).toBeLessThan(10); // chip damage only
  });

  it("combo plus a special breaks it: the special lands unblocked and guard refills", () => {
    const s = duel("brawler");
    const vic = s.fighters[1];
    blockedCombo(s);
    expect(vic.guard).toBe(GUARD_MAX - 25);
    const beforeSpecial = vic.health;
    inputSpecial(s, risingFist, { block: true });
    expect(s.fighters[0].state).toBe("special");
    let broke = false;
    for (let i = 0; i < 40 && !broke; i++) {
      tap(s, {}, { block: true });
      broke = vic.state !== "block";
    }
    expect(broke).toBe(true);
    expect(beforeSpecial - vic.health).toBe(16); // full damage, not chip
    expect(vic.guard).toBe(GUARD_MAX);
  });

  it("breaks exactly at the threshold, not one point before", () => {
    // guard 7, blocked punch1 (6 damage): 1 left, still blocking
    const s1 = duel("brawler");
    s1.fighters[1].guard = 7;
    tap(s1, { punch: true }, { block: true });
    for (let i = 0; i < 12; i++) tap(s1, {}, { block: true });
    expect(s1.fighters[1].state).toBe("block");
    expect(s1.fighters[1].guard).toBe(1);

    // guard 6, same hit: reaches 0, breaks
    const s2 = duel("brawler");
    const vic = s2.fighters[1];
    vic.guard = 6;
    const start = vic.health;
    tap(s2, { punch: true }, { block: true });
    let t = 0;
    while (vic.state === "block" && t++ < 20) tap(s2, {}, { block: true });
    expect(vic.state).toBe("hit");
    expect(start - vic.health).toBe(6);
    expect(vic.guard).toBe(GUARD_MAX);
  });

  it(`a guard break stuns for ${GUARD_BREAK_STUN_TICKS} ticks`, () => {
    const s = duel("brawler");
    const vic = s.fighters[1];
    vic.guard = 6;
    tap(s, { punch: true }, { block: true });
    for (let i = 0; i < 20 && vic.state === "block"; i++) tap(s, {}, { block: true });
    expect(vic.hitstun).toBe(GUARD_BREAK_STUN_TICKS);
    let stunned = 0;
    while (vic.state === "hit" && stunned < 200) {
      tap(s, {}, { block: true }); // holding block does nothing while stunned
      stunned++;
    }
    expect(stunned).toBeGreaterThanOrEqual(GUARD_BREAK_STUN_TICKS);
    expect(stunned).toBeLessThanOrEqual(GUARD_BREAK_STUN_TICKS + 5);
  });

  it(`refills 1 per ${GUARD_REGEN_INTERVAL_TICKS} ticks while not blocking, never while blocking`, () => {
    const s = duel("brawler", 600);
    const f = s.fighters[1];
    f.guard = 10;
    for (let i = 0; i < 30; i++) tap(s, {}, { block: true });
    expect(f.guard).toBe(10);
    tap(s); // the tick block is released still counts as blocking
    for (let i = 0; i < GUARD_REGEN_INTERVAL_TICKS * 5; i++) tap(s);
    expect(f.guard).toBe(15);
    for (let i = 0; i < 1000; i++) tap(s);
    expect(f.guard).toBe(GUARD_MAX);
  });
});
