/**
 * Task S2 (TASKS.md, LEVEL-1-1.md "Engine additions" 2-4 and "Enemy roster"):
 * teams, per-fighter max health, and the three RI enemy data files.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import {
  ALL_CHARACTERS,
  CHARACTERS,
  CHARACTER_LIST,
  ENEMIES,
  MAX_HEALTH,
  createGameState,
  step,
  type CharacterDef,
  type GameState,
  type InputMap,
  type InputState,
  type SpawnConfig,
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

type Pad = Partial<InputState>;

/** Advance one tick; P0 gets `p0`, everyone else presses nothing. */
function tick(s: GameState, p0: Pad = {}): void {
  const map: InputMap = {};
  for (const f of s.fighters) map[f.id] = emptyIn();
  map[s.fighters[0].id] = { ...emptyIn(), ...p0 };
  step(s, map);
}

function idle(s: GameState, n: number): void {
  for (let i = 0; i < n; i++) tick(s);
}

type Spawn = Omit<SpawnConfig, "facing"> & { facing?: 1 | -1 };

/** P0 at x=400 facing right; the others face it. */
function scene(attacker: Spawn, others: Spawn[]): GameState {
  const spawns: SpawnConfig[] = [
    { facing: 1, ...attacker },
    ...others.map((o) => ({ facing: -1 as const, ...o })),
  ];
  return createGameState(ALL_CHARACTERS, spawns, 7);
}

/** P0 throws one punch1 and the whole swing plays out. */
function punchOnce(s: GameState): void {
  tick(s, { punch: true });
  idle(s, 60);
}

function healthLost(s: GameState, i: number): number {
  return s.fighters[i].maxHealth - s.fighters[i].health;
}

describe("teams: who can hit whom", () => {
  it("same team (>= 0) can't hit each other", () => {
    const s = scene({ id: 0, characterId: "brawler", x: 400, depth: 100, team: 0 }, [
      { id: 1, characterId: "brawler", x: 450, depth: 100, team: 0 },
    ]);
    punchOnce(s);
    expect(healthLost(s, 1)).toBe(0);
    expect(s.fighters[1].state).toBe("idle");
  });

  it("different teams can hit each other", () => {
    const s = scene({ id: 0, characterId: "brawler", x: 400, depth: 100, team: 0 }, [
      { id: 1, characterId: "brawler", x: 450, depth: 100, team: 1 },
    ]);
    punchOnce(s);
    expect(healthLost(s, 1)).toBe(6);
  });

  it("team -1 is the default and everyone hits everyone, as before", () => {
    const s = scene({ id: 0, characterId: "brawler", x: 400, depth: 100 }, [
      { id: 1, characterId: "brawler", x: 450, depth: 100 },
    ]);
    expect(s.fighters.map((f) => f.team)).toEqual([-1, -1]);
    punchOnce(s);
    expect(healthLost(s, 1)).toBe(6);

    // Two no-team fighters are not "the same team".
    const both = scene({ id: 0, characterId: "brawler", x: 400, depth: 100, team: -1 }, [
      { id: 1, characterId: "brawler", x: 450, depth: 100, team: -1 },
    ]);
    punchOnce(both);
    expect(healthLost(both, 1)).toBe(6);
  });

  it("a team-less fighter and a team fighter can hit each other", () => {
    const s = scene({ id: 0, characterId: "brawler", x: 400, depth: 100, team: 0 }, [
      { id: 1, characterId: "brawler", x: 450, depth: 100 },
    ]);
    punchOnce(s);
    expect(healthLost(s, 1)).toBe(6);
  });

  it("one swing into a crowd skips the teammate and hits the enemy", () => {
    const s = scene({ id: 0, characterId: "brawler", x: 400, depth: 100, team: 0 }, [
      { id: 1, characterId: "brawler", x: 450, depth: 98, team: 0 },
      { id: 1000, characterId: "ri-student", x: 450, depth: 102, team: 1 },
    ]);
    punchOnce(s);
    expect(healthLost(s, 1)).toBe(0);
    expect(healthLost(s, 2)).toBe(6);
  });

  it("enemies can't hurt each other but do hurt players", () => {
    const s = scene({ id: 1000, characterId: "ri-student", x: 400, depth: 100, team: 1 }, [
      { id: 1001, characterId: "ri-student", x: 450, depth: 98, team: 1 },
      { id: 0, characterId: "brawler", x: 450, depth: 102, team: 0 },
    ]);
    punchOnce(s);
    expect(healthLost(s, 1)).toBe(0);
    expect(healthLost(s, 2)).toBe(6);
  });
});

describe("maxHealth on the fighter", () => {
  it("defaults to the character's max health (or MAX_HEALTH)", () => {
    const s = scene({ id: 0, characterId: "brawler", x: 400, depth: 100 }, [
      { id: 1000, characterId: "ri-teacher", x: 600, depth: 100 },
    ]);
    expect(s.fighters[0].maxHealth).toBe(MAX_HEALTH);
    expect(s.fighters[0].health).toBe(MAX_HEALTH);
    expect(s.fighters[1].maxHealth).toBe(400);
    expect(s.fighters[1].health).toBe(400);
  });

  it("healthScale multiplies it (teacher with 2 players = 600)", () => {
    const s = scene({ id: 0, characterId: "brawler", x: 400, depth: 100 }, [
      { id: 1000, characterId: "ri-teacher", x: 600, depth: 100, healthScale: 1.5 },
    ]);
    expect(s.fighters[1].maxHealth).toBe(600);
    expect(s.fighters[1].health).toBe(600);
  });
});

describe("enemy registry", () => {
  const ids = ["ri-student", "ri-prefect", "ri-teacher"];

  it("enemies are not playable: not in CHARACTERS or CHARACTER_LIST", () => {
    expect(CHARACTER_LIST).toHaveLength(11);
    for (const id of ids) {
      expect(CHARACTERS[id]).toBeUndefined();
      expect(CHARACTER_LIST.some((c) => c.id === id)).toBe(false);
    }
    for (const c of CHARACTER_LIST) expect(c.ai).toBeUndefined();
  });

  it("ENEMIES has the three; ALL_CHARACTERS has bros + enemies", () => {
    expect(Object.keys(ENEMIES).sort()).toEqual([...ids].sort());
    expect(Object.keys(ALL_CHARACTERS)).toHaveLength(14);
    for (const id of ids) expect(ALL_CHARACTERS[id]).toBe(ENEMIES[id]);
  });

  it("each enemy has its look (sheets or placeholder colour) and an ai block", () => {
    const colours: Record<string, string> = {
      "ri-student": "#f0f0f0",
      "ri-prefect": "#f0d0d0",
      "ri-teacher": "#2f5d3a",
    };
    // Students and prefects: boy sheet + girl variant; the teacher one sheet
    // (LEVEL-1-1.md "Enemy sprites as built").
    const sheets: Record<string, string[]> = {
      "ri-student": ["/sprites/ri-student-row-sheet.png", "/sprites/ri-student-girl-row-sheet.png"],
      "ri-prefect": ["/sprites/ri-prefect-row-sheet.png", "/sprites/ri-prefect-girl-row-sheet.png"],
      "ri-teacher": ["/sprites/ri-teacher-row-sheet.png"],
    };
    for (const id of ids) {
      const c = ENEMIES[id];
      const want = sheets[id];
      expect(c.spriteSheet).toBe(want[0] ?? null);
      expect(c.spriteVariants ?? []).toEqual(want.slice(1));
      for (const path of want) expect(existsSync(join("public", path))).toBe(true);
      expect(c.placeholderColor).toBe(colours[id]);
      expect(c.ai).toBeDefined();
    }
    expect(ENEMIES["ri-teacher"].ai?.specialRangeX).toEqual([150, 260]);
    expect(ENEMIES["ri-student"].ai?.specialRangeX).toBeUndefined();
  });

  it("every frame a state names exists, and enemies never jump", () => {
    for (const c of Object.values(ENEMIES)) {
      const frameIds = new Set(c.frames.map((f) => f.id));
      for (const st of Object.values(c.states)) {
        for (const fid of st.frames) expect(frameIds.has(fid), `${c.id}:${fid}`).toBe(true);
      }
      expect(c.states.jump).toBeUndefined();
      expect(c.states.doubleJumpDash).toBeUndefined();
      const s = scene({ id: 1000, characterId: c.id, x: 400, depth: 100 }, []);
      tick(s, { jump: true });
      idle(s, 5);
      expect(s.fighters[0].height).toBe(0);
    }
  });
});

// --- the "Enemy roster" table ----------------------------------------------

const ROSTER: Record<
  string,
  { health: number; walk: [number, number]; run: number | null; damage: number[]; windUp: number }
> = {
  "ri-student": { health: 80, walk: [2.2, 1.6], run: null, damage: [6, 7], windUp: 10 },
  "ri-prefect": { health: 160, walk: [2.6, 1.8], run: 4.2, damage: [6, 7, 12], windUp: 7 },
  "ri-teacher": { health: 400, walk: [1.9, 1.4], run: null, damage: [14], windUp: 16 },
};

/** Sum of frame durations before the state's first hitbox frame. */
function windUpOf(c: CharacterDef, state: string): number {
  let t = 0;
  for (const fid of c.states[state].frames) {
    const f = c.frames.find((x) => x.id === fid)!;
    if (f.hitboxes?.length) return t;
    t += f.durationTicks;
  }
  throw new Error(`${c.id}.${state} has no hitbox`);
}

/** Sum of frame durations after the state's last hitbox frame. */
function recoveryOf(c: CharacterDef, state: string): number {
  const frames = c.states[state].frames.map((fid) => c.frames.find((x) => x.id === fid)!);
  let last = -1;
  frames.forEach((f, i) => {
    if (f.hitboxes?.length) last = i;
  });
  return frames.slice(last + 1).reduce((n, f) => n + f.durationTicks, 0);
}

/** Ticks from pressing punch until a brawler standing 50 away loses health. */
function ticksToFirstHit(characterId: string): number {
  const s = scene({ id: 0, characterId, x: 400, depth: 100 }, [
    { id: 1, characterId: "brawler", x: 450, depth: 100 },
  ]);
  tick(s, { punch: true });
  for (let t = 1; t <= 60; t++) {
    if (s.fighters[1].health < s.fighters[1].maxHealth) return t;
    tick(s);
  }
  throw new Error(`${characterId} never hit`);
}

/** Damage of each hit of the punch chain, pressing punch again on each hit. */
function chainDamage(characterId: string, hits: number): number[] {
  const s = scene({ id: 0, characterId, x: 400, depth: 100 }, [
    { id: 1, characterId: "brawler", x: 450, depth: 100 },
  ]);
  const out: number[] = [];
  let last = s.fighters[1].health;
  let pressed = false;
  tick(s, { punch: true });
  for (let t = 0; t < 200 && out.length < hits; t++) {
    const hp = s.fighters[1].health;
    if (hp < last) {
      out.push(last - hp);
      last = hp;
      pressed = false;
    }
    // Press again a few ticks after each hit (inside the cancel window).
    const press = !pressed && out.length > 0 && out.length < hits && s.fighters[0].hitstop === 0;
    if (press) pressed = true;
    tick(s, press ? { punch: true } : {});
  }
  return out;
}

describe("enemy numbers match LEVEL-1-1.md", () => {
  const broLead = ticksToFirstHit("brawler") - windUpOf(CHARACTERS.brawler, "punch1");

  for (const [id, row] of Object.entries(ROSTER)) {
    it(`${id}: health, speed, wind-up, damage`, () => {
      const c = ENEMIES[id];
      expect(c.maxHealth).toBe(row.health);
      expect(c.walkSpeedX).toBe(row.walk[0]);
      expect(c.walkSpeedDepth).toBe(row.walk[1]);
      if (row.run === null) {
        expect(c.states.run).toBeUndefined();
        expect(c.runSpeedX).toBe(row.walk[0]); // a double-tap is just a walk
      } else {
        expect(c.runSpeedX).toBe(row.run);
      }
      // Every punch of the chain winds up for the table's ticks.
      const chain = c.combos!.punch;
      expect(chain).toHaveLength(row.damage.length);
      for (const st of chain) expect(windUpOf(c, st), st).toBe(row.windUp);
      // And it really plays that way in the sim (same lead as a bro).
      expect(ticksToFirstHit(id) - broLead).toBe(row.windUp);
      expect(chainDamage(id, row.damage.length)).toEqual(row.damage);
    });
  }

  it("recovery after the last hit: student 14, prefect = bro, teacher 30", () => {
    expect(recoveryOf(ENEMIES["ri-student"], "punch2")).toBe(14);
    expect(recoveryOf(ENEMIES["ri-prefect"], "punch3")).toBe(
      recoveryOf(CHARACTERS.brawler, "punch3"),
    );
    expect(recoveryOf(ENEMIES["ri-teacher"], "punch1")).toBe(30);
  });

  it("teacher's heavy punch knocks down", () => {
    const s = scene({ id: 0, characterId: "ri-teacher", x: 400, depth: 100 }, [
      { id: 1, characterId: "brawler", x: 450, depth: 100 },
    ]);
    tick(s, { punch: true });
    for (let t = 0; t < 30 && s.fighters[1].state !== "knockdown"; t++) tick(s);
    expect(s.fighters[1].state).toBe("knockdown");
    expect(healthLost(s, 1)).toBe(14);
  });
});

describe("teacher's Detention Slip", () => {
  const teacher = ENEMIES["ri-teacher"];
  const slip = teacher.specials.find((sp) => sp.name === "Detention Slip")!;

  /** Teacher at 400 facing right, brawlers 60 and 200 in front. */
  function classroom(mp = 100): GameState {
    const s = scene({ id: 0, characterId: "ri-teacher", x: 400, depth: 100 }, [
      { id: 1, characterId: "brawler", x: 460, depth: 100 },
      { id: 2, characterId: "brawler", x: 600, depth: 100 },
    ]);
    s.fighters[0].mp = mp;
    return s;
  }

  /** block, then forward, then punch: each a fresh press (specials.test pattern). */
  function fireSlip(s: GameState): void {
    tick(s, { block: true });
    idle(s, 2);
    tick(s, { block: true, right: true });
    idle(s, 2);
    tick(s, { block: true, right: true, punch: true });
  }

  it("is block + forward + punch for 40 MP", () => {
    expect(slip.inputSequence).toEqual(["block", "forward", "punch"]);
    expect(slip.mpCost).toBe(40);
  });

  it("has at least 14 ticks wind-up and 30 recovery", () => {
    expect(windUpOf(teacher, slip.state)).toBeGreaterThanOrEqual(14);
    expect(recoveryOf(teacher, slip.state)).toBeGreaterThanOrEqual(30);
  });

  it("fires from its buttons, costs 40 MP, hits 200 away for 18 but not 60 away", () => {
    const s = classroom();
    fireSlip(s);
    expect(s.fighters[0].state).toBe(slip.state);
    expect(s.fighters[0].mp).toBe(60);
    idle(s, 80);
    expect(healthLost(s, 1)).toBe(0);
    expect(healthLost(s, 2)).toBe(18);
    expect(s.fighters[2].state).not.toBe("knockdown");
    expect(s.fighters[0].state).toBe("idle");
  });

  it("also fires when block + forward + punch are pressed on one tick", () => {
    const s = classroom();
    tick(s, { block: true, right: true, punch: true });
    expect(s.fighters[0].state).toBe(slip.state);
  });

  it("can't fire with less than 40 MP", () => {
    const s = classroom(39);
    fireSlip(s);
    expect(s.fighters[0].state).not.toBe(slip.state);
    idle(s, 80);
    expect(healthLost(s, 2)).toBe(0);
  });
});
