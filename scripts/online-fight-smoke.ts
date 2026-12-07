// End-to-end online fight check against a real room server (local or live).
// Two scripted players join a room, the host starts a fight, both walk in and
// punch for ~12 s, then the host ends it. Uses the game's real ClientMatch.
//
// Run (bundles itself, then runs):  npm run smoke:fight [-- <url>]
// Default url: http://127.0.0.1:8787  (start it with `npm run dev:cf`)

import { ClientMatch } from "../src/net/clientMatch";
import { encodeInput } from "../src/net/netplay";
import type { ClientMsg, ServerMsg } from "../src/net/protocol";
import { MAX_HEALTH, emptyInput } from "../src/sim/index";

const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const wsBase = base.replace(/^http/, "ws");
const FIGHT_MS = 12_000;
let failures = 0;
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Bot {
  name: string;
  ws: WebSocket;
  you: number;
  match: ClientMatch | null;
  ended: boolean;
  pings: number;
}

function script(seat: number, frame: number): number {
  const i = emptyInput();
  const phase = Math.floor(frame / 40) % 5;
  if (seat === 1) {
    i.right = phase < 3;
    i.punch = frame % 20 < 3;
  } else {
    i.left = phase !== 1;
    i.punch = frame % 27 < 3;
    i.block = phase === 4;
  }
  return encodeInput(i);
}

function connect(code: string, name: string, characterId: string): Promise<Bot> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/api/rooms/${code}/ws`);
    const bot: Bot = { name, ws, you: 0, match: null, ended: false, pings: 0 };
    const send = (m: ClientMsg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));
    ws.onerror = (e) => reject(e);
    ws.onmessage = (ev) => {
      if (ev.data === "pong") return;
      const msg = JSON.parse(String(ev.data)) as ServerMsg;
      if (msg.t === "welcome") bot.you = msg.you;
      else if (msg.t === "match") bot.match = new ClientMatch(msg, bot.you, () => performance.now(), send);
      else if (msg.t === "f") bot.match?.onConfirmed(msg.n, msg.c);
      else if (msg.t === "sync") bot.match?.onSync(msg.n, msg.s);
      else if (msg.t === "pong") {
        bot.match?.onPong(msg.c);
        bot.pings++;
      } else if (msg.t === "matchEnd") bot.ended = true;
    };
    ws.onopen = () => {
      send({ t: "hello", name, characterId });
      resolve(bot);
    };
  });
}

const res = await fetch(`${base}/api/rooms`, { method: "POST" });
const { code } = (await res.json()) as { code: string };
console.log(`room ${code} on ${base}`);
const a = await connect(code, "BotA", "lawyer-vd");
await sleep(300);
const b = await connect(code, "BotB", "bin");
await sleep(500);

a.ws.send(JSON.stringify({ t: "arena", arenaId: "atrium" } satisfies ClientMsg));
a.ws.send(JSON.stringify({ t: "start" } satisfies ClientMsg));
await sleep(800);
check(a.match !== null && b.match !== null, "host started; both players got the match");
check(a.match?.setup.arenaId === "atrium", "arena chosen by host is used");

const bots = [a, b];
const ping = setInterval(() => {
  for (const bot of bots) bot.ws.send(JSON.stringify({ t: "ping", c: performance.now() } satisfies ClientMsg));
}, 1000);
const loop = setInterval(() => {
  for (const bot of bots) bot.match?.update(() => script(bot.you, bot.match!.localFrame));
}, 1000 / 60);
await sleep(FIGHT_MS);
clearInterval(loop);
clearInterval(ping);

for (const bot of bots) {
  const st = bot.match!.stats;
  console.log(
    `${bot.name}: confirmed=${st.confirmedFrame} ping=${st.pingMs.toFixed(0)}ms ahead=${st.aheadFrames} sent=${st.inputsSent} syncChecks=${st.syncChecks} heals=${st.heals}`,
  );
  check(st.confirmedFrame > 60 * (FIGHT_MS / 1000) * 0.8, `${bot.name}: server ran ~60 frames/s`);
  check(st.syncChecks >= 3, `${bot.name}: compared with server snapshots (${st.syncChecks})`);
  check(st.heals === 0, `${bot.name}: never drifted from the server`);
  check(st.inputsSent < st.confirmedFrame / 4, `${bot.name}: buttons sent only on change (${st.inputsSent})`);
}
const hp = a.match!.confirmed.state.fighters.map((f) => f.health);
console.log(`health after fight: ${hp.join(" / ")}`);
check(hp.some((h) => h < MAX_HEALTH), "the bots actually hit each other");

a.ws.send(JSON.stringify({ t: "endMatch" } satisfies ClientMsg));
await sleep(600);
check(a.ended && b.ended, "host ended the fight for everyone");
a.ws.close();
b.ws.close();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
