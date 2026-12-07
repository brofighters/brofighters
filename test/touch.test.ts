import { describe, expect, it } from "vitest";
import { TouchPadState, dpadDirection } from "../src/input/touchPad";

describe("phone touch pad (MOBILE.md)", () => {
  it("maps D-pad thumb positions to 8 directions with a dead zone", () => {
    const r = 78;
    expect(dpadDirection(2, 1, r)).toEqual({ left: false, right: false, up: false, down: false });
    expect(dpadDirection(50, 0, r)).toMatchObject({ right: true, left: false, up: false, down: false });
    expect(dpadDirection(-50, 0, r)).toMatchObject({ left: true, right: false });
    expect(dpadDirection(0, -50, r)).toMatchObject({ up: true, down: false, left: false, right: false });
    expect(dpadDirection(0, 50, r)).toMatchObject({ down: true });
    expect(dpadDirection(40, -40, r)).toEqual({ left: false, right: true, up: true, down: false });
    expect(dpadDirection(-40, 40, r)).toEqual({ left: true, right: false, up: false, down: true });
    // thumb slid past the pad edge keeps working
    expect(dpadDirection(300, 10, r)).toMatchObject({ right: true });
  });

  it("holds a direction and an action at the same time (multi-touch)", () => {
    const pad = new TouchPadState();
    pad.dpad(1, dpadDirection(50, 0, 78));
    pad.button(2, "attack");
    const s = pad.sample();
    expect(s.right).toBe(true);
    expect(s.punch).toBe(true);
    expect(s.jump).toBe(false);
  });

  it("sliding a thumb on the D-pad changes direction without lifting", () => {
    const pad = new TouchPadState();
    pad.dpad(7, dpadDirection(-50, 0, 78));
    expect(pad.sample().left).toBe(true);
    pad.dpad(7, dpadDirection(50, 0, 78));
    expect(pad.sample().left).toBe(false);
    expect(pad.sample().right).toBe(true);
  });

  it("special input: Guard + forward + Attack all held", () => {
    const pad = new TouchPadState();
    pad.button(1, "guard");
    pad.dpad(2, dpadDirection(50, 0, 78));
    pad.button(3, "attack");
    expect(pad.held()).toEqual(["right", "attack", "guard"]);
    pad.release(3);
    expect(pad.sample().punch).toBe(false);
    expect(pad.sample().block).toBe(true);
  });

  it("reports nothing while the phone is held upright", () => {
    const pad = new TouchPadState();
    pad.button(1, "jump");
    pad.disabled = true;
    expect(pad.held()).toEqual([]);
  });
});
