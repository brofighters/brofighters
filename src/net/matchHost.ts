/**
 * The authoritative side of an online match (the "referee"). Pure: the room
 * server drives it with a clock and sockets; tests drive it directly.
 * See ONLINE.md "Phase 2".
 */

import { advanceFrame, createMatch, inputMapFrom, toWire, type Match, type MatchSetup } from "./netplay";
import { CONFIRM_EVERY, MAX_INPUT_LEAD, SYNC_EVERY, type InputChange, type ServerMsg } from "./protocol";

export class MatchHost {
  readonly match: Match;
  /** each player's current buttons */
  private readonly bits = new Map<number, number>();
  /** button changes waiting for a future frame: frame -> (player -> bits) */
  private readonly pending = new Map<number, Map<number, number>>();
  /** confirmed changes not yet broadcast */
  private unsent: InputChange[] = [];
  /** counters for the debug log */
  readonly stats = { inputs: 0, late: 0 };

  constructor(
    readonly setup: MatchSetup,
    private readonly broadcast: (msg: ServerMsg) => void,
  ) {
    this.match = createMatch(setup);
    for (const p of setup.players) this.bits.set(p.id, 0);
  }

  get frame(): number {
    return this.match.frame;
  }

  hasPlayer(id: number): boolean {
    return this.bits.has(id);
  }

  /** A player's button change, meant for frame `f`. Late ones apply on the next frame. */
  input(playerId: number, f: number, b: number): void {
    if (!this.bits.has(playerId)) return;
    this.stats.inputs++;
    let at = f;
    if (at < this.match.frame) {
      at = this.match.frame;
      this.stats.late++;
    }
    at = Math.min(at, this.match.frame + MAX_INPUT_LEAD);
    let slot = this.pending.get(at);
    if (!slot) this.pending.set(at, (slot = new Map()));
    slot.set(playerId, b);
  }

  /** A player left: their bro lets go of every button. */
  release(playerId: number): void {
    if (this.bits.has(playerId)) this.input(playerId, this.match.frame, 0);
  }

  /** Advances one frame and sends whatever is due. */
  advance(): void {
    const f = this.match.frame;
    const slot = this.pending.get(f);
    if (slot) {
      this.pending.delete(f);
      for (const [id, b] of slot) {
        if (this.bits.get(id) === b) continue;
        this.bits.set(id, b);
        this.unsent.push([f, id, b]);
      }
    }
    advanceFrame(this.match, inputMapFrom(this.bits));
    const n = this.match.frame;
    if (n % CONFIRM_EVERY === 0) {
      this.broadcast({ t: "f", n, c: this.unsent });
      this.unsent = [];
    }
    if (n % SYNC_EVERY === 0) this.broadcast({ t: "sync", n, s: toWire(this.match.state) });
  }

  /** What a player joining mid-match needs to start following it. */
  joinMessage(): ServerMsg {
    // Flush first so the joiner's starting state and the change stream line up.
    if (this.unsent.length) {
      this.broadcast({ t: "f", n: this.match.frame, c: this.unsent });
      this.unsent = [];
    }
    return {
      t: "match",
      setup: this.setup,
      frame: this.match.frame,
      state: toWire(this.match.state),
      bits: [...this.bits],
    };
  }
}
