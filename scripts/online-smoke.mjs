// Headless check of the room server (phase 1: lobby). Run against local
// `npm run dev:cf` (default) or the live site:
//   node scripts/online-smoke.mjs                       -> http://127.0.0.1:8787
//   node scripts/online-smoke.mjs https://brofighters.galvingames.workers.dev
// Exits non-zero on the first failed check. Needs Node 22+ (global WebSocket).

const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const wsBase = base.replace(/^http/, "ws");
let failures = 0;

function check(cond, label) {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) failures++;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Opens a player socket; collects messages; resolves once open. */
function player(code, name, characterId = "brawler") {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/api/rooms/${code}/ws`);
    const p = { ws, name, msgs: [], closed: false, last: (t) => [...p.msgs].reverse().find((m) => m.t === t) };
    ws.onmessage = (ev) => p.msgs.push(JSON.parse(ev.data));
    ws.onclose = () => (p.closed = true);
    ws.onerror = (e) => reject(e);
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: "hello", name, characterId }));
      resolve(p);
    };
  });
}

async function createRoom() {
  const res = await fetch(`${base}/api/rooms`, { method: "POST" });
  return (await res.json()).code;
}

const code = await createRoom();
check(/^[ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/.test(code), `room code looks right (${code})`);

const players = [];
for (let i = 1; i <= 8; i++) players.push(await player(code, `P${i}`));
await sleep(600);
check(players.every((p) => p.last("welcome")), "all 8 players welcomed");
const seats = players.map((p) => p.last("welcome")?.you).sort((a, b) => a - b);
check(JSON.stringify(seats) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8]), `seats are 1..8 (${seats})`);
check(players.every((p) => p.last("lobby")?.players.length === 8), "everyone sees 8 in the lobby");
check(players[0].last("lobby")?.players.find((x) => x.name === "P1")?.host === true, "first joiner is host");

const ninth = await player(code, "P9");
await sleep(500);
check(ninth.last("error")?.reason === "full", "9th player told the room is full");
check(ninth.closed, "9th player disconnected");

players[2].ws.send(JSON.stringify({ t: "pick", characterId: "lawyer-vd" }));
await sleep(400);
check(players[7].last("lobby")?.players.find((x) => x.name === "P3")?.characterId === "lawyer-vd", "bro pick shows for others");

players[3].ws.send(JSON.stringify({ t: "pick", characterId: "not-a-real-bro" }));
await sleep(400);
check(players[0].last("lobby")?.players.find((x) => x.name === "P4")?.characterId !== "not-a-real-bro", "unknown bro rejected");

players[0].ws.close();
await sleep(600);
const after = players[1].last("lobby")?.players ?? [];
check(after.length === 7 && !after.some((x) => x.name === "P1"), "leaver removed for everyone");
check(after.find((x) => x.name === "P2")?.host === true, "host passes to next player");

const late = await player(code, "Late");
await sleep(500);
check(late.last("welcome")?.you === 1, "newcomer takes the free seat 1");

const bogus = await player("ZZZZ", "Lost");
await sleep(500);
check(bogus.last("error")?.reason === "notFound", "unknown code says room not found");

for (const p of [...players.slice(1), late]) p.ws.close();
await sleep(800);
const afterEmpty = await player(code, "Again");
await sleep(500);
check(afterEmpty.last("error")?.reason === "notFound", "empty room is wiped (code reusable)");

console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
