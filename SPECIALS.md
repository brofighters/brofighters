# SPECIALS.md — Special-move input format & per-character move plan

**Status (2026-07-10): implemented.** All 30 moves below are live in the character
JSON files and covered by `test/specials.test.ts` (each move is fired via its real
input sequence and, if it deals damage, verified to land). Three moves shipped as
simplified versions — see "Simplified on implementation" at the bottom.

## Input format (decided by Galvin, 2026-07-09; narrowed 2026-07-10)

Every special move is a **3-button combination**:

```
block + [forward / up / down] + [attack OR jump]
```

- **`back` is not used for specials** (Galvin's call, 2026-07-10) — only
  `forward`, `up`, `down`. `forward` is relative to the way the fighter is
  facing; the engine handles that automatically.
- That's 6 possible combos per character (3 directions x 2 buttons), so up to
  6 specials without ever clashing. The two moves that originally used `back`
  were reassigned: Template Guy's **Rising Fist** is now `block+up+jump`, and
  All-In Bay's **River Bluff** is now `block+down+jump`.
- **Taps, not holds (decided by Galvin 2026-12-07, replaces the earlier
  "block must be HELD" rule — holding block is hard on phone buttons).** Each
  button is a quick tap: block, then direction, then attack/jump. Nothing has
  to be held. Holding block the whole time still works too.
- **The whole sequence must land within 0.5 seconds** (`windowTicks: 30`),
  from the first tap (block) to the last (attack/jump).
- **Exact order, no extra taps in between.** The three taps must be the last
  three button presses, in order. `block, up, up, attack` does NOT fire the
  `block+up+attack` move, and neither does `block, forward, up, attack`.
  Releasing a button is not a tap, and holding a direction down does not
  repeat it. Buttons pressed on the very same frame count in the format's
  order (block first, then direction, then attack/jump), so pressing two of
  them together is fine.
- "forward" means the way the fighter is facing when the direction is tapped.
  There is no auto-facing: you face the last left/right you pressed. Tapping
  the opposite way counts as `back` (which no special uses), so to fire a
  special the other way, turn first, then do the sequence.
- The engine already supports this format: each special in a character's JSON lists
  its `inputSequence`, e.g. `["block", "forward", "punch"]`. No engine changes needed
  to add more specials — only character data + animation frames. (`back` remains a
  valid token in the engine's command-buffer vocabulary for other uses; it's just
  excluded from special-move design by convention.)
- Every hitbox hits **every** fighter it touches, each once per swing (crowd-hit
  rule, task S1, 2026-12-08). Moves described below as "hits both sides" really
  can hit fighters on both sides at once, as long as their hitboxes reach there.

## MP cost (decided by Galvin 2026-12-07; first-pass numbers, Task 4)

Every special spends **MP** (the thin blue bar under the health bar). Each
fighter has 0-100 MP, starts every round full, refills 1 MP every 12 ticks
(about 5 per second), and gets +3 MP each time a normal punch lands unblocked
(once per swing, however many fighters that punch hits).
Knobs: BALANCING.md "MP (energy for specials)".

- The cost is paid the moment the move starts.
- **Not enough MP: the special does not come out.** The final button acts as
  if block were not part of it: attack gives the normal punch, jump gives the
  normal jump. The refused input is thrown away, so it can't fire by itself a
  moment later once the bar refills.
- Each move's cost is its `mpCost` in the character's JSON and is shown on the
  Move List screen.

| Move | MP |
| --- | --- |
| Move 1 (`special1`) — every character | 20 |
| Move 2 (`special2`) — every character | 30 |
| Move 3 (`special3`) — every character | 40 |
| Yao's **Flash** (move 2, zero-damage utility) | 15 |
| All-In Bay's **River Bluff** (move 3, zero-damage utility) | 15 |
| Template Guy's **Rising Fist** | 20 |

So a full bar buys move 1 + move 2 + move 3 back to back (90 MP), and then
there's a wait of a few seconds before the next one. MP keeps refilling while
a special plays (Galvin's call, 2026-12-07), so at normal speed a cheap 4th
move can still come out.

## Art status

Each character sheet currently has **two** unique effect animations:

- **Row 12** ("special" art, 3 frames) — wired to the current special.
- **Row 11** ("dash attack" art, 6 frames) — wired to the dash-jump attack.

So per character: move #1 below can reuse row 12, move #2 can often reuse row 11,
and move #3 needs **new sprite art** before it can ship. Moves that need art are
marked *(needs art)*.

## Recommended moves (3 per character)

### Baller Bin — oil trader
| Move | Input | What it does |
| --- | --- | --- |
| Oil Futures | block + forward + attack | Hurls his barrel forward — mid-range knockdown hit (row 12 art). |
| Crude Roll | block + forward + jump | Sends a rolling barrel along the ground that knocks down the first fighter it touches (row 11 art). |
| Market Crash | block + down + attack | Slams the barrel down: oil-slick shockwave hits both sides, short-range knockdown. *(needs art)* |

### Dotard Yao — gamer
| Move | Input | What it does |
| --- | --- | --- |
| Last Hit | block + forward + attack | A single delayed heavy poke — slow startup, big damage, knockdown (row 12 art). |
| Flash | block + forward + jump | Instant short teleport-dash past the opponent — escape/cross-up tool, no damage (row 11 art). |
| Rage Quit | block + down + attack | Slams the keyboard: lightning burst around him, hits both sides. *(needs art)* |

### Radio Yap — radiologist
| Move | Input | What it does |
| --- | --- | --- |
| X-Ray Burst | block + up + attack | Vertical energy beam above him — anti-air, beats jump-ins (row 12 art). |
| Contrast Injection | block + forward + attack | Fast long-reach jab with extra-long hitstun — combo starter (row 11 art). |
| Full Body Scan | block + down + attack | Radiation pulse hitting both sides, low damage but knocks down. *(needs art)* |

### Gastro Sian — gastroenterologist
| Move | Input | What it does |
| --- | --- | --- |
| Scope Sweep | block + forward + attack | Endoscope whip — the longest normal-height reach in the game (row 12 art). |
| Gut Punch | block + down + attack | Low sweeping hit, guaranteed knockdown (row 11 art). |
| Probe Launch | block + forward + jump | Leaping lunge that drags the victim back with him. *(needs art)* |

### Lawyer VD later — lawyer
| Move | Input | What it does |
| --- | --- | --- |
| Verdict Dealer | block + forward + attack | Gavel slam — heavy overhead, knockdown (row 12 art). |
| Subpoena | block + forward + jump | Fast paper-serve dash: low damage but very long hitstun ("you've been served") (row 11 art). |
| Objection! | block + up + attack | ~~Counter stance~~ **Shipped as:** a fast anti-air poke (placeholder art) — see "Simplified on implementation" below. |

### Lossy — finance bro
| Move | Input | What it does |
| --- | --- | --- |
| Compound Interest | block + forward + attack | 3-hit sequence where each hit does more damage than the last (row 12 art). |
| Margin Call | block + down + attack | Ground shockwave both sides, knockdown (row 11 art). |
| Moon Shot | block + up + jump | Rocket uppercut — big launch, whiffing leaves him wide open. *(needs art)* |

### Lewd — vibe coder
| Move | Input | What it does |
| --- | --- | --- |
| Vibe Deploy | block + forward + attack | Ships a buggy-code projectile that floats forward slowly (row 12 art). |
| Force Push | block + forward + jump | `git push --force`: shove with huge knockback, low damage (row 11 art). |
| Hotfix | block + down + attack | ~~Self-heal~~ **Shipped as:** a quick low-damage jab (placeholder art) — see "Simplified on implementation" below. |

### Pope Benedict Max — holy doctor
| Move | Input | What it does |
| --- | --- | --- |
| Divine Diagnosis | block + up + attack | Pillar of light above him — anti-air knockdown (row 12 art). |
| Excommunicate | block + forward + attack | Banishing palm: modest damage, enormous horizontal knockback (row 11 art). |
| Miracle Cure | block + down + jump | ~~Self-heal~~ **Shipped as:** a modest damaging attack (placeholder art) — see "Simplified on implementation" below. |

### Dentist Ivan — dentist
| Move | Input | What it does |
| --- | --- | --- |
| Root Canal | block + forward + attack | Drill rush — multi-hit grinding attack that carries him forward (row 12 art). |
| Extraction | block + up + attack | Rising uppercut that "pulls the tooth" — launcher, knockdown (row 11 art). |
| Anaesthesia | block + down + attack | Numbing mist: almost no damage but the longest hitstun in the game. *(needs art)* |

### All-In Bay — poker shark
| Move | Input | What it does |
| --- | --- | --- |
| All-In | block + forward + attack | High-risk shove: the biggest single-hit damage of any special, but very long recovery on whiff (row 12 art). |
| Card Fan | block + up + attack | Fan of cards thrown upward — multi-hit anti-air (row 11 art). |
| River Bluff | block + down + jump | Duck-feint, hops back, then instantly lunges forward — bait-and-punish tool. *(needs art)* |

### Template Guy (dev reference character)
Keeps the current **Rising Fist** (block + up + jump) plus whatever is being
prototyped — he's the test bench, not a real fighter.

## Damage/knockback reference (as implemented 2026-07-10)

Tuned against the existing punch scale (punch1 6dmg, punch2 7dmg, punch3 12dmg) and
the old Rising Fist special (16dmg, knockdown). Rough tiers used across all 30 moves:

- **Poke / combo starter** — 6-10 damage, long hitstun, no knockdown.
- **Heavy finisher** — 13-22 damage, knockdown, real hitstun + knockback.
- **All-In (Baller Bin's biggest hit)** — 28 damage, the hardest single hit in the
  game on purpose; long recovery (18-tick extra whiff punish) balances it.
- **Utility (no damage)** — Flash, River Bluff: pure repositioning, zero hitbox, so
  they can never deal or trade damage.

Exact numbers live in each character's JSON (`sp_1`/`b1_1`/`c1_1` hitboxes) — this
file won't restate all 30; read the JSON or `test/specials.test.ts` for current values.
Numbers are a first pass, not final — expect a BALANCING.md tuning round after
playtesting.

## Animation reuse (as implemented)

Every character got 3 new animation states (`special1`/`special2`/`special3`):

- **Move 1** reuses the existing 3-frame "special" art (the old Rising Fist windup/
  hit/recovery frames), retuned per character.
- **Move 2** reuses the 6-frame "dash attack" art row, but on **new frame IDs**
  (`b1_0`..`b1_5`) — kept separate from the dash-jump attack's own frames so tuning
  one never affects the other.
- **Move 3** ("needs art" in the table above) ships today on **placeholder frames**
  (zero-size sprite rect), which the renderer already falls back to a colored box
  for — same behavior as a character with no sprite sheet at all. These need real
  sprite art before they'll look like anything but a rectangle.

## Simplified on implementation (2026-07-10)

Three moves needed sim mechanics that don't exist yet (a counter-hit system, a
self-heal system). Rather than block the other 27 moves on new engine work, these
three shipped as plain attacks with the same input/art slot, flavor text updated
to match what they actually do now:

- **Lawyer's Objection!** (was: punish-on-hit counter stance) → now a fast anti-air
  poke, same input (block+up+attack).
- **Lewd's Hotfix** (was: self-heal) → now a quick low-damage jab, same input
  (block+down+attack).
- **Pope Benedict Max's Miracle Cure** (was: self-heal) → now a modest damaging
  attack, same input (block+down+jump).

If you want the real counter/heal versions later, that's a small, contained sim
change (a "punish window" flag on a state, and a health-restore field on a hitbox
or state) — flag it and it can be scoped separately.

---

## Air attacks (2026-12-10)

Punch during a regular jump commits to the character's optional `airAttack`
state (reverses TASKS.md A2 "no air punch"). Every bro + Template Guy has
one: `air_0..air_2` reuse the punch-row spriteRects (no new art), one
downward-reach hitbox on `air_1` (6 dmg, 12 hitstun, kb 3×0 — same numbers
as a ground punch; the reach is the point: hh:64 hits grounded opponents
across the whole jump arc). Control-locked, no `next` — the last frame
holds until landing returns to idle. One hit per swing (crowd-hit rule).
RI enemies have no `airAttack` (and no jump state), so they keep ignoring
the button; the dash-jump attack (`doubleJumpAttack`) is unchanged and
takes precedence during a dash.

## Special-move feedback (2026-12-10)

Activating any special makes it unmissable: the sim stamps a 45-tick
countdown + the move's name on the fighter; the renderer draws an expanding
ring, an inner flash, the move name in a banner above the head, a pulsing
aura at the feet while the special state lasts, and a short screen shake on
activation (HUD stays steady). Pure presentation — the sim never reads the
fields back, so determinism and online replay are untouched.
