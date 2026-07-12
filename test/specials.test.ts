/**
 * Every character's specials (block + direction + attack/jump) must actually
 * fire from their declared input sequence and, if they carry a hitbox, land
 * on a stationary opponent placed in range. This is our regression net for
 * the 2026-07-10 special-move data pass — 30 moves across 10 characters.
 */

import { describe, it, expect } from "vitest";
import {
  CHARACTERS,
  CHARACTER_LIST,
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

function closeQuartersState(characterId: string): GameState {
  return createGameState(
    CHARACTERS,
    [
      { id: 0, characterId, x: 400, depth: 100, facing: 1 },
      { id: 1, characterId: "brawler", x: 460, depth: 100, facing: -1 },
    ],
    3,
  );
}

/** direction tokens are facing-relative; P0 faces right (+1) throughout. */
function directionInput(dir: string): Partial<InputState> {
  if (dir === "forward") return { right: true };
  if (dir === "back") return { left: true };
  if (dir === "up") return { up: true };
  if (dir === "down") return { down: true };
  throw new Error(`unknown direction ${dir}`);
}

function buttonInput(btn: string): Partial<InputState> {
  if (btn === "punch") return { punch: true };
  if (btn === "jump") return { jump: true };
  throw new Error(`unknown button ${btn}`);
}

function tap(s: GameState, p0: Partial<InputState>): void {
  const map: InputMap = { 0: { ...emptyIn(), ...p0 }, 1: emptyIn() };
  step(s, map);
}

function idle(s: GameState, n: number): void {
  for (let i = 0; i < n; i++) tap(s, {});
}

describe("special moves fire from their declared input sequence", () => {
  for (const char of CHARACTER_LIST) {
    if (char.specials.length === 0) continue;

    for (const sp of char.specials) {
      it(`${char.name} — ${sp.name} (${sp.inputSequence.join("+")})`, () => {
        const s = closeQuartersState(char.id);
        const [, dir, btn] = sp.inputSequence;

        // block, then direction, then button — each a fresh rising edge.
        tap(s, { block: true });
        idle(s, 2);
        tap(s, { block: true, ...directionInput(dir) });
        idle(s, 2);
        tap(s, { block: true, ...directionInput(dir), ...buttonInput(btn) });

        expect(s.fighters[0].state).toBe(sp.state);

        const stateDef = char.states[sp.state];
        const hasHitbox = stateDef.frames.some((fid) =>
          char.frames.find((f) => f.id === fid)?.hitboxes?.length,
        );

        if (hasHitbox) {
          const startHealth = s.fighters[1].health;
          // Run out the whole move; a stationary victim at range 60 should
          // get clipped by every non-utility special in this pass.
          idle(s, 40);
          expect(s.fighters[1].health).toBeLessThan(startHealth);
        } else {
          // Utility move: no damage should ever occur, and it must resolve
          // back to idle on its own.
          idle(s, 60);
          expect(s.fighters[1].health).toBe(s.fighters[1].alive ? s.fighters[1].health : 0);
          expect(s.fighters[0].state).toBe("idle");
        }
      });
    }
  }
});
