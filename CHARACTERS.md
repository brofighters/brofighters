# CHARACTERS.md — Fighter data format

Characters are **data, not code**. The engine reads a character definition; adding a
fighter means adding a sprite sheet + a `<name>.json` data file and registering it in
[`src/sim/characters/index.ts`](src/sim/characters/index.ts). No engine changes.

The authoritative TypeScript types live in
[`src/sim/characters/types.ts`](src/sim/characters/types.ts). This document explains
the shape and the conventions. Only **sim-relevant** fields affect gameplay; sprite
fields (`spriteSheet`, `spriteRect`) are read by the renderer only — the simulation
never touches an image.

## Coordinate & box conventions

The world is 2.5D: `(x, depth, height)`.

- **x** — left/right.
- **depth** — field near/far. Higher depth = nearer the camera, drawn in front.
- **height** — vertical (jumps). Ground is `height = 0`.

All boxes are expressed in the fighter's **local space**, relative to its origin
(the point between its feet), as **half-extents** plus an offset:

| field | meaning |
| ----- | ------- |
| `x`   | forward offset from origin. **Mirrored by facing** (+x is always "in front"). |
| `z`   | depth offset from origin. |
| `h`   | height offset from the feet (positive = up). |
| `w`   | half-width along x. |
| `d`   | half-extent along depth. |
| `hh`  | half-extent along height. |

A hit lands when an attacker **hitbox** overlaps a victim **hurtbox** in x **and**
depth **and** height (3-axis AABB test).

## Top-level schema

```jsonc
{
  "id": "brawler",            // unique key
  "name": "Template Guy",     // display name
  "portrait": "/assets/icons/template-guy-cutout.png", // character-select portrait
  "spriteSheet": null,        // renderer-only; null => coloured placeholder
  "placeholderColor": "#f0f0f0", // optional, renderer-only; whole-character placeholder colour
  "body": { "w": 22, "d": 16, "h": 58 },   // half-extents; default hurtbox + footprint
  "maxHealth": 500,           // optional; falls back to MAX_HEALTH
  "walkSpeedX": 3.0,          // optional; sim units per tick (x)
  "walkSpeedDepth": 2.0,      // optional; sim units per tick (depth)
  "runSpeedX": 5.0,           // optional; double-tap run speed
  "jumpVelocity": 11.5,       // optional; initial upward height velocity
  "regularJumpForwardSpeedX": 5.5,     // optional; normal forward jump movement
  "regularJumpForwardSpeedDepth": 2.4, // optional; normal diagonal jump depth
  "doubleJumpDashSpeedX": 6.875,       // optional; dash-jump forward speed
  "doubleJumpDashSpeedDepth": 3,       // optional; dash-jump depth speed
  "doubleJumpDashHeight": 5,           // optional; dash-jump starting height velocity
  "doubleJumpDashGravity": 0.36,       // optional; lower = flatter/longer dash arc
  "doubleJumpDashDistanceMultiplier": 1.72, // optional; x distance vs normal forward jump

  "frames":   [ /* Frame[]  */ ],
  "states":   { /* name -> StateDef */ },
  "combos":   { /* key  -> [stateName, ...] */ },
  "specials": [ /* Special[] */ ],
  "ai":       { /* AiParams, enemies only */ }
}
```

### Frame

A single animation frame with its timing and active boxes.

```jsonc
{
  "id": "p1_1",
  "spriteRect": [0, 0, 0, 0],   // [sx,sy,sw,sh] into the sheet (renderer-only)
  "durationTicks": 4,            // how long this frame is shown (60 Hz ticks)
  "hitboxes":  [ /* HitBox[] — active ONLY while this frame shows */ ],
  "hurtboxes": [ /* Box[]    — overrides the default body hurtbox for this frame */ ],
  "impulse":   { "x": 4, "h": 9, "z": 0 },  // one-shot velocity kick on frame entry
  "cancelInto": ["punch2"]       // moves this frame may cancel into (combo window)
}
```

If a frame has no `hurtboxes`, the default body box is used. A frame's `hitboxes` are
active **only** during that frame, giving you startup / active / recovery timing by
splitting an attack across frames.

### HitBox

A `Box` (the 6 fields above) plus combat properties:

```jsonc
{
  "x": 42, "z": 0, "h": 72, "w": 20, "d": 18, "hh": 16,
  "damage": 6,
  "hitstun": 12,       // ticks the victim is stunned
  "knockbackX": 3,     // pushback along attacker's forward x
  "knockbackH": 0,     // launch (upward height velocity)
  "knockdown": false   // if true, victim is knocked down instead of stunned
}
```

### StateDef

A named state = an animation + behaviour. Required engine state keys:
`idle`, `walk`, `jump`, `block`, `hit`, `knockdown`. Attacks are additional states.

```jsonc
{
  "frames": ["p1_0", "p1_1", "p1_2"],   // ordered frame ids
  "loop": false,         // true = repeat (idle/walk/jump); false = play once
  "control": "locked",   // "free" = player can move/act; "locked" = committed
  "attack": true,        // frames in this state carry hitboxes
  "next": "idle",        // state entered when a non-looping animation ends
  "counter": { ... },    // optional; see Counter-hit below
  "heal": { ... }        // optional; see Self-heal below
}
```

#### Counter-hit (optional `counter`)

A state with a `counter` absorbs the first hit that lands on it within
`windowTicks` of entering the state. The absorbed hit deals no damage
(`chipDamage` optional, clamped so it can never kill the holder), the attacker
immediately takes the `punish` hit (same fields as a HitBox minus position),
and the counter state cancels to `counter.next` (defaults to the state's own
`next`). One counter per activation — after it fires, later hits in the same
activation land normally. Works regardless of facing; it is not a block.

```jsonc
"counter": {
  "windowTicks": 14,     // ticks from state entry the counter stays armed
  "chipDamage": 0,       // optional; damage the holder still takes (min 1 HP)
  "punish": {
    "damage": 20,
    "hitstun": 26,
    "knockbackX": 5,
    "knockbackH": 6,
    "knockdown": false   // optional; forces a knockdown
  },
  "next": "idle"         // optional; follow-up state on absorb
}
```

#### Self-heal (optional `heal`)

A state with a `heal` restores health once per activation, when its animation
reaches frame `atFrame` (default 0). Healing never exceeds the character's max
health. Pure utility — pair it with hitbox-free frames for a committed heal.

```jsonc
"heal": { "amount": 50, "atFrame": 1 }
```

### combos

A combo chain maps an input key to an ordered list of attack states. Pressing the same
button again during a frame whose `cancelInto` lists the next state advances the chain.

```jsonc
"combos": { "punch": ["punch1", "punch2", "punch3"] }
```

### Special

Discrete **key-combo** specials (LF2-style — no motion inputs). Tokens are matched in
order from the player's command buffer within `windowTicks`. Direction tokens are
**facing-relative**: `forward` / `back` resolve against the fighter's current facing.

Valid tokens: `forward`, `back`, `up`, `down`, `jump`, `punch`, `kick`, `block`.

```jsonc
{
  "name": "Rising Fist",
  "inputSequence": ["block", "up", "jump"],
  "windowTicks": 30,
  "mpCost": 20,
  "state": "special"
}
```

`mpCost` (required, added 2026-12-07) is the MP the move spends when it starts.
A fighter with less MP than this can't use the move; the final button then
does the normal punch / jump instead. Costs per move are listed in SPECIALS.md,
MP refill/gain knobs in BALANCING.md.

### placeholderColor (added 2026-12-09, task S2)

Optional, renderer-only. The colour the whole character is drawn in while it
has no sprite sheet. Today the renderer still colours placeholders by player
slot; story mode's renderer (task S4) reads this field. A frame-level
`placeholderColor` also exists for per-frame tints.

### ai (added 2026-12-09, task S2)

Optional. Only enemies have it, and a fighter spawned from a character with an
`ai` block is AI-controlled: `step()` asks the brain (`src/sim/ai.ts`, built in
task S5) for its buttons every tick, and the fighter carries brain memory in
`Fighter.ai`. One brain reads these numbers; there is no per-enemy code.
Meanings (LEVEL-1-1.md "Enemy brain"):

| Field | Meaning |
| --- | --- |
| `thinkTicks` | re-decide every N ticks |
| `attackRangeX` / `attackRangeDepth` | close enough to punch |
| `attackChance` | % per decision when in range |
| `blockChance` | % per decision when in range |
| `comboHits` | how many punches of its chain it presses |
| `retreatTicks` | backs off this long after finishing a string |
| `runRangeX` | runs when further than this in x (0 = never) |
| `reactBlockChance` | % to block when its target starts an attack within 100 |
| `specialRangeX` | optional `[min, max]`: fires its special in this x band when MP allows |

### Enemies (story mode)

`ri-student.json`, `ri-prefect.json`, `ri-teacher.json` are ordinary character
files plus `ai`, built from `brawler.json`'s frame map with unused states
dropped (no jump, no dash). They are registered in `ENEMIES`, not
`CHARACTERS`, so they never appear in character select, the Move List or the
online lobby. `ALL_CHARACTERS` = bros + enemies, for story-mode states. An
enemy with no run sets `runSpeedX` equal to its walk speed (otherwise a
double-tap would run at the 5.0 default). Numbers: LEVEL-1-1.md "Enemy roster".

### Spawn options: team and health scale

Not character data, but set per fighter at spawn (`SpawnConfig`):
`team` (default -1 = no team; fighters on the same team >= 0 can't hit each
other: story players 0, enemies 1) and `healthScale` (default 1; multiplies
the character's `maxHealth`, e.g. the teacher's per-player boost). The result
is stored on the fighter as `maxHealth`.

## Adding a fighter

1. Author `src/sim/characters/<id>.json` to this schema.
2. (Optional) add a sprite sheet and fill in `spriteSheet` + each frame's `spriteRect`.
   Until then, fighters render as coloured placeholder rectangles.
3. Import and register it in `src/sim/characters/index.ts`.

That's it — no changes to `step()` or the renderer.
