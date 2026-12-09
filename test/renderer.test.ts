import { describe, expect, it } from "vitest";
import {
  ENEMY_BAR_COLOR,
  GUARD_BAR_COLOR,
  Renderer,
  STAGE_WON_RETURN_TICKS,
  aiPlanLabel,
  cameraFor,
  SPRITE_FEET_Y,
} from "../src/render/renderer";
import {
  ARENA,
  CHARACTERS,
  ENEMY_TEAM,
  GUARD_MAX,
  PLAYER_TEAM,
  STAGE_RESTART_TICKS,
  centeredVersusSpawns,
  createGameState,
  createStageState,
  getStage,
  step,
  type GameState,
} from "../src/sim/index";

type Draw = { args: number[]; alpha: number };

/** Fake canvas that records sprite draws (the 9-argument drawImage form). */
function fakeCanvas(draws: Draw[]): HTMLCanvasElement {
  const stack: number[] = [];
  const ctx: Record<string, unknown> = {
    globalAlpha: 1,
    save: () => stack.push(ctx.globalAlpha as number),
    restore: () => (ctx.globalAlpha = stack.pop()),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    drawImage: (_img: unknown, ...args: number[]) =>
      draws.push({ args, alpha: ctx.globalAlpha as number }),
  };
  const proxy = new Proxy(ctx, {
    get: (target, key: string) => (key in target ? target[key] : () => {}),
  });
  return { getContext: () => proxy } as unknown as HTMLCanvasElement;
}

function drawFirstFighter(depth: number, invulnTicks = 0): Draw {
  const state = createGameState(
    CHARACTERS,
    centeredVersusSpawns([{ id: 1, characterId: "bin" }]),
    1,
  );
  Object.assign(state.fighters[0], { x: 300.4, depth, invulnTicks });
  const draws: Draw[] = [];
  const sheet = { complete: true, naturalWidth: 1 } as HTMLImageElement;
  new Renderer(fakeCanvas(draws)).render(state, {
    interp: new Map(),
    players: [],
    debug: false,
    spriteSheets: new Map([["bin", sheet]]),
  });
  return draws[0];
}

describe("renderer", () => {
  const depths = [ARENA.depthMin, 101.3, ARENA.depthMax];

  it("draws fighters at the same size, on whole pixels, feet on the floor", () => {
    for (const depth of depths) {
      const [, , srcW, srcH, dx, dy, dw, dh] = drawFirstFighter(depth).args;
      expect([dw, dh]).toEqual([srcW, srcH]);
      expect(Number.isInteger(dx) && Number.isInteger(dy)).toBe(true);
      expect(dy + SPRITE_FEET_Y).toBe(Math.round(360 + depth * 0.62));
    }
  });

  it("blinks while get-up invulnerable and is solid otherwise", () => {
    expect(drawFirstFighter(100, 0).alpha).toBe(1);
    const alphas = new Set<number>();
    for (let ticks = 30; ticks > 0; ticks--) alphas.add(drawFirstFighter(100, ticks).alpha);
    expect([...alphas].sort()).toEqual([0.25, 1]);
  });

  it("draws each fighter's guard bar at its current fill", () => {
    const fills: { color: string; w: number }[] = [];
    const ctx: Record<string, unknown> = {
      fillStyle: "",
      createLinearGradient: () => ({ addColorStop: () => {} }),
      fillRect: (_x: number, _y: number, w: number) => fills.push({ color: ctx.fillStyle as string, w }),
    };
    const proxy = new Proxy(ctx, {
      get: (target, key: string) => (key in target ? target[key] : () => {}),
      set: (target, key: string, value) => ((target[key] = value), true),
    });
    const canvas = { getContext: () => proxy } as unknown as HTMLCanvasElement;
    const state = createGameState(
      CHARACTERS,
      centeredVersusSpawns([
        { id: 1, characterId: "bin" },
        { id: 2, characterId: "brawler" },
      ]),
      1,
    );
    state.fighters[1].guard = GUARD_MAX / 4;
    new Renderer(canvas).render(state, { interp: new Map(), players: [], debug: false, spriteSheets: new Map() });
    const guard = fills.filter((f) => f.color === GUARD_BAR_COLOR).map((f) => f.w);
    expect(guard).toHaveLength(2);
    expect(guard[1] / guard[0]).toBeCloseTo(0.25, 5);
  });

});

// --- story mode (LEVEL-1-1.md "Screen") -------------------------------------

type Calls = {
  fillRects: { color: string; x: number; w: number }[];
  fills: string[];
  texts: string[];
};

/** Draw a state and record bar fills, body fills (by colour) and every text drawn. */
function drawAndRecord(state: GameState, debug = false): Calls {
  const calls: Calls = { fillRects: [], fills: [], texts: [] };
  const ctx: Record<string, unknown> = {
    fillStyle: "",
    globalAlpha: 1,
    createLinearGradient: () => ({ addColorStop: () => {} }),
    fillRect: (x: number, _y: number, w: number) =>
      calls.fillRects.push({ color: ctx.fillStyle as string, x, w }),
    fill: () => calls.fills.push(ctx.fillStyle as string),
    fillText: (text: string) => calls.texts.push(text),
  };
  const proxy = new Proxy(ctx, {
    get: (target, key: string) => (key in target ? target[key] : () => {}),
    set: (target, key: string, value) => ((target[key] = value), true),
  });
  const canvas = { getContext: () => proxy } as unknown as HTMLCanvasElement;
  new Renderer(canvas).render(state, {
    interp: new Map(),
    players: [{ id: 0, label: "P1", color: "#e85d5d" }],
    debug,
    spriteSheets: new Map(),
  });
  return calls;
}

/** A solo story run stepped (no inputs) until wave 1's students have spawned. */
function storyWithEnemies(players = 1): GameState {
  const state = createStageState(
    "level-1-1",
    Array.from({ length: players }, (_, i) => ({ id: i, characterId: "bin" })),
    1,
  );
  for (let i = 0; i < getStage("level-1-1").introTicks + 1; i++) step(state, {});
  return state;
}

describe("renderer: story mode", () => {
  it("shows a bar for players only, not for enemies", () => {
    const state = storyWithEnemies();
    expect(state.fighters.filter((f) => f.team === ENEMY_TEAM).length).toBeGreaterThan(0);
    // One guard bar = one HUD panel = the one player.
    const guard = drawAndRecord(state).fillRects.filter((f) => f.color === GUARD_BAR_COLOR);
    expect(guard).toHaveLength(1);
  });

  it("labels a knocked-out player KO, and a living one with a number", () => {
    const state = storyWithEnemies();
    expect(drawAndRecord(state).texts).not.toContain("KO");
    const player = state.fighters.find((f) => f.team === PLAYER_TEAM)!;
    player.health = 0;
    player.alive = false;
    expect(drawAndRecord(state).texts).toContain("KO");
  });

  it("draws each living enemy's health bar at its fill, and none for the dead", () => {
    const state = storyWithEnemies();
    const enemies = state.fighters.filter((f) => f.team === ENEMY_TEAM);
    const bars = () => drawAndRecord(state).fillRects.filter((f) => f.color === ENEMY_BAR_COLOR);
    expect(bars()).toHaveLength(enemies.length);

    const full = bars()[0].w;
    enemies[0].health = enemies[0].maxHealth / 2;
    const widths = bars().map((b) => b.w).sort((a, b) => a - b);
    expect(widths[0] / widths[1]).toBeCloseTo(0.5, 5);
    expect(widths[1]).toBe(full);

    enemies[0].alive = false;
    expect(bars()).toHaveLength(enemies.length - 1);
  });

  it("paints placeholder enemies in their character's colour", () => {
    const state = storyWithEnemies();
    expect(drawAndRecord(state).fills).toContain("#f0f0f0");
  });

  it("shows the right banner for each stage phase", () => {
    const state = createStageState("level-1-1", [{ id: 0, characterId: "bin" }], 1);
    const def = getStage("level-1-1");
    const texts = () => drawAndRecord(state).texts;

    expect(texts()).toContain(def.name); // intro

    const stage = state.stage!;
    stage.phase = "fight";
    expect(texts()).toContain(`Wave 1 / ${def.waves.length}`);
    expect(texts()).not.toContain("GO");

    stage.phase = "advance";
    stage.waveIndex = 1;
    stage.phaseTicks = 0; // blink "on"
    expect(texts()).toContain("GO");
    expect(texts()).toContain(`Wave 2 / ${def.waves.length}`);
    stage.phaseTicks = 20; // blink "off"
    expect(texts()).not.toContain("GO");

    stage.phase = "failed";
    stage.phaseTicks = 0;
    expect(texts()).toContain("LEVEL FAILED");
    expect(texts()).toContain(`again in ${Math.ceil(STAGE_RESTART_TICKS / 60)}`);

    stage.phase = "won";
    stage.phaseTicks = 0;
    expect(texts()).toContain("LEVEL CLEAR");
    expect(texts()).toContain(`back to the menu in ${Math.ceil(STAGE_WON_RETURN_TICKS / 60)}`);
  });

  it("draws no story banners or enemy bars in versus", () => {
    const state = createGameState(
      CHARACTERS,
      centeredVersusSpawns([
        { id: 1, characterId: "bin" },
        { id: 2, characterId: "brawler" },
      ]),
      1,
    );
    const calls = drawAndRecord(state, true);
    expect(calls.fillRects.filter((f) => f.color === ENEMY_BAR_COLOR)).toHaveLength(0);
    expect(calls.texts.some((t) => /LEVEL|Wave|GO|stage/.test(t))).toBe(false);
    // Both versus fighters still get a HUD panel.
    expect(calls.fillRects.filter((f) => f.color === GUARD_BAR_COLOR)).toHaveLength(2);
  });

  // Changed in S5: enemies have a brain now, so the label above a freshly
  // spawned enemy is its plan and target ("enter > 0") instead of "-".
  it("F1 overlay lists the stage numbers and shows each enemy's plan and target", () => {
    const state = storyWithEnemies();
    const texts = drawAndRecord(state, true).texts;
    expect(texts.some((t) => t.startsWith("stage level-1-1  phase fight"))).toBe(true);
    expect(texts.some((t) => t.startsWith("wave 1/4"))).toBe(true);
    expect(texts.some((t) => t.startsWith("enemies alive"))).toBe(true);
    expect(texts.filter((t) => t === "enter > 0")).toHaveLength(2);
    expect(aiPlanLabel(state.fighters[1])).toBe("enter > 0");
    // A player has no brain: no label.
    expect(aiPlanLabel(state.fighters[0])).toBe("-");
  });
});

describe("cameraFor", () => {
  it("follows stage.scrollX in story mode", () => {
    const state = storyWithEnemies();
    state.stage!.scrollX = 123;
    expect(cameraFor(state)).toBe(123);
  });

  it("still centres on all fighters in versus", () => {
    const state = createGameState(
      CHARACTERS,
      centeredVersusSpawns([
        { id: 1, characterId: "bin" },
        { id: 2, characterId: "brawler" },
      ]),
      1,
    );
    state.fighters[0].x = 1000;
    state.fighters[1].x = 1400;
    expect(cameraFor(state)).toBe(1200 - 480);
    state.fighters[0].x = state.fighters[1].x = ARENA.xMax;
    expect(cameraFor(state)).toBe(ARENA.xMax - 960);
  });
});
