/**
 * Crowd hits (TASKS.md Task S1, decided by Galvin 2026-12-08): one swing hits
 * every fighter its hitbox touches, each victim at most once per swing, in
 * versus and story mode alike.
 */

import { describe, it, expect } from "vitest";
import {
  CHARACTERS,
  MP_GAIN_PUNCH_HIT,
  createGameState,
  step,
  type GameState,
  type InputMap,
  type InputState,
} from "../src/sim/index";
import type { CharacterDef } from "../src/sim/characters/types";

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

type Pad = Partial<InputState>;

function tick(s: GameState, pads: Pad[] = []): void {
  const map: InputMap = {};
  s.fighters.forEach((f, i) => (map[f.id] = { ...emptyIn(), ...(pads[i] ?? {}) }));
  step(s, map);
}

/**
 * P0 at x=400 facing right. The rest stand side by side `gap` px in front of
 * it, facing it, a few depth units apart (inside the punch's depth reach).
 */
function crowd(
  victims: number,
  gap = 60,
  attackerId = "brawler",
  chars: Record<string, CharacterDef> = CHARACTERS,
): GameState {
  const spawns: { id: number; characterId: string; x: number; depth: number; facing: 1 | -1 }[] = [
    { id: 0, characterId: attackerId, x: 400, depth: 100, facing: 1 },
  ];
  for (let i = 0; i < victims; i++) {
    spawns.push({ id: i + 1, characterId: "brawler", x: 400 + gap, depth: 98 + i * 4, facing: -1 as const });
  }
  return createGameState(chars, spawns, 3);
}

/** P0 throws one punch1; every victim holds `victimPads[i]` throughout. */
function punchInto(s: GameState, victimPads: Pad[] = []): void {
  const hold = (p0: Pad): Pad[] => [p0, ...victimPads];
  tick(s, hold({}));
  tick(s, hold({ punch: true }));
  for (let i = 0; i < 40; i++) tick(s, hold({}));
}

/** Brawler clone whose punch1 has a wide, no-knockback hitbox on EVERY frame. */
function multiHitChars(): Record<string, CharacterDef> {
  const multi = structuredClone(CHARACTERS.brawler) as CharacterDef;
  multi.id = "multi";
  const punchFrames = new Set(multi.states.punch1.frames);
  for (const fr of multi.frames) {
    if (!punchFrames.has(fr.id)) continue;
    fr.durationTicks = Math.max(fr.durationTicks, 4);
    fr.hitboxes = [
      { x: 40, z: 0, h: 72, w: 200, d: 60, hh: 60, damage: 6, hitstun: 30, knockbackX: 0, knockbackH: 0 },
    ];
  }
  return { ...CHARACTERS, multi };
}

describe("crowd hits", () => {
  it("(a) one punch into two fighters standing together damages both, once each", () => {
    const s = crowd(2);
    const start = s.fighters.map((f) => f.health);
    punchInto(s);
    const lost = s.fighters.map((f, i) => start[i] - f.health);
    expect(lost[0]).toBe(0);
    expect(lost[1]).toBeGreaterThan(0);
    expect(lost[2]).toBe(lost[1]); // same punch, same damage, once each
    // Once each: a single punch1 hit, not two.
    const single = crowd(1);
    const startSingle = single.fighters[1].health;
    punchInto(single);
    expect(lost[1]).toBe(startSingle - single.fighters[1].health);
  });

  it("(a) three in a row: all three are hit", () => {
    const s = crowd(3);
    const start = s.fighters.map((f) => f.health);
    punchInto(s);
    for (let i = 1; i <= 3; i++) expect(s.fighters[i].health).toBeLessThan(start[i]);
  });

  it("(b) a move whose hitbox is out on several frames hits each victim only once", () => {
    const s = crowd(2, 60, "multi", multiHitChars());
    const start = s.fighters.map((f) => f.health);
    const hitTicks = [0, 0, 0];
    tick(s);
    tick(s, [{ punch: true }]);
    for (let t = 0; t < 40; t++) {
      const before = s.fighters.map((f) => f.health);
      tick(s);
      s.fighters.forEach((f, i) => {
        if (f.health < before[i]) hitTicks[i]++;
      });
    }
    // Plus the press tick itself, in case the hitbox is out on frame 0.
    const total = s.fighters.map((f, i) => start[i] - f.health);
    expect(total[1]).toBe(6);
    expect(total[2]).toBe(6);
    expect(hitTicks[1]).toBeLessThanOrEqual(1);
    expect(hitTicks[2]).toBeLessThanOrEqual(1);
  });

  it("(b) the brawler's two-hit-frame special hits each victim once", () => {
    const sp = CHARACTERS.brawler.specials[0];
    const s = crowd(2, 50);
    s.fighters[0].mp = 100;
    const start = s.fighters.map((f) => f.health);
    // block, block+up, block+up+jump
    tick(s, [{ block: true }]);
    tick(s);
    tick(s);
    tick(s, [{ block: true, up: true }]);
    tick(s);
    tick(s);
    tick(s, [{ block: true, up: true, jump: true }]);
    expect(s.fighters[0].state).toBe(sp.state);
    for (let i = 0; i < 60; i++) tick(s);
    const frames = new Map(CHARACTERS.brawler.frames.map((f) => [f.id, f]));
    const dmgs = CHARACTERS.brawler.states[sp.state].frames
      .flatMap((id) => frames.get(id)?.hitboxes ?? [])
      .map((h) => h.damage);
    for (const i of [1, 2]) {
      const lost = start[i] - s.fighters[i].health;
      expect(lost).toBeGreaterThan(0);
      // exactly one of the move's hit frames landed, never both
      expect(dmgs).toContain(lost);
    }
  });

  it("(c) one victim blocking and one not are each judged on their own", () => {
    const s = crowd(2);
    const start = s.fighters.map((f) => f.health);
    const guardStart = s.fighters[1].guard;
    const seen = { blocker: new Set<string>(), open: new Set<string>() };
    const pads: Pad[] = [{ block: true }, {}];
    tick(s, [{}, ...pads]);
    tick(s, [{ punch: true }, ...pads]);
    for (let i = 0; i < 40; i++) {
      tick(s, [{}, ...pads]);
      seen.blocker.add(s.fighters[1].state);
      seen.open.add(s.fighters[2].state);
    }
    const blockerLost = start[1] - s.fighters[1].health;
    const openLost = start[2] - s.fighters[2].health;
    expect(openLost).toBeGreaterThan(blockerLost);
    expect(blockerLost).toBe(Math.max(1, Math.round(openLost * 0.2))); // chip
    expect(s.fighters[1].guard).toBe(guardStart - openLost); // guard drained
    expect(seen.blocker.has("hit")).toBe(false);
    expect(seen.open.has("hit")).toBe(true);
  });

  it(`(d) hitting two fighters with one punch earns +${MP_GAIN_PUNCH_HIT} MP, not double`, () => {
    const run = (victims: number, gap: number): number => {
      const s = crowd(victims, gap);
      s.fighters[0].mp = 50;
      punchInto(s);
      return s.fighters[0].mp;
    };
    const whiff = run(2, 400);
    const one = run(1, 60);
    const two = run(2, 60);
    expect(one - whiff).toBe(MP_GAIN_PUNCH_HIT);
    expect(two - whiff).toBe(MP_GAIN_PUNCH_HIT);
  });

  it("(d) one victim blocks, the other doesn't: still earns MP once", () => {
    const whiff = crowd(2, 400);
    whiff.fighters[0].mp = 50;
    punchInto(whiff);
    const s = crowd(2);
    s.fighters[0].mp = 50;
    punchInto(s, [{ block: true }, {}]);
    expect(s.fighters[0].mp - whiff.fighters[0].mp).toBe(MP_GAIN_PUNCH_HIT);
  });

  it("(e) two fighters punching each other on the same tick still trade", () => {
    const s = createGameState(
      CHARACTERS,
      [
        { id: 0, characterId: "brawler", x: 400, depth: 100, facing: 1 },
        { id: 1, characterId: "brawler", x: 460, depth: 100, facing: -1 },
      ],
      3,
    );
    const start = s.fighters.map((f) => f.health);
    tick(s);
    tick(s, [{ punch: true }, { punch: true }]);
    for (let i = 0; i < 40; i++) tick(s);
    expect(s.fighters[0].health).toBeLessThan(start[0]);
    expect(s.fighters[1].health).toBeLessThan(start[1]);
    expect(start[0] - s.fighters[0].health).toBe(start[1] - s.fighters[1].health);
  });

  it("a new swing can hit the same victim again", () => {
    const s = crowd(1);
    const start = s.fighters[1].health;
    punchInto(s);
    const afterOne = s.fighters[1].health;
    punchInto(s);
    expect(afterOne).toBeLessThan(start);
    expect(s.fighters[1].health).toBeLessThan(afterOne);
  });

  it("is deterministic with a crowd", () => {
    const run = (): string => {
      const s = crowd(3);
      for (let i = 0; i < 300; i++) {
        tick(s, [{ punch: i % 23 === 0, right: i % 50 < 10 }, { block: i % 40 < 15 }, {}, { punch: i % 31 === 0 }]);
      }
      return JSON.stringify(s.fighters);
    };
    expect(run()).toBe(run());
  });
});
