/**
 * Phone touch controls (MOBILE.md). Only created on a touch phone, so PCs never
 * see any of this. Builds an HTML/CSS overlay over the canvas:
 *   - D-pad bottom-left (slide your thumb to change direction, diagonals OK)
 *   - Attack / Jump / Guard bottom-right
 *   - Select / Start small at the top
 *   - a "Turn your phone sideways" cover when held upright
 *   - a real text field over the canvas's name / room-code box so the phone's
 *     own keyboard comes up
 *   - ?debug=1 panel showing held buttons + orientation
 * The pad state itself lives in touchPad.ts (DOM-free, unit tested).
 */

import type { InputState } from "../sim/input";
import { TouchPadState, dpadDirection, type ActionButton } from "./touchPad";

/** True on a phone/tablet: touch-capable and no mouse or other fine pointer.
 *  `?touch=1` forces it on (testing on a PC), `?touch=0` forces it off. */
export function detectTouchPhone(): boolean {
  const force = new URLSearchParams(location.search).get("touch");
  if (force === "1") return true;
  if (force === "0") return false;
  const touchCapable = (navigator.maxTouchPoints ?? 0) > 0 || "ontouchstart" in window;
  const mq = (q: string) => window.matchMedia?.(q).matches ?? false;
  const hasFinePointer = mq("(any-pointer: fine)");
  return touchCapable && !hasFinePointer;
}

export interface TextFieldSpec {
  kind: "name" | "code";
  /** box in canvas pixels (960x540 space) */
  rect: { x: number; y: number; w: number; h: number };
  value: string;
  maxLength: number;
}

export interface TouchControlsOptions {
  canvas: HTMLCanvasElement;
  canvasW: number;
  canvasH: number;
  onStart(): void;
  onSelect(): void;
  onTextInput(kind: TextFieldSpec["kind"], value: string): string;
  onTextSubmit(kind: TextFieldSpec["kind"]): void;
}

export type TouchMode = "menu" | "play";

const BUTTONS: { id: ActionButton; label: string }[] = [
  { id: "attack", label: "Attack" },
  { id: "jump", label: "Jump" },
  { id: "guard", label: "Guard" },
];

export class TouchControls {
  readonly pad = new TouchPadState();
  private root: HTMLDivElement;
  private dpadEl: HTMLDivElement;
  private dpadArrows: Record<"up" | "down" | "left" | "right", HTMLDivElement>;
  private buttonEls = new Map<ActionButton, HTMLDivElement>();
  private rotateEl: HTMLDivElement;
  private debugEl: HTMLDivElement | null = null;
  private textEl: HTMLInputElement;
  private textKind: TextFieldSpec["kind"] | null = null;
  private mode: TouchMode = "menu";
  private portrait = false;
  private triedFullscreen = false;
  /** recent events for self-diagnosis: window.__broTouch.log */
  readonly log: string[] = [];

  constructor(private readonly opts: TouchControlsOptions) {
    document.documentElement.classList.add("touch-mode");
    injectStyles();
    lockViewportZoom();
    blockBrowserGestures();

    this.root = div("touch-layer");
    document.body.appendChild(this.root);

    // D-pad
    this.dpadEl = div("tc-dpad", this.root);
    this.dpadArrows = {
      up: div("tc-arrow tc-up", this.dpadEl),
      down: div("tc-arrow tc-down", this.dpadEl),
      left: div("tc-arrow tc-left", this.dpadEl),
      right: div("tc-arrow tc-right", this.dpadEl),
    };
    div("tc-dpad-center", this.dpadEl);
    this.wireDpad();

    // Action buttons
    const actions = div("tc-actions", this.root);
    for (const b of BUTTONS) {
      const el = div(`tc-btn tc-${b.id}`, actions);
      el.textContent = b.label;
      this.buttonEls.set(b.id, el);
      this.wireButton(el, b.id);
    }

    // Start / Select
    const sys = div("tc-sys", this.root);
    const select = div("tc-sysbtn", sys);
    select.textContent = "Select";
    const start = div("tc-sysbtn", sys);
    start.textContent = "Start";
    this.wireTap(select, "select", () => opts.onSelect());
    this.wireTap(start, "start", () => opts.onStart());

    // Real text field for name / room code (brings up the phone keyboard).
    this.textEl = document.createElement("input");
    this.textEl.className = "tc-text";
    this.textEl.type = "text";
    this.textEl.autocomplete = "off";
    this.textEl.spellcheck = false;
    this.textEl.setAttribute("autocorrect", "off");
    this.textEl.enterKeyHint = "go";
    document.body.appendChild(this.textEl);
    this.textEl.addEventListener("input", () => {
      if (!this.textKind) return;
      const cleaned = opts.onTextInput(this.textKind, this.textEl.value);
      if (cleaned !== this.textEl.value) this.textEl.value = cleaned;
    });
    this.textEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && this.textKind) {
        e.preventDefault();
        const kind = this.textKind;
        this.textEl.blur();
        opts.onTextSubmit(kind);
      }
    });

    // Rotate cover
    this.rotateEl = div("tc-rotate", document.body);
    this.rotateEl.innerHTML = `<div class="tc-phone"></div><div>Turn your phone sideways</div>`;

    if (new URLSearchParams(location.search).get("debug") === "1") {
      this.debugEl = div("tc-debug", document.body);
    }

    // Fullscreen on the first tap where the browser allows it (Android Chrome).
    // Must run in pointerup/click: touch pointerdown doesn't count as a user gesture.
    window.addEventListener("pointerup", () => this.tryFullscreen(), { capture: true });
    window.addEventListener("resize", () => this.updateOrientation());
    window.visualViewport?.addEventListener("resize", () => this.updateOrientation());
    window.addEventListener("orientationchange", () => this.updateOrientation());
    window.addEventListener("blur", () => this.releaseAll("window blur"));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.releaseAll("page hidden");
    });
    this.updateOrientation();
    this.setMode("menu");

    (window as unknown as { __broTouch: unknown }).__broTouch = {
      sample: () => this.sample(),
      held: () => this.pad.held(),
      status: () => this.status(),
      log: this.log,
    };
    this.note("touch controls ready");
  }

  sample(): InputState {
    return this.pad.sample();
  }

  /** Called every frame by main.ts. In menus only Start/Select show; the pad shows in a fight. */
  setMode(mode: TouchMode): void {
    if (mode === this.mode && this.root.dataset.mode === mode) return;
    this.mode = mode;
    this.root.dataset.mode = mode;
    if (mode === "menu") this.releaseAll("left fight");
  }

  /** Puts a real text field over the canvas box (or hides it when null). Called every frame. */
  syncTextField(spec: TextFieldSpec | null): void {
    if (!spec || this.portrait) {
      if (this.textKind) {
        this.textKind = null;
        this.textEl.blur();
        this.textEl.style.display = "none";
      }
      return;
    }
    if (this.textKind !== spec.kind) {
      this.textKind = spec.kind;
      this.textEl.maxLength = spec.maxLength;
      this.textEl.autocapitalize = spec.kind === "code" ? "characters" : "words";
      this.textEl.value = spec.value;
    } else if (document.activeElement !== this.textEl && this.textEl.value !== spec.value) {
      this.textEl.value = spec.value;
    }
    const r = this.opts.canvas.getBoundingClientRect();
    const sx = r.width / this.opts.canvasW;
    const sy = r.height / this.opts.canvasH;
    const st = this.textEl.style;
    st.display = "block";
    st.left = `${r.left + spec.rect.x * sx}px`;
    st.top = `${r.top + spec.rect.y * sy}px`;
    st.width = `${spec.rect.w * sx}px`;
    st.height = `${spec.rect.h * sy}px`;
  }

  /** Per-frame upkeep: lit buttons + debug panel. */
  update(): void {
    const s = this.pad.sample();
    this.dpadArrows.up.classList.toggle("on", s.up);
    this.dpadArrows.down.classList.toggle("on", s.down);
    this.dpadArrows.left.classList.toggle("on", s.left);
    this.dpadArrows.right.classList.toggle("on", s.right);
    this.buttonEls.get("attack")!.classList.toggle("on", s.punch);
    this.buttonEls.get("jump")!.classList.toggle("on", s.jump);
    this.buttonEls.get("guard")!.classList.toggle("on", s.block);
    if (this.debugEl) {
      const st = this.status();
      this.debugEl.textContent =
        `held: ${st.held.join(" ") || "-"}\n` +
        `orientation: ${st.orientation}  ${st.viewport}\n` +
        `mode: ${st.mode}  fullscreen: ${st.fullscreen}`;
    }
  }

  status() {
    return {
      held: this.pad.held(),
      orientation: this.portrait ? "portrait" : "landscape",
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      mode: this.mode,
      fullscreen: !!document.fullscreenElement,
      textField: this.textKind,
    };
  }

  // --- wiring -----------------------------------------------------------------

  private wireDpad(): void {
    const dirAt = (e: PointerEvent) => {
      const r = this.dpadEl.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return dpadDirection(e.clientX - cx, e.clientY - cy, r.width / 2);
    };
    this.dpadEl.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (this.pad.disabled) return;
      capture(this.dpadEl, e.pointerId);
      this.pad.dpad(e.pointerId, dirAt(e));
    });
    this.dpadEl.addEventListener("pointermove", (e) => {
      if (!this.dpadEl.hasPointerCapture?.(e.pointerId) && e.buttons === 0) return;
      if (this.pad.disabled) return;
      this.pad.dpad(e.pointerId, dirAt(e));
    });
    const end = (e: PointerEvent) => this.pad.release(e.pointerId);
    this.dpadEl.addEventListener("pointerup", end);
    this.dpadEl.addEventListener("pointercancel", end);
    this.dpadEl.addEventListener("lostpointercapture", end);
  }

  private wireButton(el: HTMLElement, id: ActionButton): void {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (this.pad.disabled) return;
      capture(el, e.pointerId);
      this.pad.button(e.pointerId, id);
    });
    const end = (e: PointerEvent) => this.pad.release(e.pointerId);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", end);
  }

  private wireTap(el: HTMLElement, name: string, fire: () => void): void {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (this.portrait) return;
      el.classList.add("on");
      this.note(`${name} pressed`);
      fire();
    });
    const off = () => el.classList.remove("on");
    el.addEventListener("pointerup", off);
    el.addEventListener("pointercancel", off);
    el.addEventListener("pointerleave", off);
  }

  private releaseAll(why: string): void {
    if (this.pad.held().length) this.note(`released all (${why})`);
    this.pad.clear();
  }

  private updateOrientation(): void {
    const portrait = window.innerHeight > window.innerWidth;
    if (portrait !== this.portrait) this.note(`orientation ${portrait ? "portrait" : "landscape"}`);
    this.portrait = portrait;
    this.pad.disabled = portrait;
    if (portrait) this.releaseAll("held upright");
    this.rotateEl.classList.toggle("show", portrait);
    // Fit to the visible area (iPhone Safari bars, phone keyboard).
    const h = window.visualViewport?.height ?? window.innerHeight;
    document.documentElement.style.setProperty("--tc-vh", `${h}px`);
  }

  private tryFullscreen(): void {
    if (this.triedFullscreen) return;
    this.triedFullscreen = true;
    const el = document.documentElement;
    if (document.fullscreenElement || typeof el.requestFullscreen !== "function") {
      this.note("fullscreen not available (fit to visible area instead)");
      return;
    }
    this.note("fullscreen requested");
    el.requestFullscreen({ navigationUI: "hide" })
      .then(() => {
        this.note("fullscreen on");
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: string) => Promise<void>;
        };
        return orientation.lock?.("landscape").catch(() => this.note("orientation lock refused"));
      })
      .catch((err) => this.note(`fullscreen refused: ${String(err)}`));
  }

  private note(text: string): void {
    this.log.push(`${new Date().toISOString().slice(11, 23)} ${text}`);
    if (this.log.length > 60) this.log.shift();
    console.debug("[touch]", text);
  }
}

// --- helpers -------------------------------------------------------------------

function div(className: string, parent?: HTMLElement): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  parent?.appendChild(el);
  return el;
}

/** Keep getting a finger's moves even after it slides off the element. */
function capture(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    /* pointer already gone; harmless */
  }
}

function lockViewportZoom(): void {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "viewport";
    document.head.appendChild(meta);
  }
  meta.content = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
}

/** Blocks pinch zoom, page scroll, pull-to-refresh and the long-press menu. */
function blockBrowserGestures(): void {
  const notText = (t: EventTarget | null) => !(t instanceof HTMLInputElement);
  document.addEventListener(
    "touchmove",
    (e) => {
      if (notText(e.target)) e.preventDefault();
    },
    { passive: false },
  );
  // iPhone Safari pinch gestures (it ignores user-scalable=no).
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) {
    document.addEventListener(ev, (e) => e.preventDefault());
  }
  document.addEventListener("contextmenu", (e) => {
    if (notText(e.target)) e.preventDefault();
  });
  document.addEventListener("selectstart", (e) => {
    if (notText(e.target)) e.preventDefault();
  });
}

function injectStyles(): void {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
}

const CSS = `
html.touch-mode, html.touch-mode body {
  height: var(--tc-vh, 100dvh);
  overflow: hidden;
  overscroll-behavior: none;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}
html.touch-mode #app { height: var(--tc-vh, 100dvh); gap: 0; }
html.touch-mode #hint { display: none; }
html.touch-mode canvas {
  border: none;
  max-width: 100vw;
  max-height: var(--tc-vh, 100dvh);
  width: min(100vw, calc(var(--tc-vh, 100dvh) * 16 / 9));
  height: auto;
}
.touch-layer {
  position: fixed; inset: 0; z-index: 10;
  pointer-events: none;
  font-family: ui-monospace, "Cascadia Code", Menlo, Consolas, monospace;
}
.touch-layer[data-mode="menu"] .tc-dpad,
.touch-layer[data-mode="menu"] .tc-actions { display: none; }
.tc-dpad {
  position: absolute;
  left: max(18px, env(safe-area-inset-left));
  bottom: max(14px, env(safe-area-inset-bottom));
  width: 156px; height: 156px; border-radius: 50%;
  background: rgba(255,255,255,0.10);
  border: 2px solid rgba(255,255,255,0.28);
  pointer-events: auto; touch-action: none;
}
.tc-arrow {
  position: absolute; width: 52px; height: 52px;
  background: rgba(255,255,255,0.16);
  border: 2px solid rgba(255,255,255,0.32);
  border-radius: 10px;
}
.tc-arrow::after {
  content: ""; position: absolute; left: 50%; top: 50%;
  border: 9px solid transparent; transform: translate(-50%, -50%);
}
.tc-up { left: 50%; top: 2px; transform: translateX(-50%); }
.tc-down { left: 50%; bottom: 2px; transform: translateX(-50%); }
.tc-left { top: 50%; left: 2px; transform: translateY(-50%); }
.tc-right { top: 50%; right: 2px; transform: translateY(-50%); }
.tc-up::after { border-bottom-color: rgba(255,255,255,0.8); margin-top: -5px; }
.tc-down::after { border-top-color: rgba(255,255,255,0.8); margin-top: 5px; }
.tc-left::after { border-right-color: rgba(255,255,255,0.8); margin-left: -5px; }
.tc-right::after { border-left-color: rgba(255,255,255,0.8); margin-left: 5px; }
.tc-dpad-center {
  position: absolute; left: 50%; top: 50%; width: 30px; height: 30px;
  transform: translate(-50%, -50%); border-radius: 50%;
  background: rgba(255,255,255,0.12);
}
.tc-actions {
  position: absolute;
  right: max(16px, env(safe-area-inset-right));
  bottom: max(14px, env(safe-area-inset-bottom));
  width: 230px; height: 160px;
}
.tc-btn {
  position: absolute; width: 74px; height: 74px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font-size: 14px; font-weight: bold; color: rgba(255,255,255,0.92);
  text-shadow: 0 1px 2px #000;
  background: rgba(255,255,255,0.14);
  border: 2px solid rgba(255,255,255,0.38);
  pointer-events: auto; touch-action: none;
}
/* Left to right: Attack, Jump, Guard (Galvin, 2026-12-07). */
.tc-attack { left: 0;    bottom: 8px;  width: 84px; height: 84px; border-color: rgba(255,130,120,0.8); }
.tc-jump   { left: 80px; bottom: 82px; border-color: rgba(140,240,140,0.7); }
.tc-guard  { right: 0;   bottom: 8px;  border-color: rgba(120,190,255,0.7); }
.tc-sys {
  position: absolute; top: max(6px, env(safe-area-inset-top)); left: 50%;
  transform: translateX(-50%); display: flex; gap: 10px;
}
/* In a fight, move Select/Start to the top corners so the health bars stay visible. */
.touch-layer[data-mode="play"] .tc-sys {
  left: max(6px, env(safe-area-inset-left)); right: max(6px, env(safe-area-inset-right));
  transform: none; justify-content: space-between;
}
.tc-sysbtn {
  min-width: 64px; height: 30px; padding: 0 10px; border-radius: 15px;
  display: flex; align-items: center; justify-content: center;
  font-size: 12px; font-weight: bold; color: rgba(255,255,255,0.9);
  background: rgba(20,24,36,0.45); border: 1.5px solid rgba(255,255,255,0.35);
  pointer-events: auto; touch-action: none;
}
.tc-arrow.on, .tc-btn.on, .tc-sysbtn.on {
  background: rgba(255,230,120,0.55);
  border-color: rgba(255,240,170,0.95);
}
.tc-text {
  position: fixed; display: none; z-index: 11; margin: 0; padding: 0;
  border: none; outline: none; background: transparent;
  color: transparent; caret-color: transparent;
  font-size: 16px; /* 16px+ stops iPhone zooming in on focus */
  -webkit-user-select: text; user-select: text;
}
.tc-rotate {
  position: fixed; inset: 0; z-index: 30; display: none;
  flex-direction: column; align-items: center; justify-content: center; gap: 18px;
  background: #10141f; color: #f4f7ff; font: bold 20px ui-monospace, monospace;
  text-align: center; padding: 24px; touch-action: none;
}
.tc-rotate.show { display: flex; }
.tc-phone {
  width: 46px; height: 80px; border: 4px solid #b9ff91; border-radius: 9px;
  animation: tc-turn 1.6s ease-in-out infinite;
}
@keyframes tc-turn { 0%,25% { transform: rotate(0); } 60%,100% { transform: rotate(-90deg); } }
.tc-debug {
  position: fixed; left: 50%; bottom: 4px; transform: translateX(-50%); z-index: 40; pointer-events: none;
  white-space: pre; font: 11px/1.35 ui-monospace, monospace; color: #b9ff91;
  background: rgba(0,0,0,0.7); padding: 4px 6px; border-radius: 4px;
}
`;
