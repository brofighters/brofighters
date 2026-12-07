import { describe, expect, it } from "vitest";
import {
  CHARACTERS,
  createGameState,
  step,
  type GameState,
  type InputState,
} from "../src/sim/index";

/**
 * Counter-hit (Lawyer's Objection!) and self-heal (Lewd's Hotfix,
 * Pope's Miracle Cure) mechanics. Both are data-driven StateDef features
 * exercised through real inputs, like the rest of the suite.
 */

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

const inp = (partial: Partial<InputState> = {}): InputState => ({ ...emptyIn(), ...partial });

const both = (zero: InputState = emptyIn(), one: InputState = emptyIn()): Record<number, InputState> => ({
  0: zero,
  1: one,
});

function idle(s: GameState, ticks: number, zero: InputState = emptyIn(), one: InputState = emptyIn()): void {
  for (let i = 0; i < ticks; i += 1) step(s, both(zero, one));
}

function tap(s: GameState, zero: InputState, one: InputState = emptyIn()): void {
  step(s, both(zero, one));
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

/** Fire Lawyer's Objection! (block+up+punch) through real inputs. */
function fireObjection(s: GameState): void {
  tap(s, inp({ block: true }));
  idle(s, 2);
  tap(s, inp({ block: true, up: true }));
  idle(s, 2);
  tap(s, inp({ block: true, up: true, punch: true }));
}

/** Fire Lewd's Hotfix (block+down+punch) through real inputs. */
function fireHotfix(s: GameState): void {
  tap(s, inp({ block: true }));
  idle(s, 2);
  tap(s, inp({ block: true, down: true }));
  idle(s, 2);
  tap(s, inp({ block: true, down: true, punch: true }));
}

/** Fire Pope's Miracle Cure (block+down+jump) through real inputs. */
function fireMiracleCure(s: GameState): void {
  tap(s, inp({ block: true }));
  idle(s, 2);
  tap(s, inp({ block: true, down: true }));
  idle(s, 2);
  tap(s, inp({ block: true, down: true, jump: true }));
}

describe("counter-hit (Lawyer's Objection!)", () => {
  it("absorbs the hit inside the window and punishes the attacker", () => {
    const s = closeQuartersState("lawyer-vd");
    fireObjection(s);
    expect(s.fighters[0].state).toBe("special3");

    // Brawler swings immediately; the jab lands inside the 14-tick window.
    tap(s, emptyIn(), inp({ punch: true }));
    idle(s, 15);

    // Counter holder took zero damage; attacker ate the 20-dmg punish.
    expect(s.fighters[0].health).toBe(500);
    expect(s.fighters[1].health).toBe(480);
    expect(s.fighters[1].state).toBe("hit");
    // Counter cancelled its own recovery.
    expect(s.fighters[0].state).toBe("idle");
  });

  it("does not punish after the window closes", () => {
    const s = closeQuartersState("lawyer-vd");
    fireObjection(s);
    // The 14-tick counter window expires while the long special commitment
    // still holds the fighter in the stance — a read that was too early.
    idle(s, 20);
    expect(s.fighters[0].state).toBe("special3");

    tap(s, emptyIn(), inp({ punch: true }));
    idle(s, 15);

    // Clean 6-dmg jab: counter is gone, damage flows normally.
    expect(s.fighters[0].health).toBe(494);
    expect(s.fighters[0].state).toBe("hit");
    expect(s.fighters[1].health).toBe(500);
  });

  it("punish can KO the attacker and end the round", () => {
    const s = closeQuartersState("lawyer-vd");
    s.fighters[1].health = 15;
    fireObjection(s);

    tap(s, emptyIn(), inp({ punch: true }));
    idle(s, 20);

    expect(s.fighters[1].alive).toBe(false);
    expect(s.phase).toBe("roundOver");
    expect(s.winnerId).toBe(0);
  });
});

describe("self-heal (Hotfix / Miracle Cure)", () => {
  it("Hotfix restores exactly once", () => {
    const s = closeQuartersState("lewd");
    s.fighters[0].health = 100;
    fireHotfix(s);
    expect(s.fighters[0].state).toBe("special3");

    // The special commits for its full ~50-tick animation before returning
    // to idle (slower-pace pass); the heal lands at frame 1 either way.
    idle(s, 60);

    // One heal of 50 — not per-tick, not twice.
    expect(s.fighters[0].health).toBe(150);
    expect(s.fighters[0].state).toBe("idle");
  });

  it("Miracle Cure heals 75 and never exceeds max health", () => {
    const s = closeQuartersState("pope-benedict-max");
    s.fighters[0].health = 490;
    fireMiracleCure(s);
    expect(s.fighters[0].state).toBe("special3");

    idle(s, 40);

    // 490 + 75 would be 565; the cap holds it at 500.
    expect(s.fighters[0].health).toBe(500);
  });
});

describe("determinism", () => {
  it("counter scenario replays identically", () => {
    const run = (): GameState => {
      const s = closeQuartersState("lawyer-vd");
      fireObjection(s);
      tap(s, emptyIn(), inp({ punch: true }));
      idle(s, 30);
      return s;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it("heal scenario replays identically", () => {
    const run = (): GameState => {
      const s = closeQuartersState("lewd");
      s.fighters[0].health = 100;
      fireHotfix(s);
      idle(s, 40);
      return s;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });
});