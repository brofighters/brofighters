/**
 * Canvas renderer. It READS simulation state and draws it; it never mutates the
 * sim. It may interpolate fighter transforms between ticks for smoothness.
 *
 * 2.5D projection: x -> screen x, depth -> a vertical floor band (near = lower
 * on screen, drawn in front), height -> lifts the fighter off its floor line.
 * Draw order is sorted by depth so greater-depth (far) fighters render behind.
 *
 * Until real sprite sheets exist, fighters are coloured placeholder rectangles.
 */

import { ARENA, GUARD_MAX, MAX_HEALTH, MP_MAX } from "../sim/constants";
import type { Box, CharacterDef } from "../sim/characters/types";
import type { Fighter, GameState } from "../sim/types";

/** HUD MP bar: height and gap below the health bar, in canvas pixels. */
const MP_BAR_H = 6;
const MP_BAR_GAP = 3;
/** Guard bar (Task 5 guard break): same size as the MP bar, drawn under it. */
const GUARD_BAR_H = 6;
export const GUARD_BAR_COLOR = "#f2b233";

export interface RenderTransform {
  x: number;
  depth: number;
  height: number;
  facing: number;
}

export interface PlayerView {
  id: number;
  label: string;
  color: string;
}

export interface RenderView {
  /** interpolated transforms keyed by fighter id (falls back to live state) */
  interp: Map<number, RenderTransform>;
  players: PlayerView[];
  debug: boolean;
  cameraX?: number;
  arenaImage?: HTMLImageElement | null;
  spriteSheets?: Map<string, HTMLImageElement>;
}

const FLOOR_Y = 360;
const DEPTH_Y = 0.62; // screen px of vertical drop per unit of depth
const W = 960;
const H = 540;
/** Row inside a sprite cell where the feet stand; this row sits on the floor. */
export const SPRITE_FEET_Y = 139;
/** Get-up protection blink: ticks per on/off phase, and opacity when "off". */
const BLINK_TICKS = 4;
const BLINK_ALPHA = 0.25;

export class Renderer {
  private ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
  }

  render(state: GameState, view: RenderView): void {
    const ctx = this.ctx;
    const cameraX = view.cameraX ?? 0;
    this.drawBackground(ctx, view.arenaImage ?? null, cameraX);

    // Sort by depth ascending: far (small depth) drawn first/behind.
    const order = [...state.fighters].sort((a, b) => a.depth - b.depth);
    for (const f of order) {
      const t = view.interp.get(f.id) ?? f;
      const char = state.characters[f.characterId];
      this.drawFighter(ctx, f, char, t, this.colorFor(view, f.id), cameraX, view);
      if (view.debug) this.drawBoxes(ctx, f, char, t, cameraX);
    }

    this.drawHud(ctx, state, view);
    if (state.phase === "roundOver") this.drawRoundOver(ctx, state, view);
  }

  // --- projection ---------------------------------------------------------

  private floorScreenY(depth: number): number {
    return FLOOR_Y + depth * DEPTH_Y;
  }

  /** Whole-pixel screen position of a fighter. Same size anywhere on the field. */
  private project(
    t: RenderTransform,
    cameraX: number,
  ): { sx: number; floorY: number; feetY: number } {
    const floorY = Math.round(this.floorScreenY(t.depth));
    return {
      sx: Math.round(t.x - cameraX),
      floorY,
      feetY: floorY - Math.round(t.height),
    };
  }

  // --- drawing ------------------------------------------------------------

  private drawBackground(
    ctx: CanvasRenderingContext2D,
    arenaImage: HTMLImageElement | null,
    cameraX: number,
  ): void {
    ctx.clearRect(0, 0, W, H);

    if (arenaImage?.complete && arenaImage.naturalWidth > 0) {
      const stageW = ARENA.xMax - ARENA.xMin + W;
      const scale = Math.max(W / arenaImage.naturalWidth, H / arenaImage.naturalHeight);
      const drawW = Math.max(stageW, arenaImage.naturalWidth * scale);
      const drawH = Math.max(H, arenaImage.naturalHeight * scale);
      const maxCamera = Math.max(1, ARENA.xMax - W);
      const srcX = (cameraX / maxCamera) * Math.max(0, drawW - W);
      ctx.drawImage(arenaImage, -srcX, 0, drawW, drawH);
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(0, 0, W, H);
    } else {
      // Sky / wall fallback.
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, "#2a2a3c");
      sky.addColorStop(1, "#1b1b27");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
    }

    // Floor band between far and near depth lines.
    const farY = this.floorScreenY(ARENA.depthMin);
    const nearY = this.floorScreenY(ARENA.depthMax);
    ctx.fillStyle = arenaImage ? "rgba(25,70,35,0.16)" : "#2d2d40";
    ctx.fillRect(0, farY, W, nearY - farY + 60);
    ctx.strokeStyle = arenaImage ? "rgba(255,255,255,0.20)" : "#3c3c54";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, farY);
    ctx.lineTo(W, farY);
    ctx.stroke();

    // Side walls of the play area.
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.moveTo(ARENA.xMin - cameraX, 0);
    ctx.lineTo(ARENA.xMin - cameraX, H);
    ctx.moveTo(ARENA.xMax - cameraX, 0);
    ctx.lineTo(ARENA.xMax - cameraX, H);
    ctx.stroke();
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    f: Fighter,
    char: CharacterDef,
    t: RenderTransform,
    color: string,
    cameraX: number,
    view: RenderView,
  ): void {
    const { sx, floorY, feetY } = this.project(t, cameraX);
    const bodyW = char.body.w * 2;
    const bodyH = char.body.h * 2;

    // Shadow on the floor (tracks x/depth, not height).
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.ellipse(sx, floorY, bodyW * 0.55, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const top = feetY - bodyH;
    const left = sx - bodyW / 2;

    // Knocked-down fighters lie flatter and dimmer.
    const downed = f.state === "knockdown";
    ctx.save();
    if (!f.alive) ctx.globalAlpha = 0.55;
    else if (f.invulnTicks > 0 && Math.floor(f.invulnTicks / BLINK_TICKS) % 2 === 0) {
      ctx.globalAlpha = BLINK_ALPHA;
    }

    const sheet = view.spriteSheets?.get(f.characterId);
    const frame = this.currentFrame(f, char);
    if (sheet?.complete && sheet.naturalWidth > 0 && frame && frame.spriteRect[2] > 0) {
      this.drawSpriteFrame(ctx, sheet, frame.spriteRect, sx, feetY, t.facing);
      ctx.restore();
      return;
    }

    // Body.
    ctx.fillStyle = color;
    if (downed) {
      ctx.fillRect(sx - bodyH / 2, feetY - bodyW, bodyH, bodyW);
    } else {
      this.roundRect(ctx, left, top, bodyW, bodyH, 6);
      ctx.fill();

      // State tint flash on attack/hit so the action reads clearly.
      const flash = STATE_FLASH[f.state];
      if (flash) {
        ctx.fillStyle = flash;
        this.roundRect(ctx, left, top, bodyW, bodyH, 6);
        ctx.fill();
      }

      // Facing marker (a "head" + eye on the facing side).
      ctx.fillStyle = "#1a1a22";
      const headR = bodyW * 0.34;
      ctx.beginPath();
      ctx.arc(sx, top + headR, headR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(sx + t.facing * headR * 0.45, top + headR, headR * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSpriteFrame(
    ctx: CanvasRenderingContext2D,
    sheet: HTMLImageElement,
    rect: readonly [number, number, number, number],
    sx: number,
    feetY: number,
    facing: number,
  ): void {
    // Cells are drawn 1:1 (no inset, no scaling), centred on the fighter with the
    // feet line on the floor.
    const [srcX, srcY, srcW, srcH] = rect;
    const offsetX = -Math.floor(srcW / 2);
    const drawY = feetY - SPRITE_FEET_Y;

    ctx.imageSmoothingEnabled = false;
    if (facing < 0) {
      ctx.save();
      ctx.translate(sx, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(sheet, srcX, srcY, srcW, srcH, offsetX, drawY, srcW, srcH);
      ctx.restore();
    } else {
      ctx.drawImage(sheet, srcX, srcY, srcW, srcH, sx + offsetX, drawY, srcW, srcH);
    }
  }

  private drawBoxes(
    ctx: CanvasRenderingContext2D,
    f: Fighter,
    char: CharacterDef,
    t: RenderTransform,
    cameraX: number,
  ): void {
    const frame = this.currentFrame(f, char);
    if (!frame) return;

    const hurt = frame.hurtboxes?.length
      ? frame.hurtboxes
      : [{ x: 0, z: 0, h: char.body.h, w: char.body.w, d: char.body.d, hh: char.body.h }];
    for (const b of hurt) this.strokeBox(ctx, t, b, "rgba(80,200,120,0.7)", cameraX);
    for (const b of frame.hitboxes ?? []) {
      this.strokeBox(ctx, t, b as Box, "rgba(230,70,70,0.9)", cameraX);
    }
  }

  private strokeBox(
    ctx: CanvasRenderingContext2D,
    t: RenderTransform,
    b: Box,
    color: string,
    cameraX: number,
  ): void {
    const { sx, feetY } = this.project(t, cameraX);
    const cx = sx + t.facing * b.x;
    const cy = feetY - b.h;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - b.w, cy - b.hh, b.w * 2, b.hh * 2);
  }

  private drawHud(ctx: CanvasRenderingContext2D, state: GameState, view: RenderView): void {
    const n = state.fighters.length;
    const barW = Math.min(220, (W - 40 - (n - 1) * 16) / n);
    const gap = 16;
    const totalW = n * barW + (n - 1) * gap;
    let x = (W - totalW) / 2;
    const y = 34;

    for (const f of state.fighters) {
      const char = state.characters[f.characterId];
      const color = this.colorFor(view, f.id);
      const label = view.players.find((p) => p.id === f.id)?.label ?? `P${f.id}`;
      const maxHealth = char.maxHealth ?? MAX_HEALTH;
      const health = Math.max(0, Math.ceil(f.health));
      const pct = Math.max(0, f.health) / maxHealth;

      ctx.fillStyle = "#00000066";
      ctx.fillRect(x - 2, y - 2, barW + 4, 22 + MP_BAR_GAP + MP_BAR_H + MP_BAR_GAP + GUARD_BAR_H);
      ctx.fillStyle = "#3a3a4a";
      ctx.fillRect(x, y, barW, 18);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, barW * pct, 18);
      ctx.strokeStyle = "#0008";
      ctx.strokeRect(x, y, barW, 18);

      // MP (energy for specials): thinner blue bar under the health bar.
      const mpY = y + 18 + MP_BAR_GAP;
      const mpPct = Math.max(0, Math.min(MP_MAX, f.mp)) / MP_MAX;
      ctx.fillStyle = "#1c2440";
      ctx.fillRect(x, mpY, barW, MP_BAR_H);
      ctx.fillStyle = "#3d8bff";
      ctx.fillRect(x, mpY, barW * mpPct, MP_BAR_H);
      ctx.strokeStyle = "#0008";
      ctx.strokeRect(x, mpY, barW, MP_BAR_H);

      // Guard: amber bar under MP. Blocked hits shrink it; at 0 guard breaks.
      const guardY = mpY + MP_BAR_H + MP_BAR_GAP;
      const guardPct = Math.max(0, Math.min(GUARD_MAX, f.guard)) / GUARD_MAX;
      ctx.fillStyle = "#3a2c12";
      ctx.fillRect(x, guardY, barW, GUARD_BAR_H);
      ctx.fillStyle = GUARD_BAR_COLOR;
      ctx.fillRect(x, guardY, barW * guardPct, GUARD_BAR_H);
      ctx.strokeStyle = "#0008";
      ctx.strokeRect(x, guardY, barW, GUARD_BAR_H);

      ctx.fillStyle = "#e6e6f0";
      ctx.font = "12px ui-monospace, monospace";
      ctx.textBaseline = "top";
      ctx.fillText(`${label} · ${char.name}`, x, y - 18);

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 11px ui-monospace, monospace";
      ctx.textAlign = "right";
      ctx.fillText(`${health}`, x + barW - 4, y + 3);
      ctx.textAlign = "left";

      x += barW + gap;
    }
  }

  private drawRoundOver(ctx: CanvasRenderingContext2D, state: GameState, view: RenderView): void {
    ctx.fillStyle = "#0009";
    ctx.fillRect(0, H / 2 - 60, W, 120);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    let msg = "DRAW";
    if (state.winnerId != null) {
      const label = view.players.find((p) => p.id === state.winnerId)?.label ?? `P${state.winnerId}`;
      msg = `${label} WINS`;
    }
    ctx.fillStyle = "#fff";
    ctx.font = "bold 42px ui-monospace, monospace";
    ctx.fillText(msg, W / 2, H / 2 - 8);

    ctx.fillStyle = "#aaa";
    ctx.font = "14px ui-monospace, monospace";
    const secs = Math.ceil(state.resetTicks / 60);
    ctx.fillText(`next round in ${secs}…`, W / 2, H / 2 + 30);
    ctx.textAlign = "left";
  }

  // --- helpers ------------------------------------------------------------

  private colorFor(view: RenderView, id: number): string {
    return view.players.find((p) => p.id === id)?.color ?? "#9aa";
  }

  private currentFrame(f: Fighter, char: CharacterDef) {
    const def = char.states[f.state];
    const frameId = def?.frames[Math.min(f.frameIndex, def.frames.length - 1)];
    return char.frames.find((fr) => fr.id === frameId);
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}

const STATE_FLASH: Record<string, string> = {
  punch1: "rgba(255,255,255,0.18)",
  punch2: "rgba(255,255,255,0.22)",
  punch3: "rgba(255,230,120,0.30)",
  special: "rgba(120,200,255,0.40)",
  hit: "rgba(255,60,60,0.45)",
  block: "rgba(80,160,255,0.35)",
};
