/**
 * Task S5 (TASKS.md; LEVEL-1-1.md "Enemy brain"): the enemy brain.
 *
 * Nothing here scripts an enemy: every enemy button press comes from the
 * brain inside step(). After a step, `fighter.prevInput` is exactly what that
 * fighter pressed on that tick, which is how these tests see the presses.
 */

import { describe, it, expect } from "vitest";
import {
  ALL_CHARACTERS,
  CHARACTERS,
  ENEMY_TEAM,
  PLAYER_TEAM,
  createGameState,
  createStageState,
  getStage,
  step,
  type AiParams,
  type CharacterDef,
  type Fighter,
  type GameState,
  type InputMap,
  type InputState,
  type SpawnConfig,
} from "../src/sim/index";
import {
  AI_BLOCK_TICKS_MAX,
  AI_BLOCK_TICKS_MIN,
  AI_DEFAULT_MAX_ATTACKERS,
  maxAttackersPerTarget,
  think,
} from "../src/sim/ai";
import { emptyPad, formatReport, runBots } from "./helpers/bot";

type Pad = Partial<InputState>;

const dummy = (id: number, x: number, depth = 100): SpawnConfig => ({
  id,
  characterId: "brawler",
  x,
  depth,
  facing: 1,
  team: PLAYER_TEAM,
});

const foe = (
  id: number,
  characterId: string,
  x: number,
  depth = 100,
  facing: 1 | -1 = -1,
): SpawnConfig => ({ id, characterId, x, depth, facing, team: ENEMY_TEAM });

function scene(
  spawns: SpawnConfig[],
  seed = 1,
  characters: Record<string, CharacterDef> = ALL_CHARACTERS,
): GameState {
  return createGameState(characters, spawns, seed);
}

/** The usual characters plus a copy of an enemy with some brain numbers changed. */
function withBrain(base: string, ai: Partial<AiParams>, id = "test-enemy") {
  const def = ALL_CHARACTERS[base];
  return { ...ALL_CHARACTERS, [id]: { ...def, id, ai: { ...def.ai!, ...ai } } };
}

function tick(s: GameState, pads: Record<number, Pad> = {}): void {
  const map: InputMap = {};
  for (const [id, pad] of Object.entries(pads)) map[Number(id)] = { ...emptyPad(), ...pad };
  step(s, map);
}

const byId = (s: GameState, id: number) => s.fighters.find((f) => f.id === id)!;
const players = (s: GameState) => s.fighters.filter((f) => f.team === PLAYER_TEAM);
const enemies = (s: GameState) => s.fighters.filter((f) => f.team === ENEMY_TEAM);
const isAttack = (s: GameState, f: Fighter) =>
  s.characters[f.characterId].states[f.state]?.attack === true;
const fingerprint = (s: GameState) => JSON.stringify({ ...s, characters: undefined });

/** Keep the punching bags alive: top their health up before every tick. */
function heal(s: GameState): void {
  for (const p of players(s)) p.health = p.maxHealth;
}

interface Seen {
  state: string;
  x: number;
  depth: number;
  facing: number;
  mp: number;
  invulnTicks: number;
  hitstop: number;
  health: number;
  input: InputState;
}

function snapshot(s: GameState): Map<number, Seen> {
  const m = new Map<number, Seen>();
  for (const f of s.fighters) {
    m.set(f.id, {
      state: f.state,
      x: f.x,
      depth: f.depth,
      facing: f.facing,
      mp: f.mp,
      invulnTicks: f.invulnTicks,
      hitstop: f.hitstop,
      health: f.health,
      input: { ...f.prevInput },
    });
  }
  return m;
}

// ---------------------------------------------------------------------------

describe("enemy brain: plumbing", () => {
  it("only fighters from a character with an `ai` block carry brain memory", () => {
    const s = scene([dummy(0, 300), foe(1000, "ri-student", 700)]);
    expect("ai" in byId(s, 0)).toBe(false);
    expect(byId(s, 1000).ai).toMatchObject({ plan: "idle", targetId: null, slot: -1 });
    // Versus bros: unchanged shape, no brain.
    const v = createGameState(CHARACTERS, [dummy(0, 300), dummy(1, 500)]);
    for (let i = 0; i < 120; i++) tick(v);
    expect(v.fighters.every((f) => !("ai" in f))).toBe(true);
    expect(v.fighters.map((f) => f.x)).toEqual([300, 500]);
  });

  it("think() is pure: it changes nothing, and step() stores what it returns", () => {
    // The enemy is first in the list, so inside step() its brain runs before
    // anyone has moved: the same state this test shows it (one tick on).
    const s = scene([foe(1000, "ri-student", 420), dummy(0, 300)], 5);
    for (let i = 0; i < 400; i++) {
      heal(s);
      const e = byId(s, 1000);
      s.tick++; // step() advances the clock before the brains think
      const before = fingerprint(s);
      const a = think(s, e);
      const b = think(s, e);
      expect(fingerprint(s)).toBe(before); // state untouched, rng included
      expect(b).toEqual(a); // same question, same answer
      s.tick--;
      tick(s);
      expect(e.ai).toEqual(a.memory);
      expect(s.rng.seed).toBe(a.rngSeed);
      if (e.hitstop === 0 && snapshotHitstopWasZero(before, 1000)) {
        expect(e.prevInput).toEqual(a.input);
      }
    }
    // The dice really are the state's: they were rolled at least once.
    expect(s.rng.seed).not.toBe(5);
  });

  it("an explicit input-map entry wins over the brain", () => {
    const s = scene([dummy(0, 300), foe(1000, "ri-student", 700)]);
    const e = byId(s, 1000);
    const memory = JSON.stringify(e.ai);
    for (let i = 0; i < 200; i++) tick(s, { 1000: {} });
    expect([e.x, e.depth, e.state]).toEqual([700, 100, "idle"]);
    expect(JSON.stringify(e.ai)).toBe(memory);
    // Scripted buttons are obeyed as given.
    for (let i = 0; i < 30; i++) tick(s, { 1000: { right: true } });
    expect(e.x).toBeGreaterThan(700);
  });

  it("the stage's maxAttackersPerPlayer is the cap in story mode", () => {
    const s = createStageState("level-1-1", [{ id: 0, characterId: "brawler" }], 1);
    expect(maxAttackersPerTarget(s)).toBe(getStage("level-1-1").maxAttackersPerPlayer);
    expect(maxAttackersPerTarget(scene([dummy(0, 300)]))).toBe(AI_DEFAULT_MAX_ATTACKERS);
  });
});

function snapshotHitstopWasZero(fp: string, id: number): boolean {
  const parsed = JSON.parse(fp) as { fighters: Fighter[] };
  return parsed.fighters.find((f) => f.id === id)!.hitstop === 0;
}

// ---------------------------------------------------------------------------

describe("enemy brain: walking up, facing, punching", () => {
  it("walks to an idle player from across the room, faces them and lands punches", () => {
    // Starts 400 away, at another depth, facing the wrong way.
    const s = scene([dummy(0, 300, 60), foe(1000, "ri-student", 700, 140, 1)], 3);
    const p = byId(s, 0);
    const e = byId(s, 1000);
    let hits = 0;
    let firstHitTick = -1;
    for (let i = 0; i < 900; i++) {
      const before = snapshot(s);
      tick(s);
      if (p.health < before.get(0)!.health) {
        hits++;
        if (firstHitTick < 0) firstHitTick = s.tick;
        // It hit from where a punch reaches, facing the player.
        const eb = before.get(1000)!;
        const pb = before.get(0)!;
        expect(Math.abs(pb.x - eb.x)).toBeLessThanOrEqual(84);
        expect(Math.abs(pb.depth - eb.depth)).toBeLessThanOrEqual(34);
        expect(eb.facing).toBe(Math.sign(pb.x - eb.x));
        expect(["punch1", "punch2"]).toContain(eb.state);
      }
    }
    expect(hits).toBeGreaterThanOrEqual(4);
    // 400 away at 2.2 per tick is about 3 seconds of walking.
    expect(firstHitTick).toBeGreaterThan(150);
    expect(firstHitTick).toBeLessThan(420);
    expect(e.alive).toBe(true);
  });

  it("turns around with a tap when the player is right behind it", () => {
    // Player 50 to its left; the student faces right (away).
    const s = scene([dummy(0, 450), foe(1000, "ri-student", 500, 100, 1)], 2);
    const p = byId(s, 0);
    const e = byId(s, 1000);
    let turnedAt = -1;
    let firstPunchAt = -1;
    let xAtFirstPunch = 0;
    for (let i = 0; i < 400 && p.health === p.maxHealth; i++) {
      tick(s);
      if (turnedAt < 0 && e.facing === -1) turnedAt = s.tick;
      if (firstPunchAt < 0 && e.state === "punch1") {
        firstPunchAt = s.tick;
        xAtFirstPunch = e.x;
        expect(e.facing).toBe(-1); // never swings with its back to the player
      }
    }
    expect(turnedAt).toBeGreaterThan(0);
    expect(turnedAt).toBeLessThan(10);
    expect(firstPunchAt).toBeGreaterThan(turnedAt);
    expect(p.health).toBeLessThan(p.maxHealth); // and the punch lands
    // A tap, not a walk: it barely moved to turn round.
    expect(Math.abs(xAtFirstPunch - 500)).toBeLessThan(12);
  });

  it("turns again when the player walks round behind it", () => {
    const s = scene([dummy(0, 300), foe(1000, "ri-student", 360, 100, -1)], 4);
    const p = byId(s, 0);
    const e = byId(s, 1000);
    for (let i = 0; i < 60; i++) tick(s, { 0: {} });
    expect(e.facing).toBe(-1);
    // The player is moved to the other side, well clear.
    p.x = 700;
    let hitFacing = 0;
    for (let i = 0; i < 900 && hitFacing === 0; i++) {
      heal(s);
      const before = snapshot(s);
      tick(s);
      if (p.health < before.get(0)!.health) hitFacing = before.get(1000)!.facing;
    }
    expect(hitFacing).toBe(1);
  });

  it("never holds Attack, never jumps, never leaves the ground on its own", () => {
    const run = (seed: number) => {
      let heldAttack = 0;
      let jumped = 0;
      let last = new Map<number, Seen>();
      runBots(2, seed, {
        onTick: (s) => {
          const now = snapshot(s);
          for (const f of enemies(s)) {
            const prev = last.get(f.id);
            if (f.prevInput.jump) jumped++;
            // prevInput only moves on ticks without hitstop, so compare those.
            if (prev && prev.hitstop === 0 && f.hitstop === 0 && prev.input.punch && f.prevInput.punch) {
              heldAttack++;
            }
          }
          last = now;
        },
      });
      return { heldAttack, jumped };
    };
    expect(run(11)).toEqual({ heldAttack: 0, jumped: 0 });
    expect(run(12)).toEqual({ heldAttack: 0, jumped: 0 });
  });

  it("only walks while its spawn blink runs", () => {
    const s = createStageState("level-1-1", [{ id: 0, characterId: "brawler" }], 6);
    const p = byId(s, 0);
    // Stand the player where the enemies appear, so they are in range at once.
    while (s.stage!.phase === "intro") tick(s);
    const es = enemies(s);
    expect(es).toHaveLength(2);
    p.x = es[0].x - 50;
    p.depth = es[0].depth;
    let blinkTicks = 0;
    for (let i = 0; i < 40; i++) {
      tick(s);
      for (const e of es) {
        if (e.invulnTicks > 0) {
          blinkTicks++;
          expect(e.ai!.plan).toBe("enter");
          expect(e.prevInput.punch || e.prevInput.block).toBe(false);
          expect(isAttack(s, e)).toBe(false);
        }
      }
    }
    expect(blinkTicks).toBeGreaterThan(40);
    expect(p.health).toBe(p.maxHealth);
  });
});

// ---------------------------------------------------------------------------

describe("enemy brain: the dials in the `ai` block", () => {
  it("attackChance 0 and blockChance 0: walks up and waits, never swings", () => {
    const chars = withBrain("ri-student", { attackChance: 0, blockChance: 0 });
    const s = scene([dummy(0, 300), foe(1000, "test-enemy", 600)], 1, chars);
    const e = byId(s, 1000);
    for (let i = 0; i < 600; i++) {
      tick(s);
      expect(isAttack(s, e)).toBe(false);
      expect(e.state).not.toBe("block");
    }
    expect(Math.abs(e.x - 300)).toBeLessThan(70);
    expect(e.ai!.plan).toBe("wait");
    expect(byId(s, 0).health).toBe(500);
  });

  it("attackChance 100: swings at its first decision in range; comboHits sets the string length", () => {
    for (const comboHits of [1, 2, 3]) {
      const chars = withBrain("ri-prefect", {
        attackChance: 100,
        blockChance: 0,
        reactBlockChance: 0,
        comboHits,
      });
      const s = scene([dummy(0, 300), foe(1000, "test-enemy", 360)], 1, chars);
      const e = byId(s, 1000);
      const seen = new Set<string>();
      let firstPunchAt = -1;
      for (let i = 0; i < 300; i++) {
        heal(s);
        tick(s);
        if (isAttack(s, e)) {
          seen.add(e.state);
          if (firstPunchAt < 0) firstPunchAt = s.tick;
        }
      }
      expect([...seen].sort()).toEqual(["punch1", "punch2", "punch3"].slice(0, comboHits));
      // Within one decision period (18 ticks) of arriving in range.
      expect(firstPunchAt).toBeLessThanOrEqual(18 + 4);
    }
  });

  it("blockChance 100: holds block for 20 to 40 ticks each time, facing the player", () => {
    const chars = withBrain("ri-student", { attackChance: 0, blockChance: 100 });
    const s = scene([dummy(0, 300), foe(1000, "test-enemy", 352)], 9, chars);
    const e = byId(s, 1000);
    const holds: number[] = [];
    let run = 0;
    for (let i = 0; i < 1200; i++) {
      tick(s);
      if (e.state === "block") {
        run++;
        expect(e.facing).toBe(-1);
      } else if (run > 0) {
        holds.push(run);
        run = 0;
      }
    }
    expect(holds.length).toBeGreaterThan(8);
    expect(Math.min(...holds)).toBeGreaterThanOrEqual(AI_BLOCK_TICKS_MIN);
    expect(Math.max(...holds)).toBeLessThanOrEqual(AI_BLOCK_TICKS_MAX);
    expect(new Set(holds).size).toBeGreaterThan(3); // rolled, not fixed
  });

  it("reactBlockChance 100: blocks the moment its target starts a punch nearby, 0: never", () => {
    const blockedHits = (reactBlockChance: number, leash = 0) => {
      const chars = withBrain("ri-teacher", {
        attackChance: 0,
        blockChance: 0,
        reactBlockChance,
      });
      // (Leashed runs start far right: the enemy keeps walking left after the player.)
      const x0 = leash > 0 ? 1400 : 300;
      const s = scene([dummy(0, x0), foe(1000, "test-enemy", x0 + 52)], 1, chars);
      const e = byId(s, 1000);
      e.guard = 9999; // this test is about reacting, not about guard breaks
      for (let i = 0; i < 40; i++) tick(s, { 0: {} });
      let blocksSeen = 0;
      const start = e.health;
      for (let i = 0; i < 400; i++) {
        e.guard = 9999;
        if (leash > 0) byId(s, 0).x = e.x - leash; // keep the player this far away
        // The player taps Attack once every 60 ticks.
        tick(s, { 0: { punch: i % 60 === 0 } });
        if (e.state === "block") blocksSeen++;
      }
      return { blocksSeen, lost: start - e.health };
    };
    const always = blockedHits(100);
    const never = blockedHits(0);
    // 7 punches of 6: blocked ones do 1 each, clean ones 6 each.
    expect(always.blocksSeen).toBeGreaterThan(7 * AI_BLOCK_TICKS_MIN - 1);
    expect(always.lost).toBe(7);
    expect(never.blocksSeen).toBe(0);
    expect(never.lost).toBe(42);
    // "Nearby" means within 100: a punch thrown 130 away is ignored.
    expect(blockedHits(100, 130).blocksSeen).toBe(0);
    expect(blockedHits(100, 95).blocksSeen).toBeGreaterThan(7 * AI_BLOCK_TICKS_MIN - 1);
  });

  it("retreatTicks: backs away after a string, then comes back", () => {
    const chars = withBrain("ri-student", { attackChance: 100, blockChance: 0, retreatTicks: 30 });
    const s = scene([dummy(0, 300), foe(1000, "test-enemy", 352)], 1, chars);
    const e = byId(s, 1000);
    let farthest = 0;
    let retreatTicksSeen = 0;
    for (let i = 0; i < 400; i++) {
      // The player is pinned in place so the distances are the enemy's doing.
      const p = byId(s, 0);
      p.health = p.maxHealth;
      p.x = 300;
      p.vx = 0;
      tick(s);
      if (e.ai!.plan === "retreat") {
        retreatTicksSeen++;
        farthest = Math.max(farthest, e.x - 300);
      }
    }
    expect(retreatTicksSeen).toBeGreaterThan(30);
    // 30 ticks at 2.2 from about 52 away.
    expect(farthest).toBeGreaterThan(100);
    expect(farthest).toBeLessThan(135);
  });
});

// ---------------------------------------------------------------------------

describe("enemy brain: the prefect", () => {
  it("runs when further than runRangeX, and not when it starts closer", () => {
    const far = scene([dummy(0, 200), foe(1000, "ri-prefect", 900)], 1);
    const e = byId(far, 1000);
    const range = ALL_CHARACTERS["ri-prefect"].ai!.runRangeX;
    let runStartedAt = -1;
    let runTicks = 0;
    let lastX = e.x;
    for (let i = 0; i < 200 && !isAttack(far, e); i++) {
      tick(far);
      if (e.state === "run") {
        if (runStartedAt < 0) {
          runStartedAt = far.tick;
          expect(Math.abs(e.x - 200)).toBeGreaterThan(range);
        } else {
          expect(lastX - e.x).toBeCloseTo(4.2, 5); // run speed, not the 2.6 walk
        }
        runTicks++;
      }
      lastX = e.x;
    }
    // Tap, release, tap: running within a handful of ticks of spawning.
    expect(runStartedAt).toBeGreaterThan(0);
    expect(runStartedAt).toBeLessThanOrEqual(6);
    expect(runTicks).toBeGreaterThan(60);

    const near = scene([dummy(0, 200), foe(1000, "ri-prefect", 200 + range - 20)], 1);
    const n = byId(near, 1000);
    for (let i = 0; i < 200 && !isAttack(near, n); i++) {
      tick(near);
      expect(n.state).not.toBe("run");
    }
  });

  it("presses all 3 hits of its combo, each inside the previous hit's cancel window", () => {
    const s = scene([dummy(0, 200), foe(1000, "ri-prefect", 900)], 1);
    const p = byId(s, 0);
    const e = byId(s, 1000);
    const strings: string[][] = [];
    let current: string[] = [];
    let presses = 0;
    for (let i = 0; i < 1500; i++) {
      heal(s);
      const before = snapshot(s);
      tick(s);
      const was = before.get(1000)!;
      if (isAttack(s, e)) {
        if (e.state !== was.state) {
          current.push(e.state);
          // Each new hit came from a fresh press on that very tick.
          expect(e.prevInput.punch).toBe(true);
          expect(was.input.punch).toBe(false);
          presses++;
        }
      } else if (current.length > 0) {
        strings.push(current);
        current = [];
      }
    }
    expect(strings.length).toBeGreaterThan(3);
    const full = strings.filter((st) => st.join() === "punch1,punch2,punch3");
    // Strings only stop short when it gets hit, and the dummy never hits back.
    expect(full.length).toBe(strings.length);
    expect(presses).toBeGreaterThanOrEqual(strings.length * 3);
    expect(e.health).toBe(e.maxHealth);
    void p;
  });
});

// ---------------------------------------------------------------------------

describe("enemy brain: the teacher's Detention Slip", () => {
  const BAND = ALL_CHARACTERS["ri-teacher"].ai!.specialRangeX!;
  const COST = ALL_CHARACTERS["ri-teacher"].specials[0].mpCost;

  interface SlipWatch {
    slips: number;
    punches: number;
  }

  /**
   * Run a teacher against one player and check EVERY slip it fires: in the
   * band, enough MP, and thrown with real presses (a tick with the buttons
   * up, then block + forward + attack together).
   */
  function watchTeacher(
    s: GameState,
    ticks: number,
    eachTick?: (s: GameState, teacher: Fighter, player: Fighter) => void,
  ): SlipWatch {
    const t = byId(s, 1000);
    const p = byId(s, 0);
    let slips = 0;
    let punches = 0;
    for (let i = 0; i < ticks; i++) {
      heal(s);
      eachTick?.(s, t, p);
      const before = snapshot(s);
      tick(s);
      const was = before.get(1000)!;
      if (t.state === "punch1" && was.state !== "punch1") punches++;
      if (t.state === "special" && was.state !== "special") {
        slips++;
        const gap = Math.abs(p.x - t.x);
        expect(gap).toBeGreaterThanOrEqual(BAND[0]);
        expect(gap).toBeLessThanOrEqual(BAND[1]);
        expect(Math.abs(p.depth - t.depth)).toBeLessThanOrEqual(24);
        expect(was.mp).toBeGreaterThanOrEqual(COST);
        expect(was.mp - t.mp).toBeGreaterThanOrEqual(COST - 1); // -40, +1 if a refill tick
        expect(was.mp - t.mp).toBeLessThanOrEqual(COST);
        // Facing the player, and the buttons really went down this tick...
        expect(t.facing).toBe(Math.sign(p.x - t.x));
        const forward = t.facing === 1 ? "right" : "left";
        expect(t.prevInput.block && t.prevInput.punch && t.prevInput[forward]).toBe(true);
        // ...after a tick with all three up.
        expect(was.input.block || was.input.punch || was.input[forward]).toBe(false);
      }
    }
    return { slips, punches };
  }

  it("fires it while walking in from far away", () => {
    const s = scene([dummy(0, 300), foe(1000, "ri-teacher", 900)], 1);
    const w = watchTeacher(s, 420);
    expect(w.slips).toBeGreaterThanOrEqual(1);
    expect(w.slips).toBeLessThanOrEqual(2); // 100 MP buys two
  });

  it("a slip that connects does its 18 damage at range", () => {
    const s = scene([dummy(0, 300), foe(1000, "ri-teacher", 500)], 1);
    const p = byId(s, 0);
    const t = byId(s, 1000);
    let hitAtGap = 0;
    for (let i = 0; i < 300 && hitAtGap === 0; i++) {
      const before = snapshot(s);
      tick(s);
      if (p.health < before.get(0)!.health) {
        expect(before.get(0)!.health - p.health).toBe(18);
        expect(t.state).toBe("special");
        hitAtGap = Math.abs(p.x - t.x);
      }
    }
    expect(hitAtGap).toBeGreaterThanOrEqual(BAND[0]);
  });

  it("never fires outside its band: too far, or too close", () => {
    // The player is kept at a fixed distance in front of the teacher.
    const leash = (gap: number) => (s: GameState, t: Fighter, p: Fighter) => {
      p.x = t.x - gap;
      p.depth = t.depth;
      p.vx = 0;
      void s;
    };
    const tooFar = watchTeacher(
      scene([dummy(0, 700), foe(1000, "ri-teacher", 1000)], 1),
      250,
      leash(BAND[1] + 40),
    );
    expect(tooFar.slips).toBe(0);

    const tooClose = watchTeacher(
      scene([dummy(0, 890), foe(1000, "ri-teacher", 1000)], 1),
      250,
      leash(BAND[0] - 40),
    );
    expect(tooClose.slips).toBe(0);

    const inside = watchTeacher(
      scene([dummy(0, 800), foe(1000, "ri-teacher", 1000)], 1),
      250,
      leash((BAND[0] + BAND[1]) / 2),
    );
    expect(inside.slips).toBeGreaterThanOrEqual(2);
  });

  it("calls the slip off if the player leaves the band during the one-tick release", () => {
    // In the band on the ticks the teacher decides (every 20th), just outside
    // it on the tick after, when the buttons would go down.
    const flicker = (s: GameState, t: Fighter, p: Fighter) => {
      const decides = (s.tick + 1) % 20 === 0;
      p.x = t.x - (decides ? BAND[1] - 5 : BAND[1] + 5);
      p.depth = t.depth;
      p.vx = 0;
    };
    const s = scene([dummy(0, 700), foe(1000, "ri-teacher", 1000)], 1);
    let aimed = 0;
    const w = watchTeacher(s, 300, (st, t, p) => {
      flicker(st, t, p);
      if (t.ai!.plan === "special") aimed++;
    });
    expect(aimed).toBeGreaterThanOrEqual(3); // it did start to throw
    expect(w.slips).toBe(0);
    expect(w.punches).toBe(0);
  });

  it("never fires without enough MP, and fires again once it has it", () => {
    const mid = (BAND[0] + BAND[1]) / 2;
    const hold = (mp: number) => (s: GameState, t: Fighter, p: Fighter) => {
      p.x = t.x - mid;
      p.depth = t.depth;
      p.vx = 0;
      if (t.state !== "special") t.mp = mp;
      t.mpRegenTicks = 0;
      void s;
    };
    const broke = watchTeacher(
      scene([dummy(0, 800), foe(1000, "ri-teacher", 1000)], 1),
      400,
      hold(COST - 1),
    );
    expect(broke.slips).toBe(0);
    // It doesn't even try: a refused special would come out as a punch at thin air.
    expect(broke.punches).toBe(0);

    const justEnough = watchTeacher(
      scene([dummy(0, 800), foe(1000, "ri-teacher", 1000)], 1),
      400,
      hold(COST),
    );
    expect(justEnough.slips).toBeGreaterThanOrEqual(2);
  });

  it("in a long fight every slip obeys the rules, and it still throws its heavy punch up close", () => {
    for (const seed of [1, 2, 3]) {
      const s = scene([dummy(0, 300, 80), foe(1000, "ri-teacher", 1100, 130)], seed);
      const w = watchTeacher(s, 3600);
      expect(w.slips).toBeGreaterThanOrEqual(2);
      expect(w.punches).toBeGreaterThanOrEqual(5);
    }
  });
});

// ---------------------------------------------------------------------------

describe("enemy brain: crowds", () => {
  /** One punching bag in the middle, enemies all round it. */
  function crowdScene(seed: number, kinds: string[]): GameState {
    const spots: [number, number][] = [
      [1000, 40],
      [200, 160],
      [1000, 160],
      [200, 40],
      [1050, 100],
      [150, 100],
    ];
    return scene(
      [dummy(0, 600), ...kinds.map((k, i) => foe(1000 + i, k, spots[i][0], spots[i][1]))],
      seed,
    );
  }

  it("no more than maxAttackersPerPlayer enemies attack one player at once", () => {
    for (const seed of [1, 2, 3]) {
      const s = crowdScene(seed, Array(5).fill("ri-student"));
      let most = 0;
      let swings = 0;
      for (let i = 0; i < 3000; i++) {
        heal(s);
        const before = snapshot(s);
        tick(s);
        const attacking = enemies(s).filter((e) => isAttack(s, e));
        most = Math.max(most, attacking.length);
        expect(attacking.length).toBeLessThanOrEqual(AI_DEFAULT_MAX_ATTACKERS);
        for (const e of attacking) {
          // Only the holders of an attack slot ever swing.
          expect(e.ai!.slot).toBeLessThan(AI_DEFAULT_MAX_ATTACKERS);
          const was = before.get(e.id)!;
          if (was.state === e.state) continue;
          swings++;
          // Every swing starts facing the player, even for the enemy whose
          // spot is on the far side and who walks past the player to reach it.
          const gap = before.get(0)!.x - was.x;
          if (Math.abs(gap) >= 1) expect(e.facing, `enemy ${e.id}, tick ${s.tick}`).toBe(Math.sign(gap));
        }
        // Slots are never shared.
        const slots = enemies(s).map((e) => e.ai!.slot);
        expect(new Set(slots).size).toBe(slots.length);
      }
      expect(most).toBe(AI_DEFAULT_MAX_ATTACKERS); // the cap is really reached
      expect(swings).toBeGreaterThan(40);
    }
  });

  it("the second attacker walks round the player to the far side; it never stops on top of the first", () => {
    // Both appear on the right, like most of the level's enemies.
    const s = scene(
      [dummy(0, 600), foe(1000, "ri-student", 900, 100), foe(1001, "ri-student", 960, 100)],
      1,
    );
    const p = byId(s, 0);
    const [a, b] = enemies(s);
    const swingSides = new Map<number, Set<number>>([
      [1000, new Set()],
      [1001, new Set()],
    ]);
    let closestPass = Infinity;
    for (let i = 0; i < 2400; i++) {
      heal(s);
      p.x = 600; // pinned, so sides don't change under them
      p.depth = 100;
      p.vx = 0;
      const before = snapshot(s);
      tick(s);
      for (const e of [a, b]) {
        if (isAttack(s, e) && before.get(e.id)!.state !== e.state) {
          swingSides.get(e.id)!.add(Math.sign(e.x - p.x));
        }
        // Passing the player's body, it is up or down the field, not inside it.
        if (Math.abs(e.x - p.x) < 22) closestPass = Math.min(closestPass, Math.abs(e.depth - p.depth));
      }
      // Whenever one of them is swinging, the other is not standing in it.
      if (isAttack(s, a) || isAttack(s, b)) {
        const apart = Math.abs(a.x - b.x) >= 24 || Math.abs(a.depth - b.depth) >= 10;
        expect(apart, `stacked on tick ${s.tick}`).toBe(true);
      }
    }
    expect([...swingSides.get(1000)!]).toEqual([1]); // first: always from the right
    expect([...swingSides.get(1001)!]).toEqual([-1]); // second: always from behind
    expect(closestPass).toBeGreaterThanOrEqual(20);
    expect(closestPass).toBeLessThan(Infinity); // it did pass
  });

  it("the rest hover 120 to 160 away and take over when an attacker goes down", () => {
    const s = crowdScene(1, Array(5).fill("ri-student"));
    const p = byId(s, 0);
    // The player can't be hit here, so nobody moves it and the crowd settles.
    for (let i = 0; i < 600; i++) {
      p.invulnTicks = 99;
      tick(s);
    }
    const hoverers = enemies(s).filter((e) => e.ai!.slot >= AI_DEFAULT_MAX_ATTACKERS);
    expect(hoverers).toHaveLength(3);
    for (const h of hoverers) {
      expect(h.ai!.plan).toBe("hover");
      const gap = Math.abs(h.x - p.x);
      expect(gap).toBeGreaterThanOrEqual(115);
      expect(gap).toBeLessThanOrEqual(165);
    }
    // An attacker is knocked out: within a second a hoverer has its slot.
    const attacker = enemies(s).find((e) => e.ai!.slot === 0)!;
    attacker.health = 0;
    attacker.alive = false;
    for (let i = 0; i < 60; i++) {
      p.invulnTicks = 99;
      tick(s);
    }
    const living = enemies(s).filter((e) => e.alive);
    expect(living.filter((e) => e.ai!.slot < AI_DEFAULT_MAX_ATTACKERS)).toHaveLength(2);
    expect(living.filter((e) => e.ai!.slot >= AI_DEFAULT_MAX_ATTACKERS)).toHaveLength(2);
  });

  it("in story mode the cap holds per player with a full room", () => {
    const cap = getStage("level-1-1").maxAttackersPerPlayer;
    const s = createStageState(
      "level-1-1",
      Array.from({ length: 8 }, (_, i) => ({ id: i, characterId: "brawler" })),
      4,
    );
    let swings = 0;
    for (let i = 0; i < 2400; i++) {
      heal(s);
      const before = snapshot(s);
      tick(s);
      const perTarget = new Map<number, number>();
      for (const e of enemies(s)) {
        if (!isAttack(s, e)) continue;
        perTarget.set(e.ai!.targetId!, (perTarget.get(e.ai!.targetId!) ?? 0) + 1);
        if (before.get(e.id)?.state !== e.state) swings++;
      }
      for (const n of perTarget.values()) expect(n).toBeLessThanOrEqual(cap);
    }
    expect(swings).toBeGreaterThan(40);
    expect(enemies(s).filter((e) => e.alive)).toHaveLength(8); // the alive cap, all thinking
  });

  it("enemies don't end up standing on the same spot", () => {
    // Worst case: every enemy appears on the SAME point, and the two players
    // stand on top of each other, so plain 'walk to the player' would stack
    // all six.
    const s = scene(
      [
        dummy(0, 600, 98),
        dummy(1, 600, 102),
        ...[0, 1, 2].map((i) => foe(1000 + i, "ri-student", 1000, 40)),
        ...[3, 4, 5].map((i) => foe(1000 + i, "ri-student", 1000, 160)),
      ],
      1,
    );
    for (let i = 0; i < 900; i++) {
      for (const p of players(s)) p.invulnTicks = 99; // nobody gets moved
      tick(s);
    }
    const es = enemies(s);
    // Both players have enemies on them, so the two groups' spots do collide.
    expect(new Set(es.map((e) => e.ai!.targetId)).size).toBe(2);
    for (const e of es) expect(e.state).toBe("idle"); // everyone has arrived
    for (let i = 0; i < es.length; i++) {
      for (let j = i + 1; j < es.length; j++) {
        const apart =
          Math.abs(es[i].x - es[j].x) >= 20 || Math.abs(es[i].depth - es[j].depth) >= 10;
        expect(apart, `${es[i].id} and ${es[j].id} share a spot`).toBe(true);
      }
    }
  });

  it("in real fights no two enemies stand overlapped for more than a moment", () => {
    for (const [bots, seed] of [
      [1, 1],
      [2, 2],
      [4, 3],
    ]) {
      let streak = new Map<string, number>();
      let longest = 0;
      runBots(bots, seed, {
        onTick: (s) => {
          const es = enemies(s).filter((e) => e.alive);
          const next = new Map<string, number>();
          const standing = (f: Fighter) => f.state === "idle" || f.state === "block";
          for (let i = 0; i < es.length; i++) {
            for (let j = i + 1; j < es.length; j++) {
              const a = es[i];
              const b = es[j];
              if (
                standing(a) &&
                standing(b) &&
                Math.abs(a.x - b.x) < 10 &&
                Math.abs(a.depth - b.depth) < 6
              ) {
                const k = `${a.id}:${b.id}`;
                next.set(k, (streak.get(k) ?? 0) + 1);
                longest = Math.max(longest, next.get(k)!);
              }
            }
          }
          streak = next;
        },
      });
      // An enemy holding a block (up to 40 ticks) can't step aside, so allow
      // for that; anything longer would be two enemies parked on one spot.
      expect(longest).toBeLessThanOrEqual(45);
    }
  });

  it("nobody swings at a knocked-down or blinking target", () => {
    // A teacher (its heavy punch knocks down) and three students on one player.
    let knockdowns = 0;
    let swings = 0;
    let blinkTicks = 0;
    for (const seed of [1, 2, 3, 4]) {
      const s = crowdScene(seed, ["ri-teacher", "ri-student", "ri-student", "ri-student"]);
      const p = byId(s, 0);
      for (let i = 0; i < 3000; i++) {
        heal(s);
        const before = snapshot(s);
        tick(s);
        const pb = before.get(0)!;
        if (p.state === "knockdown" && pb.state !== "knockdown") knockdowns++;
        if (p.invulnTicks > 0) blinkTicks++;
        // What the brains saw this tick: the player as it was, one tick older.
        const unhittable = pb.state === "knockdown" || pb.invulnTicks > 1;
        for (const e of enemies(s)) {
          const started = isAttack(s, e) && before.get(e.id)!.state !== e.state;
          if (!started) continue;
          swings++;
          expect(unhittable, `enemy ${e.id} swung on tick ${s.tick}`).toBe(false);
        }
        if (unhittable) {
          for (const e of enemies(s)) {
            if (e.alive && e.hitstop === 0 && before.get(e.id)!.hitstop === 0) {
              expect(e.prevInput.punch).toBe(false);
            }
          }
        }
      }
    }
    expect(knockdowns).toBeGreaterThan(20);
    expect(blinkTicks).toBeGreaterThan(600);
    expect(swings).toBeGreaterThan(100);
  });

  it("attackers step back while their target is down, then come in again", () => {
    const s = crowdScene(2, ["ri-student", "ri-student"]);
    const p = byId(s, 0);
    for (let i = 0; i < 400; i++) {
      p.invulnTicks = 99;
      tick(s);
    }
    for (const e of enemies(s)) {
      expect(e.ai!.plan).toBe("hover");
      expect(Math.abs(e.x - p.x)).toBeGreaterThan(100);
    }
    p.invulnTicks = 0;
    let hit = false;
    for (let i = 0; i < 400 && !hit; i++) {
      tick(s);
      hit = p.health < p.maxHealth;
    }
    expect(hit).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("enemy brain: whole level", () => {
  it("two full runs with the same seed are identical, tick for tick", () => {
    for (const [bots, seed] of [
      [1, 42],
      [2, 9],
    ]) {
      const trail: string[] = [];
      const a = runBots(bots, seed, {
        onTick: (s) => {
          if (s.tick % 200 === 0) trail.push(fingerprint(s));
        },
      });
      let i = 0;
      const b = runBots(bots, seed, {
        onTick: (s) => {
          if (s.tick % 200 === 0) expect(fingerprint(s)).toBe(trail[i++]);
        },
      });
      expect(i).toBe(trail.length);
      expect(a.report.won).toBe(true);
      expect(b.state.tick).toBe(a.state.tick);
      expect(fingerprint(b.state)).toBe(fingerprint(a.state));
    }
    // A different seed really gives a different fight (the dice matter).
    expect(fingerprint(runBots(1, 43).state)).not.toBe(fingerprint(runBots(1, 42).state));
  });

  it("an idle player ends in failed, and the wave restarts with everyone back", () => {
    const s = createStageState("level-1-1", [{ id: 0, characterId: "brawler" }], 5);
    let failedAt = -1;
    for (let i = 0; i < 60 * 60 * 3 && failedAt < 0; i++) {
      tick(s);
      if (s.stage!.phase === "failed") failedAt = s.tick;
    }
    expect(failedAt).toBeGreaterThan(0);
    expect(s.stage!.waveIndex).toBe(0);
    expect(byId(s, 0).alive).toBe(false);
    const oldIds = enemies(s).map((e) => e.id);
    expect(oldIds).toHaveLength(2); // nobody laid a finger on them
    // With no one left to fight, the enemies press nothing (a swing already
    // in the air plays out) and stand there.
    for (let i = 0; i < 179; i++) {
      tick(s);
      for (const e of enemies(s)) {
        expect(e.prevInput.punch || e.prevInput.block).toBe(false);
        if (i > 60) {
          expect(e.ai!.plan).toBe("idle");
          expect(e.state).toBe("idle");
          expect(e.prevInput).toEqual(emptyPad());
        }
      }
    }
    expect(s.stage!.phase).toBe("failed");
    tick(s);
    expect(s.stage!.phase).toBe("fight");
    expect(s.stage!.waveIndex).toBe(0);
    const p = byId(s, 0);
    expect(p.alive).toBe(true);
    expect(p.health).toBe(p.maxHealth);
    const fresh = enemies(s);
    expect(fresh).toHaveLength(2);
    for (const e of fresh) {
      expect(oldIds).not.toContain(e.id);
      expect(e.health).toBe(e.maxHealth);
      expect(e.ai).toMatchObject({ plan: "idle", slot: -1 });
    }
    // And the new wave comes for the player again.
    for (let i = 0; i < 900 && p.health === p.maxHealth; i++) tick(s);
    expect(p.health).toBeLessThan(p.maxHealth);
    console.log(`idle player: LEVEL FAILED after ${(failedAt / 60).toFixed(1)} s (seed 5)`);
  });

  it("the bot clears the level, alone and with a second bot (report printed)", () => {
    const lines: string[] = [];
    for (const bots of [1, 2]) {
      for (const seed of [1, 2, 3]) {
        const { report, state } = runBots(bots, seed);
        lines.push(formatReport(report));
        expect(report.won).toBe(true);
        expect(report.wavesCleared).toBe(4);
        expect(state.stage!.nextEnemyId).toBe(1000 + 11 + (bots - 1) * 4);
        expect(enemies(state).filter((e) => e.alive)).toHaveLength(0);
        // The enemies fought back: every run costs the bots some health.
        expect(report.healthLost.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
      }
    }
    for (const blocks of [true]) {
      for (const bots of [1, 2]) lines.push(formatReport(runBots(bots, 1, { blocks }).report));
    }
    console.log(["BOT REPORT (level-1-1)", ...lines].join("\n"));
  });
});

describe("enemy brain: bugs found in task S6", () => {
  it("an enemy standing on top of its target doesn't flip sides when the target wobbles 2 px", () => {
    // S6 found a level that never ended: the teacher stood 1 px from the
    // player at the screen wall, the bot player wobbled left/right every
    // tick, and each tick the teacher picked the other side to fight from
    // (the side it happened to be on), so it walked left, right, left...
    // forever, never facing the player long enough to swing.
    const walkKey = (offset: number, facing: 1 | -1) => {
      // (No attacks or blocks: this is only about where it walks.)
      const chars = withBrain("ri-teacher", { attackChance: 0, blockChance: 0, reactBlockChance: 0 });
      const s = scene([dummy(0, 800, 100), foe(1000, "test-enemy", 800 + offset, 100, facing)], 3, chars);
      const t = think(s, byId(s, 1000));
      return t.input.left ? "left" : t.input.right ? "right" : "none";
    };
    for (const facing of [1, -1] as const) {
      expect(walkKey(-1, facing), `facing ${facing}`).toBe(walkKey(1, facing));
    }
    // A clear gap still means "fight from the side you are on".
    expect(walkKey(-30, 1)).toBe("left");
    expect(walkKey(30, -1)).toBe("right");
  });

  it("back-to-back blocks never merge into one longer than AI_BLOCK_TICKS_MAX, even deciding every tick", () => {
    for (const thinkTicks of [1, 7, 20, 21]) {
      const chars = withBrain("ri-student", { attackChance: 0, blockChance: 100, thinkTicks });
      const s = scene([dummy(0, 300), foe(1000, "test-enemy", 352)], 9, chars);
      const e = byId(s, 1000);
      let run = 0;
      let longest = 0;
      for (let i = 0; i < 1200; i++) {
        tick(s);
        run = e.state === "block" ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      expect(longest, `thinkTicks ${thinkTicks}`).toBeLessThanOrEqual(AI_BLOCK_TICKS_MAX);
      expect(longest, `thinkTicks ${thinkTicks}`).toBeGreaterThanOrEqual(AI_BLOCK_TICKS_MIN);
    }
  });
});
