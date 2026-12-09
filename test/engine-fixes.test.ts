/**
 * Task 1 (2026-12-07 review) regression net: momentum, air punch, accidental
 * specials, trades, knockdown get-up, and no auto-facing. Headless — drives
 * step() with scripted inputs only.
 */

import { describe, it, expect } from "vitest";
import {
  CHARACTERS,
  GET_UP_INVULN_TICKS,
  KNOCKDOWN_GET_UP_TICKS,
  createGameState,
  step,
  type GameState,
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

type Press = Partial<InputState>;

/** Two brawlers on the same depth line; P0 on the left facing right. */
function duel(x0: number, x1: number, facing1: 1 | -1 = -1): GameState {
  return createGameState(
    CHARACTERS,
    [
      { id: 0, characterId: "brawler", x: x0, depth: 100, facing: 1 },
      { id: 1, characterId: "brawler", x: x1, depth: 100, facing: facing1 },
    ],
    5,
  );
}

function tick(s: GameState, p0: Press = {}, p1: Press = {}): void {
  step(s, { 0: { ...emptyIn(), ...p0 }, 1: { ...emptyIn(), ...p1 } });
}

function run(s: GameState, n: number, p0: Press = {}, p1: Press = {}): void {
  for (let i = 0; i < n; i++) tick(s, p0, p1);
}

const onFloor = (s: GameState, id: number) =>
  s.fighters[id].height <= 1e-6 && s.fighters[id].vheight <= 0;

/** Rising Fist (brawler's special) data, used to force a knockdown. */
const SPECIAL = CHARACTERS.brawler.specials[0];

/** Fire the brawler special from P0 (block held throughout, which still works). */
function fireSpecial(s: GameState): void {
  const [, dir, btn] = SPECIAL.inputSequence;
  const dirPress: Press = dir === "up" ? { up: true } : dir === "down" ? { down: true } : { right: true };
  const btnPress: Press = btn === "jump" ? { jump: true } : { punch: true };
  tick(s, { block: true });
  tick(s, { block: true, ...dirPress });
  tick(s, { block: true, ...dirPress, ...btnPress });
}

describe("A1: momentum stops", () => {
  it("walk -> punch does not slide", () => {
    const s = duel(400, 1200);
    run(s, 10, { right: true });
    expect(s.fighters[0].state).toBe("walk");
    tick(s, { punch: true });
    const xAtPunch = s.fighters[0].x;
    expect(s.fighters[0].state).toBe("punch1");
    run(s, 8);
    expect(s.fighters[0].x).toBe(xAtPunch);
  });

  it("run -> punch does not slide", () => {
    const s = duel(400, 1400);
    tick(s, { right: true });
    tick(s, {});
    run(s, 10, { right: true });
    expect(s.fighters[0].state).toBe("run");
    tick(s, { right: true, punch: true });
    const xAtPunch = s.fighters[0].x;
    run(s, 8, { right: true });
    expect(s.fighters[0].x).toBe(xAtPunch);
  });

  it("special lunges still use their authored impulse", () => {
    // Running into the special must not add run speed, but the move's own
    // forward impulse (if any) still moves the fighter.
    const s = duel(400, 1400);
    fireSpecial(s);
    expect(s.fighters[0].state).toBe(SPECIAL.state);
    const firstFrame = CHARACTERS.brawler.frames.find(
      (f) => f.id === CHARACTERS.brawler.states[SPECIAL.state].frames[0],
    )!;
    expect(s.fighters[0].vx).toBe(firstFrame.impulse?.x ?? 0);
  });

  it("a victim walking into a punch is pushed away from the attacker", () => {
    const s = duel(400, 500);
    // P1 walks left into P0; P0 punches once they're in range.
    let punched = false;
    let xAtHit = 0;
    for (let i = 0; i < 40; i++) {
      const p0: Press = !punched && s.fighters[1].x - s.fighters[0].x < 62 ? { punch: true } : {};
      if (p0.punch) punched = true;
      const before = s.fighters[1].state;
      tick(s, p0, { left: true });
      if (before !== "hit" && s.fighters[1].state === "hit") {
        xAtHit = s.fighters[1].x;
        break;
      }
    }
    expect(s.fighters[1].state).toBe("hit");
    expect(s.fighters[1].vx).toBeGreaterThan(0); // away from P0 (who is on the left)
    run(s, 10, {}, { left: true }); // still holding left during hitstun
    expect(s.fighters[1].x).toBeGreaterThan(xAtHit);
  });

  it("a knocked-down body slides under 60px on the floor after landing", () => {
    const s = duel(400, 460);
    fireSpecial(s);
    let landedX: number | null = null;
    for (let i = 0; i < 120; i++) {
      tick(s);
      const v = s.fighters[1];
      if (landedX === null && v.state === "knockdown" && onFloor(s, 1) && i > 2) landedX = v.x;
      if (v.state !== "knockdown" && landedX !== null) break;
    }
    expect(landedX).not.toBeNull();
    // Get-up happens 40 ticks after landing; by then the body has stopped.
    const slide = Math.abs(s.fighters[1].x - landedX!);
    expect(slide).toBeLessThan(60);
  });

  it("a KO'd body stops near where it fell, and stays there through round-over", () => {
    const s = duel(400, 460);
    s.fighters[1].health = 1;
    fireSpecial(s);
    let landedX: number | null = null;
    for (let i = 0; i < 200; i++) {
      tick(s);
      if (landedX === null && !s.fighters[1].alive && onFloor(s, 1) && i > 2) landedX = s.fighters[1].x;
    }
    expect(s.phase).toBe("roundOver");
    expect(landedX).not.toBeNull();
    expect(s.fighters[1].vx).toBe(0);
    expect(Math.abs(s.fighters[1].x - landedX!)).toBeLessThan(60);
  });

  it("the winner stops walking once the round is over", () => {
    const s = duel(400, 460);
    s.fighters[1].health = 1;
    fireSpecial(s);
    run(s, 60);
    expect(s.phase).toBe("roundOver");
    // Force a carried walking speed: round-over friction must bleed it off.
    s.fighters[0].vx = 4.2;
    run(s, 30);
    expect(s.fighters[0].vx).toBe(0);
  });
});

describe("A2 (reverted by the air-attack PR): punch in the air", () => {
  it("airborne punch commits to airAttack; holding it adds nothing", () => {
    const s = duel(400, 1200);
    tick(s, { jump: true });
    run(s, 5);
    expect(s.fighters[0].state).toBe("jump");
    expect(s.fighters[0].height).toBeGreaterThan(0);
    tick(s, { punch: true });
    // Old A2 rule ignored this button; now a character with an `airAttack`
    // state commits to it. The ignore-fallback is covered by
    // test/air-attack.test.ts ("characters without an airAttack state").
    expect(s.fighters[0].state).toBe("airAttack");
    run(s, 5, { punch: true }); // the state is locked — holding does nothing
    expect(s.fighters[0].state).toBe("airAttack");
  });
});

describe("A3: specials are taps in exact order within 0.5s (SPECIALS.md)", () => {
  const [, dir, btn] = SPECIAL.inputSequence;
  const dirPress: Press = dir === "up" ? { up: true } : dir === "down" ? { down: true } : { right: true };
  const btnPress: Press = btn === "jump" ? { jump: true } : { punch: true };
  // A direction that is NOT the special's, used as a stray tap.
  const otherDir: Press = dir === "down" ? { up: true } : { down: true };

  it("tapping block, direction, button (nothing held) fires the special", () => {
    const s = duel(400, 1200);
    tick(s, { block: true });
    tick(s, {});
    tick(s, { ...dirPress });
    tick(s, {});
    tick(s, { ...btnPress });
    expect(s.fighters[0].state).toBe(SPECIAL.state);
  });

  it("holding block through the sequence still fires the special", () => {
    const s = duel(400, 1200);
    tick(s, { block: true });
    tick(s, { block: true, ...dirPress });
    tick(s, { block: true });
    tick(s, { block: true, ...btnPress });
    expect(s.fighters[0].state).toBe(SPECIAL.state);
  });

  it("pressing block and the direction on the same frame still counts", () => {
    const s = duel(400, 1200);
    tick(s, { block: true, ...dirPress });
    tick(s, {});
    tick(s, { ...btnPress });
    expect(s.fighters[0].state).toBe(SPECIAL.state);
  });

  it("the direction tapped twice (block, dir, dir, button) does NOT fire", () => {
    const s = duel(400, 1200);
    tick(s, { block: true });
    tick(s, {});
    tick(s, { ...dirPress });
    tick(s, {});
    tick(s, { ...dirPress });
    tick(s, {});
    tick(s, { ...btnPress });
    expect(s.fighters[0].state).not.toBe(SPECIAL.state);
  });

  it("a different tap in between (block, other, dir, button) does NOT fire", () => {
    const s = duel(400, 1200);
    tick(s, { block: true });
    tick(s, {});
    tick(s, { ...otherDir });
    tick(s, {});
    tick(s, { ...dirPress });
    tick(s, {});
    tick(s, { ...btnPress });
    expect(s.fighters[0].state).not.toBe(SPECIAL.state);
  });

  it("taking longer than 0.5s from block to button does NOT fire", () => {
    const s = duel(400, 1200);
    tick(s, { block: true });
    tick(s, {});
    tick(s, { ...dirPress });
    run(s, SPECIAL.windowTicks, {});
    tick(s, { ...btnPress });
    expect(s.fighters[0].state).not.toBe(SPECIAL.state);
  });

  it("keyboard/touch Attack (punch AND kick together) still fires every Attack special", () => {
    // Keyboard and touch set kick with punch; that must not break the sequence.
    for (const char of Object.values(CHARACTERS)) {
      for (const sp of char.specials) {
        if (sp.inputSequence[2] !== "punch") continue;
        const d = sp.inputSequence[1];
        const s = duel(400, 1200);
        s.fighters[0].characterId = char.id;
        tick(s, { block: true });
        tick(s, {});
        tick(s, d === "up" ? { up: true } : d === "down" ? { down: true } : { right: true });
        tick(s, {});
        tick(s, { punch: true, kick: true });
        expect(`${char.id} ${sp.name}: ${s.fighters[0].state}`).toBe(`${char.id} ${sp.name}: ${sp.state}`);
      }
    }
  });

  it("block+forward+punch: tap block, tap forward, punch fires; walking a while first does not", () => {
    const bin = CHARACTERS.bin;
    const fwd = bin.specials.find((sp) => sp.inputSequence.join("+") === "block+forward+punch")!;
    expect(fwd).toBeDefined();

    // Quick taps (holding forward down for a few frames is still ONE tap).
    const t = duel(400, 1200);
    t.fighters[0].characterId = "bin";
    tick(t, { block: true });
    tick(t, {});
    run(t, 3, { right: true });
    tick(t, { right: true, punch: true });
    expect(t.fighters[0].state).toBe(fwd.state);

    // Tap block, then walk forward for over 0.5s, then punch: a normal punch.
    const s = duel(400, 1200);
    s.fighters[0].characterId = "bin";
    tick(s, { block: true });
    tick(s, {});
    run(s, fwd.windowTicks + 5, { right: true });
    tick(s, { right: true, punch: true });
    expect(s.fighters[0].state).toBe("punch1");
  });
});

describe("A4: simultaneous hits trade", () => {
  for (const order of ["p0 first", "p1 first"] as const) {
    it(`two simultaneous punches both land (${order} in the fighter list)`, () => {
      const s = duel(400, 458);
      if (order === "p1 first") s.fighters.reverse();
      const start = CHARACTERS.brawler.maxHealth ?? s.fighters[0].health;
      tick(s, { punch: true }, { punch: true });
      run(s, 12);
      const p0 = s.fighters.find((f) => f.id === 0)!;
      const p1 = s.fighters.find((f) => f.id === 1)!;
      expect(p0.health).toBeLessThan(start);
      expect(p1.health).toBeLessThan(start);
      expect(p0.health).toBe(p1.health);
    });
  }
});

describe("A5: knockdown and get-up", () => {
  it("the get-up countdown starts on landing, not at the hit", () => {
    const s = duel(400, 460);
    fireSpecial(s);
    let hitTick = -1;
    let landTick = -1;
    let upTick = -1;
    for (let i = 0; i < 150; i++) {
      tick(s);
      const v = s.fighters[1];
      if (hitTick < 0 && v.state === "knockdown") hitTick = s.tick;
      if (hitTick >= 0 && landTick < 0 && s.tick > hitTick + 1 && onFloor(s, 1)) landTick = s.tick;
      if (landTick >= 0 && v.state !== "knockdown") {
        upTick = s.tick;
        break;
      }
    }
    expect(landTick).toBeGreaterThan(hitTick + 5); // there was real air time
    expect(upTick - landTick).toBeGreaterThanOrEqual(KNOCKDOWN_GET_UP_TICKS - 1);
    expect(upTick - landTick).toBeLessThanOrEqual(KNOCKDOWN_GET_UP_TICKS + 1);
  });

  it("a fighter who just got up is invulnerable for a short window", () => {
    const s = duel(400, 460);
    fireSpecial(s);
    // Wait for P1 to go down, then to get up.
    for (let i = 0; i < 30 && s.fighters[1].state !== "knockdown"; i++) tick(s);
    expect(s.fighters[1].state).toBe("knockdown");
    for (let i = 0; i < 200 && s.fighters[1].state === "knockdown"; i++) tick(s);
    const v = s.fighters[1];
    expect(v.state).toBe("idle");
    expect(v.invulnTicks).toBeGreaterThan(GET_UP_INVULN_TICKS - 3);

    // Put P0 right next to them and punch immediately: no damage.
    const a = s.fighters[0];
    a.x = v.x - 58;
    a.depth = v.depth;
    a.facing = 1;
    a.state = "idle";
    a.vx = 0;
    a.vheight = 0;
    a.height = 0;
    const hpBefore = v.health;
    tick(s, { punch: true });
    run(s, 10);
    expect(v.health).toBe(hpBefore);

    // After the window expires, the same punch lands.
    run(s, GET_UP_INVULN_TICKS);
    expect(v.invulnTicks).toBe(0);
    a.x = v.x - 58;
    tick(s, { punch: true });
    run(s, 10);
    expect(v.health).toBeLessThan(hpBefore);
  });
});

describe("No auto-facing", () => {
  it("a fighter with an opponent behind them does not turn around", () => {
    const s = duel(600, 450, 1); // P1 is BEHIND P0 (to the left), P0 faces right
    run(s, 30);
    expect(s.fighters[0].facing).toBe(1);
    // Walking up/down the field doesn't turn them either.
    run(s, 10, { up: true });
    expect(s.fighters[0].facing).toBe(1);
  });

  it("facing follows the last left/right pressed", () => {
    const s = duel(600, 1200);
    tick(s, { left: true });
    tick(s, {});
    expect(s.fighters[0].facing).toBe(-1);
    tick(s, { right: true });
    tick(s, {});
    expect(s.fighters[0].facing).toBe(1);
  });

  it("facing does not change while blocking", () => {
    const s = duel(600, 1200);
    tick(s, { block: true });
    run(s, 5, { block: true, left: true });
    expect(s.fighters[0].state).toBe("block");
    expect(s.fighters[0].facing).toBe(1);
  });

  it("forward/back tokens are relative to current facing", () => {
    const s = duel(600, 1200);
    tick(s, { left: true }); // turn to face left
    tick(s, {});
    tick(s, { left: true });
    const tokens = s.fighters[0].commandBuffer.map((c) => c.token);
    expect(tokens[tokens.length - 1]).toBe("forward");
  });
});
