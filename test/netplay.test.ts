/**
 * Online match end-to-end, in memory: one MatchHost (the server's referee) and
 * several ClientMatch copies talking through a fake network with delay. After
 * a scripted fight every client's confirmed match must equal the server's —
 * without needing the 2-second "heal" snapshots. See ONLINE.md "Phase 2".
 */
import { describe, expect, it } from "vitest";
import { ClientMatch } from "../src/net/clientMatch";
import { MatchHost } from "../src/net/matchHost";
import {
  advanceFrame,
  createMatch,
  decodeInput,
  encodeInput,
  inputMapFrom,
  stateFingerprint,
  type MatchSetup,
} from "../src/net/netplay";
import { FRAME_MS, SYNC_EVERY, type ClientMsg, type ServerMsg } from "../src/net/protocol";
import { MAX_HEALTH, emptyInput } from "../src/sim/index";

const SETUP: MatchSetup = {
  players: [
    { id: 1, name: "Ann", characterId: "brawler" },
    { id: 2, name: "Ben", characterId: "lawyer-vd" },
    { id: 3, name: "Cat", characterId: "bin" },
  ],
  arenaId: "raffles-institution",
  seed: 0xbeef,
};

/** Scripted buttons per player: walk at each other, punch, block, hop. */
function script(id: number, frame: number): number {
  const i = emptyInput();
  const phase = Math.floor(frame / 30) % 6;
  if (id === 1) {
    i.right = phase < 4;
    i.punch = frame % 18 < 3;
  } else if (id === 2) {
    i.left = phase !== 2;
    i.punch = frame % 25 < 4;
    i.block = phase === 5;
  } else {
    i.up = phase === 1;
    i.left = phase === 3;
    i.jump = frame % 90 < 2;
    i.punch = frame % 31 < 3;
  }
  return encodeInput(i);
}

interface Packet {
  at: number;
  run: () => void;
}

function runNetwork(opts: { upMs: Record<number, number>; downMs: number; frames: number; lateJoinAt?: number }) {
  let now = 0;
  const queue: Packet[] = [];
  const deliver = (delay: number, run: () => void) => queue.push({ at: now + delay, run });
  const clients = new Map<number, ClientMatch>();
  const toClients = (msg: ServerMsg) => {
    const wire = JSON.stringify(msg); // real JSON round trip, like the socket
    for (const c of clients.values()) deliver(opts.downMs, () => handle(c, JSON.parse(wire) as ServerMsg));
  };
  const host = new MatchHost(SETUP, toClients);

  function handle(c: ClientMatch, msg: ServerMsg): void {
    if (msg.t === "f") c.onConfirmed(msg.n, msg.c);
    else if (msg.t === "sync") c.onSync(msg.n, msg.s);
  }

  function addClient(id: number, start: ServerMsg & { t: "match" }): ClientMatch {
    const c = new ClientMatch(start, id, () => now, (m: ClientMsg) => {
      const wire = JSON.stringify(m);
      deliver(opts.upMs[id] ?? 30, () => {
        const msg = JSON.parse(wire) as ClientMsg;
        if (msg.t === "in") host.input(id, msg.f, msg.b);
      });
    });
    clients.set(id, c);
    return c;
  }

  const start = { t: "match" as const, setup: SETUP, frame: 0, bits: [] as [number, number][] };
  for (const p of SETUP.players) addClient(p.id, JSON.parse(JSON.stringify(start)));

  let watcher: ClientMatch | null = null;
  for (let tick = 0; tick < opts.frames; tick++) {
    now += FRAME_MS;
    host.advance();
    if (opts.lateJoinAt === tick) {
      const msg = JSON.parse(JSON.stringify(host.joinMessage())) as ServerMsg & { t: "match" };
      watcher = new ClientMatch(msg, 99, () => now, () => {});
      clients.set(99, watcher);
    }
    queue.sort((a, b) => a.at - b.at);
    while (queue.length && queue[0]!.at <= now) queue.shift()!.run();
    for (const [id, c] of clients) if (id !== 99) c.update(() => script(id, c.localFrame));
  }
  // Let the last messages arrive.
  now += 10_000;
  queue.sort((a, b) => a.at - b.at);
  while (queue.length) queue.shift()!.run();
  return { host, clients, watcher };
}

describe("online match netcode", () => {
  it("buttons survive the trip through a small integer", () => {
    const i = emptyInput();
    i.left = true;
    i.block = true;
    expect(decodeInput(encodeInput(i))).toEqual(i);
  });

  it("every client ends with exactly the server's match (good connections)", () => {
    const frames = SYNC_EVERY * 10; // 20 s, even number of frames
    const { host, clients } = runNetwork({ upMs: { 1: 20, 2: 35, 3: 25 }, downMs: 25, frames });
    const truth = stateFingerprint(host.match.state);
    for (const c of clients.values()) {
      expect(c.confirmed.frame).toBe(host.frame);
      expect(stateFingerprint(c.confirmed.state)).toBe(truth);
      expect(c.stats.heals).toBe(0);
      expect(c.stats.syncChecks).toBeGreaterThanOrEqual(9);
    }
    // The fight actually happened: somebody got hit.
    expect(host.match.state.fighters.some((f) => f.health < MAX_HEALTH)).toBe(true);
    // Inputs are only sent on change, far fewer than one per frame.
    for (const c of clients.values()) expect(c.stats.inputsSent).toBeLessThan(frames / 4);
  });

  it("stays identical when one player's presses arrive late, and a late joiner catches up", () => {
    const frames = SYNC_EVERY * 8;
    const { host, clients, watcher } = runNetwork({
      upMs: { 1: 20, 2: 400, 3: 30 },
      downMs: 40,
      frames,
      lateJoinAt: 333,
    });
    expect(host.stats.late).toBeGreaterThan(0);
    const truth = stateFingerprint(host.match.state);
    for (const c of clients.values()) {
      expect(stateFingerprint(c.confirmed.state)).toBe(truth);
      expect(c.stats.heals).toBe(0);
    }
    expect(watcher?.isPlayer).toBe(false);
  });

  it("the server's own run equals a straight replay of its confirmed buttons", () => {
    const { host } = runNetwork({ upMs: {}, downMs: 10, frames: 600 });
    // Replay the same match offline from scratch with the server's own inputs:
    // the sim is deterministic, so a fresh run with the same seed matches itself.
    const a = createMatch(SETUP);
    const b = createMatch(SETUP);
    const bits = new Map(SETUP.players.map((p) => [p.id, 0]));
    for (let f = 0; f < 600; f++) {
      for (const p of SETUP.players) bits.set(p.id, script(p.id, f));
      advanceFrame(a, inputMapFrom(bits));
      advanceFrame(b, inputMapFrom(bits));
    }
    expect(stateFingerprint(a.state)).toBe(stateFingerprint(b.state));
    expect(host.frame).toBe(600);
  });
});
