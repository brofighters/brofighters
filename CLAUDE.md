# CLAUDE.md — LF2-style PvP Brawler

This file is the project context for Claude Code. Read it at the start of every session.

## What we are building

A 2.5D multiplayer brawler in the spirit of **Little Fighters 2** (NOT Street Fighter — this is a loose, chaotic, free-movement brawler, not a frame-perfect 1v1 fighter). Up to 10 fighters in a free-for-all. Each fighter is one of our real friends (we supply the sprites). Browser-based so we can share a URL.

Combat model: discrete key-combo specials (e.g. block+forward+attack), NOT motion inputs (no quarter-circles). **Special-move input format (decided 2026-07-09, directions narrowed 2026-07-10): every special is `block + [forward/up/down] + [attack or jump]` — `back` is not used for specials. See SPECIALS.md for the format spec and the per-character move plan.** Moves: walk, jump, punch, block, simple combos (punch-punch-punch), and 3-4 special moves per character triggered by short input sequences. (LF2 fidelity: 3 action buttons — Attack/Jump/Defend — so there is intentionally NO dedicated kick button. Kicks were removed; if reintroduced later they should come from Attack contextually, e.g. a jump+attack flying kick.)

**Combat feel rules (decided by Galvin 2026-12-07) — these override older notes:**
- **Commitment, LF2-style.** Moves are slower and readable. Every attack has a
  visible wind-up, and a move that misses leaves you stuck in recovery. Nothing
  may be spammable back-to-back with no downside.
- **Specials cost MP.** Every fighter has an MP (energy) bar; each special spends
  MP and cannot fire without enough. MP refills slowly over time.
- **No auto-facing.** A fighter faces the direction the player last pressed
  (left/right). The engine never turns a fighter toward an opponent on its own.
  "Forward" in a special input means the direction the fighter is facing.
- **Sprites are drawn at one size.** No scaling by field position, and every
  frame of a character is packed at the same scale as that character's idle.
- **One swing hits everyone it touches** (decided by Galvin 2026-12-08, for
  versus and story mode alike). A punch or special damages every fighter its
  hitbox overlaps, each of them once per swing. Until TASKS.md task S1 is
  built the engine still stops at the first fighter hit.

The work list that implements these lives in TASKS.md.

## Scope right now: PvP only, local couch multiplayer

We are building **versus mode only, running locally on one machine for in-person play sessions**. Multiple players on one screen using game controllers (plus keyboard for testing). This proves the combat feels good before we add anything else.

**Online play — APPROVED 2026-12-07.** Up to 8 players per room, PC and phone
browsers, no installer, hosted on Cloudflare Workers + Durable Objects (free plan).
Full spec and free-plan budget in **ONLINE.md** — read it before any network work.

**Phone mode — APPROVED 2026-12-07** (Galvin lifted the PC-only rule). On-screen
touch buttons for online play on phones, landscape full screen. Spec and build
brief in **MOBILE.md**.

**Do NOT build yet** (these come later, do not write code or stubs for them now beyond the architecture hooks described below):
- Weapons or item pickups
- Sound effects polish, menus beyond a basic character select
  (Background music is APPROVED 2026-12-07 — rules in AUDIO.md.)

**Stage mode (Level 1-1, "Story Mode") — design approved 2026-07-10, build planned
2026-12-08.** The full spec lives in LEVEL-1-1.md (rewritten 2026-12-08 to match
today's game): co-op beat-em-up stage vs RI-uniform student baddies and a teacher
mini-boss. Galvin's decisions (2026-12-08): online co-op in the first version, the
whole room plays (up to 8), a knocked-out friend stays out until the level ends.
Enemy AI must be deterministic and its only output is an InputState; it runs
inside `step()` (see the spec's architecture rules). The build is split into tasks
S1-S8 in TASKS.md, each run in its own session when Galvin starts it. Do not build
stage mode or enemy AI outside those tasks.

## NON-NEGOTIABLE architecture constraints

These are good design on their own, and as a bonus they keep optional authoritative-server online play possible later WITHOUT a rewrite. Honor them from the first commit.

1. **Deterministic simulation.** The entire game state advances through a single `step(inputs)` function at a fixed logic timestep (60 Hz). Given the same starting state and the same inputs, it must always produce the same result. No reliance on render framerate, wall-clock time, or unseeded randomness. If randomness is needed, use a seeded PRNG that is part of the simulation state.

2. **Input-driven.** Each logic tick, the simulation consumes a map of `{ playerId: InputState }` and nothing else. All state changes originate from inputs fed into `step()`. Nothing outside the input map may mutate game state.

3. **Simulation / rendering fully separated.** The simulation module has zero DOM or rendering dependencies and could run headless (e.g. later on a Node server). The renderer only READS simulation state and draws it; it never writes to it. The renderer may interpolate between ticks for smoothness.

4. **N entities, never P1/P2.** Model fighters as a list of N entities from the start. Never hardcode two-player assumptions anywhere.

5. **2.5D coordinates.** Every fighter has `(x, depth, height)`: x is left/right, depth is up/down on the field (movement toward/away), height is for jumps. Hit detection is proximity in x AND depth, plus height overlap. Render order is sorted by depth (greater depth drawn behind).

## Tech stack

- **Language:** TypeScript
- **Client:** HTML5 Canvas (2D), bundled with Vite
- **Simulation:** a standalone, dependency-free TS module (`/src/sim/`) that can run in browser or Node
- **Online (approved 2026-12-07):** Cloudflare Workers + Durable Objects (one object per room), replacing the earlier Node/Railway idea. Clients send inputs (only on change), the room runs the same `step()` sim as the authority and broadcasts state; clients use prediction + interpolation. See ONLINE.md.

## Character data format

Characters are DATA, not code. The engine reads a character definition; adding a fighter should mean adding a sprite sheet + a data file, no engine changes. Sketch the schema as JSON, roughly:

```
{
  "id": "string",
  "name": "string",
  "spriteSheet": "path",
  "frames": [ { "id", "spriteRect", "durationTicks", "hitboxes": [...], "hurtboxes": [...] } ],
  "states": { "idle": {...}, "walk": {...}, "jump": {...}, "punch": {...}, "kick": {...}, "block": {...}, "hit": {...}, "knockdown": {...} },
  "specials": [ { "name", "inputSequence": ["block","back","jump"], "windowTicks", "entryFrame" } ]
}
```
Refine this as you build, but keep it data-driven and document the final shape in a `CHARACTERS.md`.

## MILESTONE 1 — build this now

Goal: two or more fighters can hit each other in the same room and it feels like a fight.

Deliver, in order:
1. Project scaffold: Vite + TypeScript, a fixed-timestep game loop with the sim/render split described above.
2. The `step(inputs)` simulation core: fighter entities with `(x, depth, height)`, gravity, ground collision, movement, jumping.
3. State machine per fighter: idle, walk, jump, punch, kick, block, hitstun, knockdown.
4. Sprite animation system driven by frame data (use coloured placeholder rectangles until real sprites exist).
5. Hitbox/hurtbox collision and hit resolution (damage, hitstun, basic knockback in x/depth).
6. Input layer supporting **game controllers via the browser Gamepad API** (each connected pad = one player) plus a keyboard fallback for solo testing. Map each player's inputs into the `step()` input map. Build for N players, not two.
7. ONE fully working reference character loaded from a data file, with punch, kick, block, a 3-hit combo, and one special move (block+back+jump).
8. A bare character-select stub and a round flow (health to zero = round over, reset).

When Milestone 1 runs and feels good, stop and report. Next milestones (more characters, then feel/balance polish) come after. Online play is now approved — see ONLINE.md.

## Working style for Claude Code

- Keep the simulation pure and testable. Where practical, add a quick headless test that runs `step()` over a fixed input sequence and asserts deterministic output — this is our future netcode insurance.
- Small commits per milestone sub-step.
- Flag immediately if any requested feature would violate the architecture constraints above.
