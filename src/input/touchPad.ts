/**
 * Pure (DOM-free) state for the phone touch pad, so it can be unit tested in
 * Node. The DOM overlay in touch.ts feeds pointer events into this and the
 * input manager samples it like any other source. See MOBILE.md.
 */

import { emptyInput, type InputState } from "../sim/input";

export type ActionButton = "attack" | "jump" | "guard";

export interface DpadDir {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
}

export const NO_DIR: DpadDir = { left: false, right: false, up: false, down: false };

/** Thumb closer than this fraction of the pad radius to the centre = no direction. */
export const DPAD_DEADZONE = 0.22;

/**
 * Direction for a thumb at (dx, dy) from the D-pad centre (screen coords, +y is
 * down). Eight 45-degree slices, so diagonals work. Works outside the pad too,
 * so a thumb that slides past the edge keeps its direction.
 */
export function dpadDirection(dx: number, dy: number, radius: number): DpadDir {
  if (Math.hypot(dx, dy) < radius * DPAD_DEADZONE) return { ...NO_DIR };
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI; // 0 = right, 90 = down
  const slice = ((Math.round(deg / 45) % 8) + 8) % 8; // 0=R 1=DR 2=D 3=DL 4=L 5=UL 6=U 7=UR
  return {
    right: slice === 7 || slice === 0 || slice === 1,
    down: slice === 1 || slice === 2 || slice === 3,
    left: slice === 3 || slice === 4 || slice === 5,
    up: slice === 5 || slice === 6 || slice === 7,
  };
}

type Contact = { kind: "dpad"; dir: DpadDir } | { kind: "button"; button: ActionButton };

/** Tracks every finger on the pad by pointer id (multi-touch). */
export class TouchPadState {
  private contacts = new Map<number, Contact>();
  /** when true (phone held upright) the pad reports nothing */
  disabled = false;

  dpad(pointerId: number, dir: DpadDir): void {
    this.contacts.set(pointerId, { kind: "dpad", dir: { ...dir } });
  }

  button(pointerId: number, button: ActionButton): void {
    this.contacts.set(pointerId, { kind: "button", button });
  }

  release(pointerId: number): void {
    this.contacts.delete(pointerId);
  }

  clear(): void {
    this.contacts.clear();
  }

  /** The sim's InputState. Attack = punch (+kick, LF2 three-button rule), Guard = block. */
  sample(): InputState {
    const s = emptyInput();
    if (this.disabled) return s;
    for (const c of this.contacts.values()) {
      if (c.kind === "dpad") {
        s.left ||= c.dir.left;
        s.right ||= c.dir.right;
        s.up ||= c.dir.up;
        s.down ||= c.dir.down;
      } else if (c.button === "attack") {
        s.punch = true;
        s.kick = true; // keyboard maps kick to the same key as punch; match it
      } else if (c.button === "jump") s.jump = true;
      else if (c.button === "guard") s.block = true;
    }
    return s;
  }

  /** Names of everything held right now, for the debug panel. */
  held(): string[] {
    const s = this.sample();
    const out: string[] = [];
    if (s.up) out.push("up");
    if (s.down) out.push("down");
    if (s.left) out.push("left");
    if (s.right) out.push("right");
    if (s.punch) out.push("attack");
    if (s.jump) out.push("jump");
    if (s.block) out.push("guard");
    return out;
  }
}
