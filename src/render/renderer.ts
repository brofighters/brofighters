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

import { ARENA, GUARD_MAX, MAX_HEALTH, MP_MAX, SPECIAL_FX_SHAKE_TICKS, SPECIAL_FX_TICKS } from "../sim/constants";
import type { Box, CharacterDef } from "../sim/characters/types";
import { ENEMY_TEAM, PLAYER_TEAM, STAGE_RESTART_TICKS } from "../sim/stage";
import { getStage } from "../sim/stages/index";
import type { Fighter, GameState } from "../sim/types";

/** HUD MP bar: height and gap below the health bar, in canvas pixels. */
const MP_BAR_H = 6;
const MP_BAR_GAP = 3;
/** Guard bar (Task 5 guard break): same size as the MP bar, drawn under it. */
const GUARD_BAR_H = 6;
export const GUARD_BAR_COLOR = "#f2b233";

/** Story mode (LEVEL-1-1.md "Flow"): the couch game returns to the menu this long after "won". */
export const STAGE_WON_RETURN_TICKS = 300;
/** Enemy health bar fill (above each enemy's head in story mode). */
export const ENEMY_BAR_COLOR = "#e8504a";
/** Enemies that get their name printed above the health bar. */
const NAMED_ENEMY_IDS = new Set(["ri-teacher"]);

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

    // Special-activation screen shake: world-layer jitter driven by the
    // sim-stamped FX countdown; the HUD stays steady. Deterministic in
    // state.tick, so replays and online views shake identically.
    let shakeTicks = 0;
    for (const f of state.fighters) {
      const left = f.specialFxTicks - (SPECIAL_FX_TICKS - SPECIAL_FX_SHAKE_TICKS);
      if (left > 0) shakeTicks = Math.max(shakeTicks, Math.min(left, SPECIAL_FX_SHAKE_TICKS));
    }
    if (shakeTicks > 0) {
      const amp = shakeTicks * 0.45;
      ctx.save();
      ctx.translate(Math.sin(state.tick * 2.7) * amp, Math.cos(state.tick * 3.1) * amp * 0.6);
    }

    this.drawBackground(ctx, view.arenaImage ?? null, cameraX);

    // Sort by depth ascending: far (small depth) drawn first/behind.
    const order = [...state.fighters].sort((a, b) => a.depth - b.depth);
    for (const f of order) {
      const t = view.interp.get(f.id) ?? f;
      const char = state.characters[f.characterId];
      this.drawFighter(ctx, f, char, t, this.colorFor(view, f, char), cameraX, view);
      this.drawSpecialFx(ctx, f, char, t, cameraX, state.tick);
      if (view.debug) this.drawBoxes(ctx, f, char, t, cameraX);
    }

    // Story mode: enemy bars go on top of every body so no fighter hides one.
    if (state.stage) {
      for (const f of order) {
        if (f.team === ENEMY_TEAM && f.alive) {
          this.drawEnemyBar(ctx, f, state.characters[f.characterId], view.interp.get(f.id) ?? f, cameraX, view);
        }
      }
    }

    if (shakeTicks > 0) ctx.restore();

    this.drawHud(ctx, state, view);
    if (state.stage) {
      this.drawStageOverlay(ctx, state);
      if (view.debug) this.drawStageDebug(ctx, state);
    }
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

    const sheet = view.spriteSheets?.get(sheetKeyFor(f, char));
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

  /**
   * Special-move feedback: activation ring, inner flash, move-name banner
   * above the head, and a pulsing aura while the fighter is inside one of
   * the character's special states. Everything is driven by the sim-stamped
   * `specialFx*` fields and `state.tick`, so replays and online views render
   * identically; the sim never reads any of it back.
   */
  private drawSpecialFx(
    ctx: CanvasRenderingContext2D,
    f: Fighter,
    char: CharacterDef,
    t: RenderTransform,
    cameraX: number,
    tick: number,
  ): void {
    if (!f.alive) return;
    const { sx, feetY } = this.project(t, cameraX);
    const bodyH = char.body.h * 2;
    const cx = sx;
    const cy = feetY - bodyH / 2;

    // Aura: pulsing glow at the feet while a special state is active.
    if (char.specials.some((sp) => sp.state === f.state)) {
      const pulse = 0.3 + 0.14 * Math.sin(tick * 0.3);
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = "#ffd25a";
      ctx.beginPath();
      ctx.ellipse(cx, feetY - 3, bodyH * 0.7, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (f.specialFxTicks <= 0) return;
    const p = 1 - f.specialFxTicks / SPECIAL_FX_TICKS; // 0 → 1 over the burst

    ctx.save();
    // Expanding ring.
    ctx.globalAlpha = Math.max(0, 1 - p) * 0.9;
    ctx.strokeStyle = "#ffe9a0";
    ctx.lineWidth = 7 * (1 - p) + 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 16 + p * 88, 0, Math.PI * 2);
    ctx.stroke();
    // Inner flash for the first quarter of the burst.
    if (p < 0.25) {
      const q = 1 - p / 0.25;
      ctx.globalAlpha = q * 0.55;
      ctx.fillStyle = "#fff6d8";
      ctx.beginPath();
      ctx.arc(cx, cy, 10 + 26 * q, 0, Math.PI * 2);
      ctx.fill();
    }
    // Move-name banner: pops in, drifts up, fades out with the burst.
    if (f.specialFxName) {
      const fadeIn = Math.min(1, p / 0.12);
      const fadeOut = f.specialFxTicks < 12 ? f.specialFxTicks / 12 : 1;
      ctx.globalAlpha = fadeIn * fadeOut;
      ctx.font = "bold 20px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      const by = feetY - bodyH - 24 - p * 16;
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#000c";
      ctx.strokeText(f.specialFxName, cx, by);
      ctx.fillStyle = "#ffd25a";
      ctx.fillText(f.specialFxName, cx, by);
      ctx.textAlign = "left";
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
    // Story mode shows the players only; versus shows every fighter as before.
    const hudFighters = state.stage ? state.fighters.filter((f) => f.team === PLAYER_TEAM) : state.fighters;
    const n = hudFighters.length;
    const barW = Math.min(220, (W - 40 - (n - 1) * 16) / n);
    const gap = 16;
    const totalW = n * barW + (n - 1) * gap;
    let x = (W - totalW) / 2;
    const y = 34;

    for (const f of hudFighters) {
      const char = state.characters[f.characterId];
      const color = this.colorFor(view, f, char);
      const label = view.players.find((p) => p.id === f.id)?.label ?? `P${f.id}`;
      const maxHealth = f.maxHealth ?? char.maxHealth ?? MAX_HEALTH;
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

      // A knocked-out player (story mode) reads "KO" instead of a number.
      ctx.fillStyle = f.alive ? "#ffffff" : "#ff8a80";
      ctx.font = "bold 11px ui-monospace, monospace";
      ctx.textAlign = "right";
      ctx.fillText(f.alive ? `${health}` : "KO", x + barW - 4, y + 3);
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


  // --- story mode ---------------------------------------------------------

  /** Small health bar above an enemy's head; the teacher also shows its name. */
  private drawEnemyBar(
    ctx: CanvasRenderingContext2D,
    f: Fighter,
    char: CharacterDef,
    t: RenderTransform,
    cameraX: number,
    view: RenderView,
  ): void {
    const { sx, feetY } = this.project(t, cameraX);
    const sheet = view.spriteSheets?.get(sheetKeyFor(f, char));
    const hasSprite = !!(sheet?.complete && sheet.naturalWidth > 0);
    const headY = hasSprite ? feetY - SPRITE_FEET_Y + 6 : feetY - char.body.h * 2;
    const w = Math.round(Math.min(72, Math.max(40, f.maxHealth * 0.4)));
    const h = 5;
    const x = Math.round(sx - w / 2);
    const y = Math.round(headY - 12);
    const pct = Math.max(0, Math.min(1, f.health / f.maxHealth));

    ctx.fillStyle = "#000000aa";
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = "#3a2020";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = ENEMY_BAR_COLOR;
    ctx.fillRect(x, y, w * pct, h);

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    if (NAMED_ENEMY_IDS.has(f.characterId)) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 12px ui-monospace, monospace";
      ctx.fillText(char.name, sx, y - 5);
    }
    if (view.debug) {
      ctx.fillStyle = "#9fd8ff";
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillText(aiPlanLabel(f), sx, y - (NAMED_ENEMY_IDS.has(f.characterId) ? 19 : 5));
    }
    ctx.textAlign = "left";
  }

  /** Banners: stage name, wave counter, GO arrow, LEVEL FAILED, LEVEL CLEAR. */
  private drawStageOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    const stage = state.stage!;
    const def = getStage(stage.id);

    if (stage.phase === "intro") {
      const fade = Math.max(0, Math.min(1, (def.introTicks - stage.phaseTicks) / 20));
      ctx.save();
      ctx.globalAlpha = fade;
      this.drawBanner(ctx, def.name, "Get ready!", H / 2 - 40);
      ctx.restore();
    }

    if (stage.phase === "fight" || stage.phase === "advance") {
      ctx.fillStyle = "#c9d2e3";
      ctx.font = "bold 14px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`Wave ${stage.waveIndex + 1} / ${def.waves.length}`, W / 2, 92);
      ctx.textAlign = "left";
    }

    if (stage.phase === "advance" && Math.floor(stage.phaseTicks / 20) % 2 === 0) {
      ctx.fillStyle = "#ffd84a";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 4;
      ctx.font = "bold 44px ui-monospace, monospace";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.strokeText("GO", W - 96, 230);
      ctx.fillText("GO", W - 96, 230);
      // Arrow head to the right of the word.
      ctx.beginPath();
      ctx.moveTo(W - 84, 208);
      ctx.lineTo(W - 44, 230);
      ctx.lineTo(W - 84, 252);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = "left";
    }

    if (stage.phase === "failed") {
      ctx.fillStyle = "#00000066";
      ctx.fillRect(0, 0, W, H);
      const secs = Math.max(0, Math.ceil((STAGE_RESTART_TICKS - stage.phaseTicks) / 60));
      this.drawBanner(ctx, "LEVEL FAILED", `again in ${secs}`, H / 2 - 60);
    }

    if (stage.phase === "won") {
      const secs = Math.max(0, Math.ceil((STAGE_WON_RETURN_TICKS - stage.phaseTicks) / 60));
      this.drawBanner(ctx, "LEVEL CLEAR", `back to the menu in ${secs}`, H / 2 - 60);
    }
  }

  private drawBanner(ctx: CanvasRenderingContext2D, title: string, sub: string, y: number): void {
    ctx.fillStyle = "#0009";
    ctx.fillRect(0, y, W, 120);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    ctx.font = "bold 42px ui-monospace, monospace";
    ctx.fillText(title, W / 2, y + 52);
    ctx.fillStyle = "#aaa";
    ctx.font = "14px ui-monospace, monospace";
    ctx.fillText(sub, W / 2, y + 94);
    ctx.textAlign = "left";
  }

  /** F1 overlay for story mode (LEVEL-1-1.md "Debug"). Enemy plans are drawn by drawEnemyBar. */
  private drawStageDebug(ctx: CanvasRenderingContext2D, state: GameState): void {
    const stage = state.stage!;
    const def = getStage(stage.id);
    const alive = state.fighters.filter((f) => f.team === ENEMY_TEAM && f.alive).length;
    const lines = [
      `stage ${stage.id}  phase ${stage.phase} (${stage.phaseTicks})`,
      `wave ${stage.waveIndex + 1}/${def.waves.length}  scrollX ${Math.round(stage.scrollX)}`,
      `enemies alive ${alive}  queued ${stage.queue.length}`,
    ];
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(8, 8, 270, 12 + lines.length * 17);
    ctx.fillStyle = "#9fd8ff";
    ctx.font = "12px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    lines.forEach((l, i) => ctx.fillText(l, 16, 14 + i * 17));
  }

  // --- helpers ------------------------------------------------------------

  /** Player colour; fighters with no player slot (story enemies) use their character's placeholderColor. */
  private colorFor(view: RenderView, f: Fighter, char: CharacterDef): string {
    return view.players.find((p) => p.id === f.id)?.color ?? char.placeholderColor ?? "#9aa";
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

/** Camera for a match: story mode follows the sim's screen position, versus centres on everyone. */
/**
 * Key of a sprite sheet in `RenderView.spriteSheets`: the character id for its
 * main sheet (variant 0), `<id>#<n>` for `spriteVariants[n - 1]`.
 */
export function spriteSheetKey(characterId: string, variant: number): string {
  return variant === 0 ? characterId : `${characterId}#${variant}`;
}

/** Which sheet a fighter draws with: variants alternate by fighter id. */
export function sheetKeyFor(f: Fighter, char: CharacterDef): string {
  const n = 1 + (char.spriteVariants?.length ?? 0);
  return spriteSheetKey(f.characterId, ((f.id % n) + n) % n);
}

export function cameraFor(s: GameState): number {
  if (s.stage) return s.stage.scrollX;
  if (s.fighters.length === 0) return 0;
  const xs = s.fighters.map((f) => f.x);
  const groupCenter = (Math.min(...xs) + Math.max(...xs)) / 2;
  return Math.max(0, Math.min(ARENA.xMax - W, groupCenter - W / 2));
}

/** What an enemy's brain is doing, for the F1 overlay. "-" until task S5 gives fighters a brain. */
export function aiPlanLabel(f: Fighter): string {
  const ai = (f as unknown as { ai?: { plan?: string; targetId?: number } }).ai;
  if (!ai?.plan) return "-";
  return ai.targetId != null ? `${ai.plan} > ${ai.targetId}` : ai.plan;
}

const STATE_FLASH: Record<string, string> = {
  punch1: "rgba(255,255,255,0.18)",
  punch2: "rgba(255,255,255,0.22)",
  punch3: "rgba(255,230,120,0.30)",
  special: "rgba(120,200,255,0.40)",
  special1: "rgba(255,210,90,0.35)",
  special2: "rgba(255,210,90,0.35)",
  special3: "rgba(190,120,255,0.40)",
  airAttack: "rgba(255,255,255,0.25)",
  doubleJumpAttack: "rgba(255,160,60,0.35)",
  hit: "rgba(255,60,60,0.45)",
  block: "rgba(80,160,255,0.35)",
};
