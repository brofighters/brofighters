import { describe, expect, it } from "vitest";
import { GUARD_BAR_COLOR, Renderer, SPRITE_FEET_Y } from "../src/render/renderer";
import { ARENA, CHARACTERS, GUARD_MAX, centeredVersusSpawns, createGameState } from "../src/sim/index";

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
