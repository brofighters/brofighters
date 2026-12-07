/**
 * The browser's copy of an online match. Keeps:
 *  - `confirmed`: the match exactly as the server ran it (from its button stream);
 *  - `predicted`: confirmed + a guess of the frames since, using my own fresh
 *    presses and everyone else's last known buttons. This is what gets drawn.
 * Pure apart from the injected clock and send function, so tests can drive it.
 * See ONLINE.md "Phase 2".
 */

import {
  advanceFrame,
  cloneMatch,
  createMatch,
  fromWire,
  inputMapFrom,
  stateFingerprint,
  type Match,
  type MatchSetup,
  type WireState,
} from "./netplay";
import { FRAME_MS, type ClientMsg, type InputChange } from "./protocol";

/** Extra frames we run ahead of the server so our presses arrive in time. */
const SAFETY_FRAMES = 2;
/** Most frames we catch up in one screen refresh (avoids a freeze after a hiccup). */
const MAX_STEPS_PER_UPDATE = 8;
/** Longest guess past the last confirmed frame (0.5 s). */
const MAX_PREDICT_FRAMES = 30;

export interface NetStats {
  pingMs: number;
  /** how far our predicted picture is ahead of the confirmed one */
  aheadFrames: number;
  inputsSent: number;
  heals: number;
  /** sync snapshots compared against our copy */
  syncChecks: number;
  confirmedFrame: number;
}

export class ClientMatch {
  readonly setup: MatchSetup;
  confirmed: Match;
  predicted: Match;
  /** frame our own next press belongs to (always >= confirmed.frame) */
  localFrame: number;
  readonly stats: NetStats = { pingMs: 80, aheadFrames: 0, inputsSent: 0, heals: 0, syncChecks: 0, confirmedFrame: 0 };

  private readonly bits = new Map<number, number>();
  private readonly myInputs = new Map<number, number>();
  private lastSent = 0;
  private serverFrame: number;
  private serverFrameAt: number;
  private readonly playing: boolean;

  constructor(
    msg: { setup: MatchSetup; frame: number; state?: WireState; bits: [number, number][] },
    readonly myId: number,
    private readonly now: () => number,
    private readonly send: (msg: ClientMsg) => void,
  ) {
    this.setup = msg.setup;
    const base = createMatch(msg.setup);
    if (msg.state) base.state = fromWire(msg.state);
    base.frame = msg.frame;
    this.confirmed = base;
    for (const p of msg.setup.players) this.bits.set(p.id, 0);
    for (const [id, b] of msg.bits) this.bits.set(id, b);
    this.playing = this.bits.has(myId);
    this.lastSent = this.bits.get(myId) ?? 0;
    this.localFrame = msg.frame;
    this.serverFrame = msg.frame;
    this.serverFrameAt = now();
    this.predicted = cloneMatch(base);
  }

  /** Am I one of the fighters (false = watching a match I joined late). */
  get isPlayer(): boolean {
    return this.playing;
  }

  /** Server confirmed every frame before `n`; `changes` are the button changes among them. */
  onConfirmed(n: number, changes: InputChange[]): void {
    const byFrame = new Map<number, InputChange[]>();
    for (const c of changes) {
      if (c[0] < this.confirmed.frame) continue; // already simulated (late-join overlap)
      let list = byFrame.get(c[0]);
      if (!list) byFrame.set(c[0], (list = []));
      list.push(c);
    }
    while (this.confirmed.frame < n) {
      for (const [, id, b] of byFrame.get(this.confirmed.frame) ?? []) this.bits.set(id, b);
      advanceFrame(this.confirmed, inputMapFrom(this.bits));
    }
    for (const f of this.myInputs.keys()) if (f < this.confirmed.frame) this.myInputs.delete(f);
    this.serverFrame = n;
    this.serverFrameAt = this.now();
    this.stats.confirmedFrame = n;
  }

  /** Full server state after frame `n`: if our confirmed copy differs, take the server's. */
  onSync(n: number, s: WireState): boolean {
    if (this.confirmed.frame !== n) return false;
    this.stats.syncChecks++;
    const theirs = fromWire(s);
    if (stateFingerprint(theirs) === stateFingerprint(this.confirmed.state)) return false;
    this.confirmed.state = theirs;
    this.stats.heals++;
    return true;
  }

  onPong(sentAt: number): void {
    const rtt = this.now() - sentAt;
    if (rtt >= 0 && rtt < 5000) this.stats.pingMs = this.stats.pingMs * 0.7 + rtt * 0.3;
  }

  /** Which frame we should be showing now. */
  targetFrame(): number {
    const serverNow = this.serverFrame + (this.now() - this.serverFrameAt) / FRAME_MS;
    const lead = this.stats.pingMs / 2 / FRAME_MS + SAFETY_FRAMES;
    return Math.floor(serverNow + lead);
  }

  /**
   * Called every screen refresh. Samples my buttons for each new frame, sends
   * changes, then rebuilds the predicted picture. Returns the match to draw.
   */
  update(sampleMyBits: () => number): Match {
    if (this.localFrame < this.confirmed.frame) this.localFrame = this.confirmed.frame;
    const target = this.targetFrame();
    // Tab was in the background (no refreshes): jump instead of crawling back.
    if (target - this.localFrame > MAX_STEPS_PER_UPDATE * 4) this.localFrame = target - 1;
    let steps = 0;
    while (this.localFrame < target && steps < MAX_STEPS_PER_UPDATE) {
      if (this.playing) {
        const b = sampleMyBits();
        this.myInputs.set(this.localFrame, b);
        if (b !== this.lastSent) {
          this.send({ t: "in", f: this.localFrame, b });
          this.lastSent = b;
          this.stats.inputsSent++;
        }
      }
      this.localFrame++;
      steps++;
    }

    const p = cloneMatch(this.confirmed);
    const guess = new Map(this.bits);
    // If the server went quiet, don't guess more than MAX_PREDICT frames ahead (picture pauses).
    const end = Math.min(this.localFrame, this.confirmed.frame + MAX_PREDICT_FRAMES);
    for (let f = this.confirmed.frame; f < end; f++) {
      const mine = this.myInputs.get(f);
      if (mine !== undefined) guess.set(this.myId, mine);
      advanceFrame(p, inputMapFrom(guess));
    }
    this.predicted = p;
    this.stats.aheadFrames = this.localFrame - this.confirmed.frame;
    return p;
  }
}
