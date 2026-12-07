// One-off data migration for TASKS.md Task 5 (slower pace + commitment).
// Rewrites every src/sim/characters/*.json in place, keeping each file's own
// 2-space layout and line endings. Safe to re-run: every change checks the
// old value first, and the special-move rules are "at least" rules.
//
//   node scripts/retime-task5.mjs
//
// What it does (numbers from TASKS.md Task 5, recorded in BALANCING.md):
//  - movement fields: walk 3.0, depth walk 2.0, run 5.0, jump velocity 11.5,
//    forward-jump speed 4.0, dash-jump distance multiplier (keeps the dash the
//    same length on screen now that the normal jump is shorter)
//  - walk frames 6 -> 8 ticks, run frames 4 -> 5 ticks (feet keep pace)
//  - punch startup / recovery
//  - every special: >= 14 ticks before its first hit frame, >= 30 ticks after
//    its last hit frame. Wind-up is a NEW frame placed before the move when
//    the move launches itself (impulse) before it hits, so the launch and
//    the arc to the hit are unchanged. Extra recovery is a NEW frame that
//    also cancels the move's leftover forward speed, so the fighter stands
//    still for it instead of sliding further than before.
//  - utility specials with no hit frame (Flash, River Bluff) keep their
//    instant start; their recovery is counted from their last launch frame.
//
// New frames copy their neighbour's sprite. When that neighbour is listed in
// scripts/sprite_manifests/<id>.json the new frame is added there with the
// same pose, so a future sprite rebuild keeps them in step.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHAR_DIR = path.join(ROOT, "src", "sim", "characters");
const MANIFEST_DIR = path.join(ROOT, "scripts", "sprite_manifests");

const MIN_WINDUP = 14;
const MIN_RECOVERY = 30;
const DASH_MULTIPLIER = 1.72; // see BALANCING.md: dash-jump stays ~141 px

const MOVEMENT = {
  walkSpeedX: [4.2, 3.0],
  walkSpeedDepth: [2.6, 2.0],
  runSpeedX: [6.2, 5.0],
  jumpVelocity: [14, 11.5],
  regularJumpForwardSpeedX: [5.5, 4.0],
  doubleJumpDashDistanceMultiplier: [1.5, DASH_MULTIPLIER],
};

// frame id -> [old ticks, new ticks]
const PUNCH = {
  p1_0: [3, 5],
  p1_2: [6, 8],
  p2_0: [3, 5],
  p2_2: [7, 9],
  p3_0: [3, 4],
  p3_1: [3, 5],
  p3_3: [4, 5],
  p3_4: [5, 6],
  p3_5: [8, 11],
};

function readJson(file) {
  const raw = fs.readFileSync(file, "utf8");
  const newline = raw.includes("\r\n") ? "\r\n" : "\n";
  const tail = raw.slice(raw.trimEnd().length);
  return { data: JSON.parse(raw), newline, tail, raw };
}

function writeJson(file, { data, newline, tail }, indent) {
  fs.writeFileSync(file, JSON.stringify(data, null, indent).replace(/\n/g, newline) + tail);
}

const log = [];

for (const name of fs.readdirSync(CHAR_DIR).filter((f) => f.endsWith(".json"))) {
  const file = path.join(CHAR_DIR, name);
  const doc = readJson(file);
  const c = doc.data;
  const frame = (id) => c.frames.find((f) => f.id === id);

  const manifestFile = path.join(MANIFEST_DIR, name);
  let manifest = fs.existsSync(manifestFile) ? readJson(manifestFile) : null;
  if (manifest) {
    const again = JSON.stringify(manifest.data, null, 1).replace(/\n/g, manifest.newline) + manifest.tail;
    if (again !== manifest.raw) {
      console.warn(`${name}: sprite manifest layout not reproducible; add new frames to it by hand`);
      manifest = null;
    }
  }
  const check = JSON.stringify(c, null, 2).replace(/\n/g, doc.newline) + doc.tail;
  if (check !== doc.raw) throw new Error(`${name} is not plain 2-space JSON; not rewriting it`);

  for (const [key, [from, to]] of Object.entries(MOVEMENT)) {
    if (c[key] === from) c[key] = to;
  }
  for (const f of c.frames) {
    if (/^walk\d+$/.test(f.id) && f.durationTicks === 6) f.durationTicks = 8;
    if (/^run\d+$/.test(f.id) && f.durationTicks === 4) f.durationTicks = 5;
  }
  for (const [id, [from, to]] of Object.entries(PUNCH)) {
    const f = frame(id);
    if (f && f.durationTicks === from) f.durationTicks = to;
  }

  /** Add a frame copying `src`'s sprite, right next to it in the frames list. */
  function addFrame(src, id, durationTicks, impulse, before) {
    const nf = { id, spriteRect: [...src.spriteRect] };
    if (src.placeholderColor) nf.placeholderColor = src.placeholderColor;
    nf.durationTicks = durationTicks;
    if (impulse) nf.impulse = impulse;
    const at = c.frames.indexOf(src) + (before ? 0 : 1);
    c.frames.splice(at, 0, nf);
    if (manifest && manifest.data.frames[src.id] && !manifest.data.frames[id]) {
      manifest.data.frames[id] = { ...manifest.data.frames[src.id] };
    }
    return nf;
  }

  // Specials. States sharing an identical frame list (legacy "special" and
  // "special1") are retimed once and both get the new list.
  const done = new Map(); // old frame-list key -> new frame list
  for (const sp of c.specials) {
    for (const stateName of new Set([sp.state, ...(sp.state === "special1" ? ["special"] : [])])) {
      const st = c.states[stateName];
      if (!st) continue;
      const key = st.frames.join(",");
      if (done.has(key)) {
        st.frames = [...done.get(key)];
        continue;
      }
      const ids = [...st.frames];
      const frames = ids.map(frame);
      const hitIdx = frames.map((f, i) => (f.hitboxes?.length ? i : -1)).filter((i) => i >= 0);
      const impIdx = frames.map((f, i) => (f.impulse && !f.id.endsWith("_r") ? i : -1)).filter((i) => i >= 0);
      const utility = hitIdx.length === 0;
      const first = utility ? -1 : hitIdx[0];
      const last = utility ? impIdx[impIdx.length - 1] : hitIdx[hitIdx.length - 1];

      if (!utility) {
        const windup = frames.slice(0, first).reduce((a, f) => a + f.durationTicks, 0);
        if (windup < MIN_WINDUP) {
          const extra = MIN_WINDUP - windup;
          const launchesBeforeHit = impIdx.some((i) => i < first);
          if (launchesBeforeHit) {
            const nf = addFrame(frames[0], `${ids[0].replace(/_\d+$/, "")}_w`, extra, null, true);
            ids.unshift(nf.id);
            frames.unshift(nf);
            log.push(`${c.id} ${sp.name}: new wind-up frame ${nf.id} (${extra} ticks)`);
          } else {
            frames[0].durationTicks += extra;
            log.push(`${c.id} ${sp.name}: ${ids[0]} +${extra} ticks wind-up`);
          }
        }
      }

      // index of the last hit (or, for utility moves, last launch) frame,
      // re-found because a wind-up frame may have been put in front
      const lastIdx = utility
        ? frames.map((f, i) => (f.impulse && !f.id.endsWith("_r") ? i : -1)).filter((i) => i >= 0).pop()
        : frames.map((f, i) => (f.hitboxes?.length ? i : -1)).filter((i) => i >= 0).pop();
      const recovery = frames.slice(lastIdx + 1).reduce((a, f) => a + f.durationTicks, 0);
      if (recovery < MIN_RECOVERY) {
        const extra = MIN_RECOVERY - recovery;
        const leftoverX = frames.reduce((a, f) => a + (f.impulse?.x ?? 0), 0);
        const tailFrame = frames[frames.length - 1];
        if (leftoverX !== 0) {
          const nf = addFrame(tailFrame, `${ids[0].replace(/_(w|\d+)$/, "")}_r`, extra, { x: -leftoverX }, false);
          ids.push(nf.id);
          frames.push(nf);
          log.push(`${c.id} ${sp.name}: new recovery frame ${nf.id} (${extra} ticks, stops ${leftoverX} px/tick slide)`);
        } else {
          tailFrame.durationTicks += extra;
          log.push(`${c.id} ${sp.name}: ${tailFrame.id} +${extra} ticks recovery`);
        }
      }

      done.set(key, ids);
      st.frames = ids;
    }
  }

  writeJson(file, doc, 2);
  if (manifest) writeJson(manifestFile, manifest, 1);
}

console.log(log.join("\n") || "nothing to change (already retimed)");
