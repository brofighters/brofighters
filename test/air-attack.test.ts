import { describe, expect, it } from "vitest";
import {
  CHARACTERS,
  SPECIAL_FX_TICKS,
  createGameState,
  emptyInput,
  step,
  type GameState,
  type InputState,
} from "../src/sim/index";

const inp = (p: Partial<InputState> = {}): InputState => ({ ...emptyInput(), ...p });
const both = (z: InputState = emptyInput(), o: InputState = emptyInput()) => ({ 0: z, 1: o });
function idle(s: GameState, n: number) {
  for (let k = 0; k < n; k++) step(s, both());
}
function tap(s: GameState, z: InputState = emptyInput(), o: InputState = emptyInput()) {
  step(s, both(z, o));
}

/** Two brawlers 60px apart on the same depth, P0 facing right. */
function closeQuarters(a = "brawler", b = "brawler"): GameState {
  return createGameState(CHARACTERS, [
    { id: 0, characterId: a, x: 400, depth: 100, facing: 1 },
    { id: 1, characterId: b, x: 460, depth: 100, facing: -1 },
  ]);
}

describe("air attacks", () => {
  it("punch in a regular jump commits to airAttack", () => {
    const s = closeQuarters();
    tap(s, inp({ jump: true }));
    idle(s, 3);
    expect(s.fighters[0].state).toBe("jump");
    tap(s, inp({ punch: true }));
    expect(s.fighters[0].state).toBe("airAttack");
  });

  it("air attack hits a grounded opponent exactly once per swing", () => {
    const s = closeQuarters();
    tap(s, inp({ jump: true }));
    idle(s, 6);
    tap(s, inp({ punch: true }));
    expect(s.fighters[0].state).toBe("airAttack");

    idle(s, 15);
    // The 6-dmg air hit landed once.
    expect(s.fighters[1].health).toBe(494);
    expect(s.fighters[1].state).toBe("hit");

    // The same swing cannot hit the same victim twice.
    idle(s, 40);
    expect(s.fighters[1].health).toBe(494);
  });

  it("landing ends the air attack back to idle", () => {
    const s = closeQuarters();
    tap(s, inp({ jump: true }));
    idle(s, 6);
    tap(s, inp({ punch: true }));
    idle(s, 60);
    expect(s.fighters[0].state).toBe("idle");
    expect(s.fighters[0].height).toBe(0);
  });

  it("punch during a dash-jump still does doubleJumpAttack, not airAttack", () => {
    const s = closeQuarters();
    tap(s, inp({ jump: true })); // regular jump
    idle(s, 39); // land (~tick 38); the 6-tick double-jump window is open
    tap(s, inp({ jump: true })); // dash-jump
    expect(s.fighters[0].state).toBe("doubleJumpDash");
    idle(s, 2);
    tap(s, inp({ punch: true }));
    expect(s.fighters[0].state).toBe("doubleJumpAttack");
  });

  it("characters without an airAttack state keep ignoring air punch", () => {
    // Brawler minus its airAttack state: the engine must fall back to
    // ignoring the button in the air (the old A2 behaviour) — RI enemies
    // have no jump state at all, so this synthetic character is the only
    // way to reach the airborne-without-airAttack branch.
    const brawler = CHARACTERS.brawler;
    const states = Object.fromEntries(
      Object.entries(brawler.states).filter(([k]) => k !== "airAttack"),
    );
    const s = createGameState(
      { ...CHARACTERS, "no-air": { ...brawler, states } },
      [
        { id: 0, characterId: "no-air", x: 400, depth: 100, facing: 1 },
        { id: 1, characterId: "brawler", x: 460, depth: 100, facing: -1 },
      ],
    );
    tap(s, inp({ jump: true }));
    idle(s, 3);
    expect(s.fighters[0].state).toBe("jump");
    tap(s, inp({ punch: true }));
    expect(s.fighters[0].state).toBe("jump");
  });
});

describe("special-move FX stamps", () => {
  it("special activation stamps ticks + name, then counts down", () => {
    const s = closeQuarters();
    // Rising Fist (brawler): block, up, jump — tapped in strict order.
    tap(s, inp({ block: true }));
    idle(s, 2);
    tap(s, inp({ block: true, up: true }));
    idle(s, 2);
    tap(s, inp({ block: true, up: true, jump: true }));

    expect(s.fighters[0].state).toBe("special");
    expect(s.fighters[0].specialFxTicks).toBe(SPECIAL_FX_TICKS);
    expect(s.fighters[0].specialFxName).toBe("Rising Fist");

    idle(s, 10);
    expect(s.fighters[0].specialFxTicks).toBe(SPECIAL_FX_TICKS - 10);
  });

  it("normal punches stamp no FX", () => {
    const s = closeQuarters();
    tap(s, inp({ punch: true }));
    idle(s, 20);
    expect(s.fighters[0].specialFxTicks).toBe(0);
    expect(s.fighters[0].specialFxName).toBe("");
  });
});

describe("determinism", () => {
  it("air-attack scenario replays identically", () => {
    const run = (): GameState => {
      const s = closeQuarters();
      tap(s, inp({ jump: true }));
      idle(s, 6);
      tap(s, inp({ punch: true }));
      idle(s, 50);
      return s;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });
});