/**
 * Task S3 (TASKS.md; LEVEL-1-1.md "Engine additions" 5-8, "Stage script",
 * "Flow"): the stage flow inside step(). Enemies are held still (see `tick`)
 * unless a test scripts them through the input map.
 */

import { describe, it, expect } from "vitest";
import {
  ENEMY_TEAM,
  GUARD_MAX,
  MP_MAX,
  PLAYER_TEAM,
  createGameState,
  createStageState,
  getStage,
  step,
  CHARACTERS,
  type Fighter,
  type GameState,
  type InputMap,
  type InputState,
} from "../src/sim/index";

const STAGE = "level-1-1";
const def = getStage(STAGE);
const VIEW = def.viewWidth;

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

function players(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: i, characterId: "brawler" }));
}

function newStage(n = 1, seed = 1): GameState {
  return createStageState(STAGE, players(n), seed);
}

/**
 * One tick; every listed id gets its pad, everyone else presses nothing.
 *
 * Changed in S5: enemies have a brain now. This file tests the stage FLOW
 * (waves, walls, scrolling, fail / win), so every enemy gets an explicit empty
 * pad here: an input-map entry wins over the brain, which keeps them standing
 * still exactly as they did when these tests were written. The brain itself
 * is tested in test/ai.test.ts.
 */
function tick(s: GameState, pads: Record<number, Pad> = {}): void {
  const map: InputMap = {};
  for (const f of s.fighters) if (f.team === ENEMY_TEAM) map[f.id] = emptyIn();
  for (const [id, pad] of Object.entries(pads)) map[Number(id)] = { ...emptyIn(), ...pad };
  step(s, map);
}

function run(s: GameState, n: number, pads: Record<number, Pad> = {}): void {
  for (let i = 0; i < n; i++) tick(s, pads);
}

/** Every player holds right. */
function allRight(s: GameState): Record<number, Pad> {
  const pads: Record<number, Pad> = {};
  for (const p of s.stage!.players) pads[p.id] = { right: true };
  return pads;
}

const enemies = (s: GameState) => s.fighters.filter((f) => f.team === ENEMY_TEAM);
const livingEnemies = (s: GameState) => enemies(s).filter((f) => f.alive);
const playerFighters = (s: GameState) => s.fighters.filter((f) => f.team === PLAYER_TEAM);
const byId = (s: GameState, id: number) => s.fighters.find((f) => f.id === id);

/** Test setup shortcut: knock a fighter out without a fight. */
function ko(f: Fighter): void {
  f.health = 0;
  f.alive = false;
}

function koAllLivingEnemies(s: GameState): void {
  for (const f of livingEnemies(s)) ko(f);
}

/** Run the intro until wave 1 starts. */
function toWave1(s: GameState): void {
  while (s.stage!.phase === "intro") tick(s);
}

/**
 * Clear the current wave by knocking out every enemy as it spawns, then walk
 * all players right until the next wave starts (or the level is won).
 * Returns how many enemies the wave spawned.
 */
function clearWaveAndWalkOn(s: GameState): number {
  // The wave's first enemies spawned on the tick it started, so count from the
  // ids of the enemies alive now (all of them belong to this wave).
  const before = s.stage!.nextEnemyId - livingEnemies(s).length;
  let guard = 0;
  while (s.stage!.phase === "fight") {
    koAllLivingEnemies(s);
    tick(s);
    if (++guard > 1000) throw new Error("wave never cleared");
  }
  const spawned = s.stage!.nextEnemyId - before;
  guard = 0;
  while (s.stage!.phase === "advance") {
    tick(s, allRight(s));
    if (++guard > 2000) throw new Error("never reached the next wave");
  }
  return spawned;
}

/** Everything but the static character table: the whole match state. */
function fingerprint(s: GameState): string {
  return JSON.stringify({ ...s, characters: undefined });
}

// ---------------------------------------------------------------------------
// Headless bot (LEVEL-1-1.md "Debug"): walks right and beats up whatever is
// in reach. Enemies stand at different depths and some appear behind the
// player, so "hold right, tap punch" alone can't reach them: the bot also
// steps up/down and turns. It stands on the screen-edge side of its target
// and punches toward the middle, so knockdowns never throw a standing enemy
// off-screen where it would be out of reach.
// ---------------------------------------------------------------------------

function botInput(s: GameState, me: Fighter): Pad {
  if (!me.alive) return {};
  const stage = s.stage!;
  const targets = livingEnemies(s);
  if (targets.length === 0) return { right: true };
  let target = targets[0];
  let best = Infinity;
  for (const e of targets) {
    const d = Math.abs(e.x - me.x) + 2 * Math.abs(e.depth - me.depth);
    if (d < best) {
      best = d;
      target = e;
    }
  }
  const minX = stage.scrollX + 40;
  const maxX = stage.scrollX + VIEW - 40;
  // Stand on the side away from the screen centre (unless a wall is in the way).
  let outer = target.x >= stage.scrollX + VIEW / 2 ? 1 : -1;
  const wallRoom = outer > 0 ? maxX - target.x : target.x - minX;
  if (wallRoom < 10) outer = -outer;
  const wantX = Math.max(minX, Math.min(maxX, target.x + outer * 45));

  const pad: Pad = {};
  const dz = target.depth - me.depth;
  if (Math.abs(dz) > 6) {
    if (dz < 0) pad.up = true;
    else pad.down = true;
  }
  // On the outer side and within punch reach. Looser once already facing the
  // target, so the 3 px turn-around tap can't knock the bot out of position.
  const gap = (me.x - target.x) * outer;
  const facingIn = me.facing === -outer;
  const positioned = facingIn ? gap >= 4 && gap <= 80 : gap >= 14 && gap <= 74;
  if (!positioned) {
    if (wantX < me.x) pad.left = true;
    else pad.right = true;
    return pad;
  }
  if (!facingIn) {
    if (outer > 0) pad.left = true;
    else pad.right = true;
    return pad;
  }
  const hittable = target.state !== "knockdown" && target.invulnTicks === 0;
  if (hittable && Math.abs(dz) <= 12 && s.tick % 2 === 0) pad.punch = true;
  return pad;
}

/** Run the bot as player 0 until the stage is won (or the budget runs out). */
function botPlay(s: GameState, budget: number, onTick?: (s: GameState) => void): void {
  for (let i = 0; i < budget && s.stage!.phase !== "won"; i++) {
    const me = byId(s, 0)!;
    tick(s, { 0: botInput(s, me) });
    onTick?.(s);
  }
}

// ---------------------------------------------------------------------------

describe("stage: starting state", () => {
  it("createStageState puts players on team 0 at the left, facing right, in the intro", () => {
    const s = newStage(8);
    expect(s.stage).toMatchObject({
      id: STAGE,
      waveIndex: 0,
      phase: "intro",
      phaseTicks: 0,
      scrollX: 0,
      queue: [],
      nextEnemyId: 1000,
    });
    expect(s.tick).toBe(0);
    expect(s.phase).toBe("fighting");
    expect(s.fighters).toHaveLength(8);
    for (const f of s.fighters) {
      expect(f.team).toBe(PLAYER_TEAM);
      expect(f.facing).toBe(1);
      expect(f.x).toBeGreaterThanOrEqual(40);
      expect(f.x).toBeLessThanOrEqual(VIEW / 3);
      expect(f.koTicks).toBe(0);
    }
    // No two players' bodies overlap.
    for (const a of s.fighters) {
      for (const b of s.fighters) {
        if (a === b) continue;
        const apart = Math.abs(a.x - b.x) > 44 || Math.abs(a.depth - b.depth) > 32;
        expect(apart).toBe(true);
      }
    }
  });

  it("versus states have no stage and never get one", () => {
    const s = createGameState(CHARACTERS, [
      { id: 0, characterId: "brawler", x: 400, depth: 100, facing: 1 },
      { id: 1, characterId: "brawler", x: 600, depth: 100, facing: -1 },
    ]);
    run(s, 300);
    expect(s.stage).toBeUndefined();
    expect("stage" in s).toBe(false);
  });
});

describe("stage: determinism", () => {
  it("same seed + same inputs through the whole stage gives the same fingerprint", () => {
    const a = newStage(1, 42);
    const b = newStage(1, 42);
    botPlay(a, 30000);
    botPlay(b, 30000);
    expect(a.stage!.phase).toBe("won");
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(a.tick).toBe(b.tick);
  });
});

describe("stage: intro and wave 1", () => {
  it("the intro lasts introTicks, then wave 1's enemies blink in at the right side", () => {
    const s = newStage(1);
    run(s, def.introTicks - 1);
    expect(s.stage!.phase).toBe("intro");
    expect(enemies(s)).toHaveLength(0);

    tick(s);
    expect(s.stage!.phase).toBe("fight");
    expect(s.stage!.waveIndex).toBe(0);
    const es = enemies(s);
    expect(es.map((e) => e.id)).toEqual([1000, 1001]);
    expect(es.map((e) => e.depth)).toEqual([60, 140]);
    for (const e of es) {
      expect(e.characterId).toBe("ri-student");
      expect(e.team).toBe(ENEMY_TEAM);
      expect(e.x).toBe(s.stage!.scrollX + VIEW - 60); // just inside the right edge
      expect(e.facing).toBe(-1); // facing the screen centre
      expect(e.invulnTicks).toBe(30); // blinking, can't be hit
      expect(e.health).toBe(80);
    }
    expect(s.stage!.nextEnemyId).toBe(1002);
  });

  it("players can move during the intro", () => {
    const s = newStage(1);
    const x0 = s.fighters[0].x;
    run(s, 30, { 0: { right: true } });
    expect(s.fighters[0].x).toBeGreaterThan(x0);
  });

  it("enemies given an explicit empty pad stand still (the pad wins over the brain)", () => {
    const s = newStage(1);
    toWave1(s);
    const before = enemies(s).map((e) => [e.x, e.depth, e.state]);
    run(s, 200);
    expect(enemies(s).map((e) => [e.x, e.depth, e.state])).toEqual(before);
  });
});

describe("stage: alive cap and queue", () => {
  it("8 players: the cap of 8 holds and the queue drains in listed order", () => {
    const s = newStage(8);
    toWave1(s);
    // Wave 1 for 8 players = 2 listed + 7 extra = 9; cap = min(8, 3 + 8) = 8.
    expect(livingEnemies(s)).toHaveLength(8);
    expect(s.stage!.queue).toHaveLength(1);
    const spawned = enemies(s);
    expect(spawned.map((e) => e.depth).slice(0, 2)).toEqual([60, 140]); // listed first
    // Extras alternate right / left.
    const sides = spawned.slice(2).map((e) => (e.x > s.stage!.scrollX + VIEW / 2 ? "R" : "L"));
    expect(sides).toEqual(["R", "L", "R", "L", "R", "L"]);
    const waiting = s.stage!.queue[0];

    // One goes down: next tick exactly the queued one spawns, with the next id.
    ko(spawned[0]);
    tick(s);
    expect(livingEnemies(s)).toHaveLength(8);
    expect(s.stage!.queue).toHaveLength(0);
    const newest = enemies(s).at(-1)!;
    expect(newest.id).toBe(1008);
    expect(newest.depth).toBe(waiting.depth);
    expect(newest.invulnTicks).toBe(30);
  });

  it("the cap is never exceeded through the whole stage (1, 2, 5 and 8 players)", () => {
    for (const n of [1, 2, 5, 8]) {
      const cap = Math.min(def.maxAlive.cap, def.maxAlive.base + def.maxAlive.perPlayer * n);
      const s = newStage(n);
      let maxSeen = 0;
      let guard = 0;
      while (s.stage!.phase !== "won") {
        // Knock out one enemy at a time so the queue has to drain slot by slot.
        const living = livingEnemies(s);
        if (living.length > 0 && s.tick % 3 === 0) ko(living[0]);
        tick(s, allRight(s));
        maxSeen = Math.max(maxSeen, livingEnemies(s).length);
        expect(livingEnemies(s).length).toBeLessThanOrEqual(cap);
        if (++guard > 20000) throw new Error("stage never finished");
      }
      const biggestWave = Math.max(...def.waves.map((w) => w.enemies.length + (n - 1)));
      expect(maxSeen).toBe(Math.min(cap, biggestWave));
    }
  });
});

describe("stage: scaling by player count", () => {
  const expected: Record<number, { counts: number[]; teacher: number }> = {
    1: { counts: [2, 3, 3, 3], teacher: 400 },
    2: { counts: [3, 4, 4, 4], teacher: 600 },
    8: { counts: [9, 10, 10, 10], teacher: 1800 },
  };
  for (const [n, want] of Object.entries(expected)) {
    it(`${n} player(s): enemies per wave ${want.counts.join("/")}, teacher health ${want.teacher}`, () => {
      const s = newStage(Number(n));
      toWave1(s);
      const counts: number[] = [];
      let teacherHealth = 0;
      for (let w = 0; w < 4; w++) {
        expect(s.stage!.waveIndex).toBe(w);
        const teacher = s.fighters.find((f) => f.characterId === "ri-teacher" && f.alive);
        if (teacher) {
          teacherHealth = teacher.maxHealth;
          expect(teacher.health).toBe(teacher.maxHealth);
        }
        counts.push(clearWaveAndWalkOn(s));
      }
      expect(counts).toEqual(want.counts);
      expect(teacherHealth).toBe(want.teacher);
      expect(s.stage!.phase).toBe("won");
    });
  }
});

describe("stage: screen walls", () => {
  it("players are stopped by both screen edges", () => {
    const s = newStage(1);
    run(s, 400, { 0: { right: true } });
    expect(s.fighters[0].x).toBe(s.stage!.scrollX + VIEW - 40);

    // Wave 2 is fought at scrollX 240: the left wall is at 280, inside the arena.
    toWave1(s);
    clearWaveAndWalkOn(s);
    expect(s.stage!.scrollX).toBe(240);
    run(s, 400, { 0: { left: true } });
    expect(s.fighters[0].x).toBe(280);
    run(s, 400, { 0: { right: true } });
    expect(s.fighters[0].x).toBe(240 + VIEW - 40);
  });

  it("enemies are not stopped by the screen edges", () => {
    const s = newStage(1);
    toWave1(s);
    const e = enemies(s)[0];
    run(s, 60, { [e.id]: { right: true } });
    expect(e.x).toBeGreaterThan(s.stage!.scrollX + VIEW - 40);
    expect(e.x).toBeGreaterThan(s.stage!.scrollX + VIEW - 60 + 100);
  });
});

describe("stage: scrolling", () => {
  it("never scrolls left, is locked during fights, stops exactly at each lockX", () => {
    const s = newStage(2);
    let last = s.stage!.scrollX;
    const fightScroll: number[] = [];
    let prevPhase = s.stage!.phase;
    let guard = 0;
    while (s.stage!.phase !== "won") {
      if (s.stage!.phase === "fight" && s.tick % 5 === 0) koAllLivingEnemies(s);
      tick(s, allRight(s));
      const st = s.stage!;
      expect(st.scrollX).toBeGreaterThanOrEqual(last);
      // Never past the wave the screen is heading for.
      expect(st.scrollX).toBeLessThanOrEqual(def.waves[st.waveIndex].lockX);
      if (st.phase === "fight") {
        expect(st.scrollX).toBe(def.waves[st.waveIndex].lockX);
        if (prevPhase !== "fight") fightScroll.push(st.scrollX);
      }
      if (st.phase === "fight" && prevPhase === "fight") expect(st.scrollX).toBe(last);
      expect(st.scrollX - last).toBeLessThanOrEqual(6);
      last = st.scrollX;
      prevPhase = st.phase;
      if (++guard > 20000) throw new Error("stage never finished");
    }
    expect(fightScroll).toEqual(def.waves.map((w) => w.lockX));
    expect(s.stage!.scrollX).toBe(720);
  });

  it("the screen only scrolls when a living player pushes forward", () => {
    const s = newStage(1);
    toWave1(s);
    koAllLivingEnemies(s);
    tick(s);
    expect(s.stage!.phase).toBe("advance");
    const x0 = s.stage!.scrollX;
    run(s, 120); // standing still: no scroll
    expect(s.stage!.scrollX).toBe(x0);
  });
});

describe("stage: wave clear", () => {
  it("heals living players (capped at max), not dead ones, and opens the way", () => {
    const s = newStage(3);
    toWave1(s);
    const [a, b, c] = playerFighters(s);
    a.health = 300;
    b.health = 450;
    ko(c);

    // While the fight is on, the screen is locked: holding right doesn't scroll.
    run(s, 300, allRight(s));
    expect(s.stage!.phase).toBe("fight");
    expect(s.stage!.scrollX).toBe(0);

    koAllLivingEnemies(s);
    // Wave 1 for 3 players has 4 enemies, cap 6: all on the field, none queued.
    expect(s.stage!.queue).toHaveLength(0);
    tick(s);
    expect(s.stage!.phase).toBe("advance");
    expect(s.stage!.waveIndex).toBe(1);
    expect(a.health).toBe(380);
    expect(b.health).toBe(500);
    expect(c.health).toBe(0);
    expect(c.alive).toBe(false);

    run(s, 200, allRight(s));
    expect(s.stage!.scrollX).toBeGreaterThan(0);
  });

  it("the queue must be empty too: a wave isn't cleared while enemies wait", () => {
    const s = newStage(8);
    toWave1(s);
    expect(s.stage!.queue.length).toBeGreaterThan(0);
    koAllLivingEnemies(s);
    tick(s);
    expect(s.stage!.phase).toBe("fight");
    expect(livingEnemies(s)).toHaveLength(1);
  });
});

describe("stage: knocked-out fighters", () => {
  it("a dead enemy leaves the list 90 ticks after it lands", () => {
    const s = newStage(1);
    toWave1(s);
    const e = enemies(s)[0];
    const me = s.fighters[0];
    // Stand next to it, facing it, and wait out its spawn blink.
    me.x = e.x - 45;
    me.depth = e.depth;
    e.health = 1;
    run(s, 31);
    tick(s, { 0: { punch: true } });
    let landed = -1;
    for (let i = 0; i < 200 && landed < 0; i++) {
      if (!e.alive && e.height <= 0 && e.vheight <= 0) landed = s.tick;
      else tick(s);
    }
    expect(e.alive).toBe(false);
    expect(landed).toBeGreaterThan(0);
    while (s.tick < landed + 89) tick(s);
    expect(byId(s, e.id)).toBeDefined();
    expect(e.koTicks).toBe(90);
    tick(s);
    expect(byId(s, e.id)).toBeUndefined();
  });

  it("a dead player stays in the list where they fell", () => {
    const s = newStage(2);
    toWave1(s);
    const down = s.fighters[1];
    ko(down);
    const x = down.x;
    run(s, 600, { 0: { right: true } });
    expect(byId(s, 1)).toBe(down);
    expect(down.alive).toBe(false);
    expect(down.x).toBe(x);
    expect(down.koTicks).toBeGreaterThan(90);
    expect(s.stage!.phase).toBe("fight");
  });

  it("a dead player is not dragged along by the scrolling screen", () => {
    const s = newStage(2);
    toWave1(s);
    ko(s.fighters[1]);
    const x = s.fighters[1].x;
    koAllLivingEnemies(s);
    tick(s);
    run(s, 300, { 0: { right: true } });
    expect(s.stage!.scrollX).toBe(240);
    expect(s.fighters[1].x).toBe(x);
    expect(s.fighters[1].x).toBeLessThan(s.stage!.scrollX + 40);
  });
});

describe("stage: failed and wave restart", () => {
  it("everyone knocked out -> failed -> after 180 ticks the same wave restarts, everyone back", () => {
    const s = newStage(2);
    toWave1(s);
    // Player 1 goes down in wave 1 and stays down through the clear.
    ko(s.fighters[1]);
    clearWaveAndWalkOn(s);
    expect(s.stage!.waveIndex).toBe(1);
    expect(s.stage!.phase).toBe("fight");
    const scroll = s.stage!.scrollX;
    const oldIds = enemies(s).map((e) => e.id);

    // Player 0 goes down in wave 2: nobody left standing.
    const p0 = byId(s, 0)!;
    p0.mp = 3;
    p0.guard = 5;
    ko(p0);
    tick(s);
    expect(s.stage!.phase).toBe("failed");
    const failedAt = s.tick;

    while (s.tick < failedAt + 179) tick(s);
    expect(s.stage!.phase).toBe("failed");
    tick(s);
    expect(s.stage!.phase).toBe("fight");
    expect(s.stage!.waveIndex).toBe(1);
    expect(s.stage!.scrollX).toBe(scroll);

    const ps = playerFighters(s);
    expect(ps.map((f) => f.id)).toEqual([0, 1]);
    for (const f of ps) {
      expect(f.alive).toBe(true);
      expect(f.health).toBe(f.maxHealth);
      expect(f.mp).toBe(MP_MAX);
      expect(f.guard).toBe(GUARD_MAX);
      expect(f.koTicks).toBe(0);
      expect(f.x).toBeLessThanOrEqual(scroll + VIEW / 3);
      expect(f.x).toBeGreaterThanOrEqual(scroll + 40);
    }
    // Same wave, fresh enemies with new ids (2 players: 3 listed + 1 extra).
    const es = enemies(s);
    expect(es).toHaveLength(4);
    expect(es.every((e) => e.alive && e.health === e.maxHealth)).toBe(true);
    for (const e of es) expect(oldIds).not.toContain(e.id);
    expect(es.slice(0, 3).map((e) => e.depth)).toEqual(def.waves[1].enemies.map((w) => w.depth));
  });

  it("an idle player is never failed by enemies that are held still", () => {
    const s = newStage(1);
    run(s, 1000);
    expect(s.stage!.phase).toBe("fight");
    expect(s.fighters[0].health).toBe(500);
  });
});

describe("stage: won", () => {
  it("clearing wave 4 -> won, and phaseTicks counts up", () => {
    const s = newStage(1);
    toWave1(s);
    for (let w = 0; w < 4; w++) clearWaveAndWalkOn(s);
    expect(s.stage!.phase).toBe("won");
    expect(s.stage!.waveIndex).toBe(3);
    const t0 = s.stage!.phaseTicks;
    run(s, 300);
    expect(s.stage!.phase).toBe("won");
    expect(s.stage!.phaseTicks).toBe(t0 + 300);
    expect(s.phase).toBe("fighting"); // the versus round never ends
  });
});

describe("stage: headless playthrough", () => {
  it("a scripted player beats every standing enemy for real and reaches won", () => {
    const s = newStage(1, 7);
    const waveStart: number[] = [];
    let prev = s.stage!.phase;
    botPlay(s, 30000, (st) => {
      if (st.stage!.phase === "fight" && prev !== "fight") waveStart.push(st.tick);
      prev = st.stage!.phase;
    });
    expect(s.stage!.phase).toBe("won");
    expect(waveStart).toHaveLength(4);
    expect(s.fighters[0].alive).toBe(true);
    // Every enemy was knocked out by real punches (none left alive).
    expect(livingEnemies(s)).toHaveLength(0);
    expect(s.stage!.nextEnemyId).toBe(1000 + 11);
  });
});
