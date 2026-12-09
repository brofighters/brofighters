/**
 * Client entry point. Owns menu flow, input wiring, and the fixed-timestep loop.
 * The simulation still advances only through step(inputs) at a fixed 60 Hz.
 */

import {
  CHARACTER_LIST,
  CHARACTERS,
  ENEMIES,
  ENEMY_TEAM,
  PLAYER_TEAM,
  TICK_DT,
  centeredVersusSpawns,
  createGameState,
  createStageState,
  getStage,
  resetRound,
  step,
  type GameState,
  type SpawnConfig,
} from "./sim/index";
import { InputManager, TOUCH_PLAYER_ID, type PlayerSource } from "./input/inputManager";
import { TouchControls, detectTouchPhone } from "./input/touch";
import {
  DEFAULT_KEYBOARD_CONFIG,
  cloneLayout,
  keyLabel,
  type KeyAction,
  type KeyboardConfig,
} from "./input/keyboard";
import {
  Renderer,
  STAGE_WON_RETURN_TICKS,
  aiPlanLabel,
  cameraFor,
  spriteSheetKey,
  type RenderTransform,
  type PlayerView,
} from "./render/renderer";
import { OnlineScreens } from "./net/onlineScreens";
import type { ClientMatch } from "./net/clientMatch";
import { encodeInput } from "./net/netplay";
import { MusicPlayer } from "./audio/music";

const PLAYER_COLORS = ["#e85d5d", "#5da9e8"];
/** Story Mode has one stage so far (LEVEL-1-1.md); it names its own arena. */
const STORY_STAGE_ID = "level-1-1";
const KEY_CONFIG_STORAGE = "bro-fighters-key-config-v1";
const ASSET_VERSION = "ri-uniforms-20261209";
const W = 960;
const H = 540;

type Screen =
  | "mainMenu"
  | "keyConfig"
  | "characterSelect"
  | "arenaSelect"
  | "storySelect"
  | "play"
  | "moveList"
  | "online";
type UiButton = { id: string; label: string; x: number; y: number; w: number; h: number };
type ConfigField = { player: "p1" | "p2"; action: KeyAction };

interface RosterEntry {
  source: PlayerSource;
  characterId: string;
  color: string;
}

interface ArenaOption {
  id: string;
  name: string;
  imagePath: string;
}

const ARENAS: ArenaOption[] = [
  {
    id: "raffles-institution",
    name: "Raffles Institution",
    imagePath: "/assets/arenas/raffles-institution.png",
  },
  {
    id: "raffles-junior-college",
    name: "Raffles Junior College",
    imagePath: "/assets/arenas/raffles-junior-college.png",
  },
  {
    id: "atrium",
    name: "Atrium",
    imagePath: "/assets/arenas/atrium.png",
  },
  {
    id: "classrooms",
    name: "Classrooms",
    imagePath: "/assets/arenas/classrooms.png",
  },
];

const ACTION_ROWS: { action: KeyAction; label: string }[] = [
  { action: "up", label: "Up" },
  { action: "down", label: "Down" },
  { action: "left", label: "Left" },
  { action: "right", label: "Right" },
  { action: "punch", label: "Attack" },
  { action: "jump", label: "Jump" },
  { action: "block", label: "Defend" },
];

const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new Renderer(canvas);
const input = new InputManager();
const ctx = canvas.getContext("2d")!;

let screen: Screen = "mainMenu";
let buttons: UiButton[] = [];
let roster: RosterEntry[] = [];
let spawns: SpawnConfig[] = [];
let state: GameState | null = null;
let debug = false;
let prevTransforms = new Map<number, RenderTransform>();
let keyConfig = loadKeyConfig();
let draftKeyConfig = cloneConfig(keyConfig);
let awaitingKey: ConfigField | null = null;
let selectedCharacterIndexes = [0, 0];
let selectedArenaIndex = 0;
let selectedMoveListIndex = 0;
/** Story select: is Player 2 (second keyboard layout) in? Phones are always solo. */
let storyP2Joined = false;
/** Seed of the story run being played (random per run, shown in the console and __broGame). */
let storySeed = 0;
/** Screen left edge one tick ago, so the camera can glide between ticks like the fighters do. */
let prevScrollX = 0;
let arenaImage: HTMLImageElement | null = null;
const characterPortraits = new Map<string, HTMLImageElement>();
const spriteSheets = new Map<string, HTMLImageElement>();

input.setKeyboardConfig(keyConfig);
loadImages();

const music = new MusicPlayer(assetUrl);
music.preload("menu");
// Browsers only allow sound after a key press or click (see AUDIO.md).
window.addEventListener("keydown", () => music.unlock(), { capture: true });
window.addEventListener("pointerdown", () => music.unlock(), { capture: true });

window.addEventListener("keydown", handleKeyDown);
canvas.addEventListener("click", handleClick);

const online = new OnlineScreens({
  ctx,
  W,
  H,
  beginMenu,
  drawButton,
  drawSmallHint,
  roundRect,
  portraits: characterPortraits,
  characters: CHARACTER_LIST,
  arenas: ARENAS,
});
// Opened from an invite link (?join=ABCD): go straight to that room.
if (online.openFromLink()) screen = "online";

// Phone mode (MOBILE.md): only on a touch phone. PCs never create any of this.
const touch = detectTouchPhone()
  ? new TouchControls({
      canvas,
      canvasW: W,
      canvasH: H,
      onStart: () => pressKey("Enter", "Enter"),
      onSelect: () => pressKey("Escape", "Escape"),
      onTextInput: (kind, value) => online.setText(kind, value),
      onTextSubmit: (kind) => online.submitText(kind),
    })
  : null;
input.setTouch(touch);

/** Start/Select reuse the keyboard menu logic: Start = Enter, Select = Escape. */
function pressKey(code: string, key: string): void {
  window.dispatchEvent(new KeyboardEvent("keydown", { code, key, bubbles: true }));
  window.dispatchEvent(new KeyboardEvent("keyup", { code, key, bubbles: true }));
}

// Read-only debug view for self-checks in the browser console (never writes state).
(window as unknown as { __broGame: unknown }).__broGame = {
  screen: () => screen,
  fighters: () =>
    state?.fighters.map((f) => ({
      id: f.id,
      state: f.state,
      mp: f.mp,
      hp: f.health,
      x: Math.round(f.x),
      depth: Math.round(f.depth),
      facing: f.facing,
      team: f.team,
      plan: aiPlanLabel(f),
    })) ?? [],
  /** Story mode: a copy of the stage progress (null in versus), plus the run's seed. */
  stage: () => (state?.stage ? { ...structuredClone(state.stage), seed: storySeed } : null),
};

// Dev-server only (stripped from the production build): lets a self-check set up
// "someone is nearly dead" or "the wave is cleared" without playing for minutes.
// These edit the running state directly, so they are never shipped.
if (import.meta.env.DEV) {
  (window as unknown as { __broDev: unknown }).__broDev = {
    /** Set a fighter's health (players and enemies alike). */
    setHealth: (id: number, hp: number) => {
      const f = state?.fighters.find((x) => x.id === id);
      if (f) f.health = Math.min(hp, f.maxHealth);
    },
    /** Knock out every living enemy the way a finishing blow would. */
    killEnemies: () => knockOutTeam(ENEMY_TEAM),
    /** Same for every living player (to see LEVEL FAILED without waiting for baddies that can fight). */
    killPlayers: () => knockOutTeam(PLAYER_TEAM),
    /** Knock out one fighter by id (e.g. just Player 2, to see the "KO" bar). */
    killFighter: (id: number) => knockOutTeam(state?.fighters.find((x) => x.id === id)?.team ?? -9, id),
  };
}

/** Dev hook helper: put every living fighter of a team on the floor, KO'd. */
function knockOutTeam(team: number, onlyId?: number): void {
  for (const f of state?.fighters ?? []) {
    if (f.team !== team || !f.alive || (onlyId !== undefined && f.id !== onlyId)) continue;
    f.health = 0;
    f.alive = false;
    f.state = "knockdown";
    f.frameIndex = 0;
    f.frameTicks = 1;
    f.hitstun = 0;
    f.vx = 0;
  }
}

function goOnline(): void {
  online.enter();
  screen = "online";
}

function loadImages(): void {
  loadSelectedArenaImage();

  for (const character of CHARACTER_LIST) {
    if (character.portrait) {
      const portrait = new Image();
      portrait.src = assetUrl(character.portrait);
      characterPortraits.set(character.id, portrait);
    }

    if (character.spriteSheet) {
      const sheet = new Image();
      sheet.src = assetUrl(character.spriteSheet);
      spriteSheets.set(character.id, sheet);
    }
  }

  // Story-mode enemies: main sheet plus look-alike variants (spriteSheetKey).
  for (const enemy of Object.values(ENEMIES)) {
    if (!enemy.spriteSheet) continue;
    [enemy.spriteSheet, ...(enemy.spriteVariants ?? [])].forEach((path, i) => {
      const sheet = new Image();
      sheet.src = assetUrl(path);
      spriteSheets.set(spriteSheetKey(enemy.id, i), sheet);
    });
  }
}

function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, "")}${path}?v=${ASSET_VERSION}`;
}

function handleKeyDown(e: KeyboardEvent): void {
  // Typing in the phone's name / room-code field is handled by that field.
  if (e.target instanceof HTMLInputElement) return;

  if (e.code === "F1" || e.code === "Backquote") {
    debug = !debug;
    e.preventDefault();
    return;
  }

  if (e.code === "F2") {
    music.toggleMute();
    e.preventDefault();
    return;
  }

  if (awaitingKey) {
    e.preventDefault();
    if (e.code !== "Escape") setDraftKey(awaitingKey, e.code);
    awaitingKey = null;
    return;
  }

  if (screen === "online") {
    if (online.handleKey(e) === "exit") screen = "mainMenu";
    return;
  }

  if (e.code === "Escape") {
    if (screen === "play") backToMainMenu();
    else if (screen !== "mainMenu") screen = "mainMenu";
  }

  if (screen === "mainMenu") {
    if (e.code === "Enter") goToCharacterSelect();
    if (e.code === "KeyS") goToStorySelect();
    if (e.code === "KeyC") goToKeyConfig();
    if (e.code === "KeyM") goToMoveList();
    if (e.code === "KeyO") goOnline();
  } else if (screen === "keyConfig") {
    if (e.code === "Enter") saveKeyConfig();
  } else if (screen === "characterSelect") {
    if (e.code === keyConfig.p1.left) selectCharacter(0, -1);
    if (e.code === keyConfig.p1.right) selectCharacter(0, 1);
    if (e.code === keyConfig.p2.left) selectCharacter(1, -1);
    if (e.code === keyConfig.p2.right) selectCharacter(1, 1);
    if (e.code === "Enter" || e.code === "KeyF" || e.code === keyConfig.p1.punch) {
      screen = "arenaSelect";
    }
  } else if (screen === "storySelect") {
    if (e.code === keyConfig.p1.left) selectCharacter(0, -1);
    if (e.code === keyConfig.p1.right) selectCharacter(0, 1);
    if (storyP2Joined && e.code === keyConfig.p2.left) selectCharacter(1, -1);
    if (storyP2Joined && e.code === keyConfig.p2.right) selectCharacter(1, 1);
    // Player 2's Attack key joins / leaves (never on a phone: the touch pad is alone).
    if (!touch && !e.repeat && e.code === keyConfig.p2.punch) storyP2Joined = !storyP2Joined;
    if (e.code === "Enter" || e.code === "KeyF" || e.code === keyConfig.p1.punch) startStory();
  } else if (screen === "arenaSelect") {
    if (e.code === "ArrowLeft") selectArena(-1);
    if (e.code === "ArrowRight") selectArena(1);
    if (e.code === "Enter" || e.code === "KeyF" || e.code === keyConfig.p1.punch) startMatch();
  } else if (screen === "moveList") {
    if (e.code === "ArrowLeft") selectMoveListCharacter(-1);
    if (e.code === "ArrowRight") selectMoveListCharacter(1);
  }
}

function handleClick(e: MouseEvent): void {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = (e.clientX - rect.left) * scaleX;
  const y = (e.clientY - rect.top) * scaleY;
  const hit = buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  if (!hit) return;

  if (hit.id === "music") {
    music.toggleMute();
    return;
  }

  if (hit.id.startsWith("online:")) {
    if (online.handleClick(hit.id) === "exit") screen = "mainMenu";
    return;
  }

  if (hit.id === "start") goToCharacterSelect();
  else if (hit.id === "story") goToStorySelect();
  else if (hit.id === "storyStart") startStory();
  else if (hit.id === "storyJoin") storyP2Joined = !storyP2Joined;
  else if (hit.id === "online") goOnline();
  else if (hit.id === "keys") goToKeyConfig();
  else if (hit.id === "moves") goToMoveList();
  else if (hit.id === "back") screen = "mainMenu";
  else if (hit.id === "moveLeft") selectMoveListCharacter(-1);
  else if (hit.id === "moveRight") selectMoveListCharacter(1);
  else if (hit.id === "saveKeys") saveKeyConfig();
  else if (hit.id === "resetKeys") {
    draftKeyConfig = cloneConfig(DEFAULT_KEYBOARD_CONFIG);
    input.setKeyboardConfig(draftKeyConfig);
  } else if (hit.id.startsWith("bind:")) {
    const [, player, action] = hit.id.split(":");
    awaitingKey = { player: player as "p1" | "p2", action: action as KeyAction };
  } else if (hit.id === "charLeft:p0") selectCharacter(0, -1);
  else if (hit.id === "charRight:p0") selectCharacter(0, 1);
  else if (hit.id === "charLeft:p1") selectCharacter(1, -1);
  else if (hit.id === "charRight:p1") selectCharacter(1, 1);
  else if (hit.id === "chooseCharacter") screen = "arenaSelect";
  else if (hit.id === "arenaLeft") selectArena(-1);
  else if (hit.id === "arenaRight") selectArena(1);
  else if (hit.id === "fight") startMatch();
}

function goToKeyConfig(): void {
  draftKeyConfig = cloneConfig(keyConfig);
  awaitingKey = null;
  screen = "keyConfig";
}

function goToCharacterSelect(): void {
  ensureDefaultRoster();
  screen = "characterSelect";
}

function goToStorySelect(): void {
  storyP2Joined = false;
  screen = "storySelect";
}

function goToMoveList(): void {
  screen = "moveList";
}

function selectMoveListCharacter(delta: number): void {
  selectedMoveListIndex = wrap(selectedMoveListIndex + delta, CHARACTER_LIST.length);
}

function saveKeyConfig(): void {
  keyConfig = cloneConfig(draftKeyConfig);
  input.setKeyboardConfig(keyConfig);
  localStorage.setItem(KEY_CONFIG_STORAGE, JSON.stringify(keyConfig));
  screen = "mainMenu";
}

function setDraftKey(field: ConfigField, code: string): void {
  const layout = draftKeyConfig[field.player];
  layout[field.action] = code;
  if (field.action === "punch") layout.kick = code;
}

function selectCharacter(playerIndex: number, delta: number): void {
  selectedCharacterIndexes[playerIndex] = wrap(
    selectedCharacterIndexes[playerIndex] + delta,
    CHARACTER_LIST.length,
  );
  if (roster[playerIndex]) {
    roster[playerIndex].characterId = CHARACTER_LIST[selectedCharacterIndexes[playerIndex]].id;
  }
}

function selectArena(delta: number): void {
  selectedArenaIndex = wrap(selectedArenaIndex + delta, ARENAS.length);
  loadSelectedArenaImage();
}

function loadSelectedArenaImage(): void {
  arenaImage = new Image();
  arenaImage.src = assetUrl(ARENAS[selectedArenaIndex].imagePath);
}

function ensureDefaultRoster(): void {
  const all = input.listPlayers();
  const keyboards = all.filter((p) => p.kind === "keyboard");
  // On a phone the touch pad is Player 1; keyboard Player 2 stays as a sparring partner.
  const touchSource = all.find((p) => p.id === TOUCH_PLAYER_ID);
  const players = touchSource ? [touchSource, keyboards[1]!] : keyboards.slice(0, 2);
  roster = players.map((source, i) => ({
    source,
    characterId: CHARACTER_LIST[selectedCharacterIndexes[i] ?? 0].id,
    color: PLAYER_COLORS[i % PLAYER_COLORS.length],
  }));
}

function startMatch(): void {
  ensureDefaultRoster();
  spawns = centeredVersusSpawns(roster.map((r) => ({ id: r.source.id, characterId: r.characterId })));
  state = createGameState(CHARACTERS, spawns, 0x1234);
  prevTransforms = snapshot(state);
  accumulator = 0;
  screen = "play";
}

/** Players for a story run: the touch pad alone on a phone, else keyboard P1 (+ keyboard P2 if joined). */
function storySources(): PlayerSource[] {
  const all = input.listPlayers();
  const touchSource = all.find((p) => p.id === TOUCH_PLAYER_ID);
  if (touchSource) return [touchSource];
  const keyboards = all.filter((p) => p.kind === "keyboard");
  return storyP2Joined ? keyboards.slice(0, 2) : keyboards.slice(0, 1);
}

function startStory(): void {
  roster = storySources().map((source, i) => ({
    source,
    characterId: CHARACTER_LIST[selectedCharacterIndexes[i] ?? 0].id,
    color: PLAYER_COLORS[i % PLAYER_COLORS.length],
  }));
  storySeed = Math.floor(Math.random() * 0x7fffffff);
  state = createStageState(
    STORY_STAGE_ID,
    roster.map((r) => ({ id: r.source.id, characterId: r.characterId })),
    storySeed,
  );
  console.debug(`[story] started ${STORY_STAGE_ID}, ${roster.length} player(s), seed ${storySeed}`);
  prevTransforms = snapshot(state);
  prevScrollX = state.stage!.scrollX;
  accumulator = 0;
  screen = "play";
}

function backToMainMenu(): void {
  state = null;
  screen = "mainMenu";
}

function joinedView(): PlayerView[] {
  return roster.map((r, i) => ({ id: r.source.id, label: `P${i + 1}`, color: r.color }));
}

function loadKeyConfig(): KeyboardConfig {
  const fallback = cloneConfig(DEFAULT_KEYBOARD_CONFIG);
  try {
    const raw = localStorage.getItem(KEY_CONFIG_STORAGE);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<KeyboardConfig>;
    return {
      p1: { ...fallback.p1, ...parsed.p1 },
      p2: { ...fallback.p2, ...parsed.p2 },
    };
  } catch {
    return fallback;
  }
}

function cloneConfig(config: KeyboardConfig): KeyboardConfig {
  return {
    p1: cloneLayout(config.p1),
    p2: cloneLayout(config.p2),
  };
}

function wrap(value: number, length: number): number {
  return ((value % length) + length) % length;
}

// --- Drawing menus ---------------------------------------------------------

function drawCurrentScreen(): void {
  if (screen === "mainMenu") drawMainMenu();
  else if (screen === "keyConfig") drawKeyConfig();
  else if (screen === "characterSelect") drawCharacterSelect();
  else if (screen === "arenaSelect") drawArenaSelect();
  else if (screen === "storySelect") drawStorySelect();
  else if (screen === "moveList") drawMoveList();
  else if (screen === "online") online.draw();
  drawMusicButton();
}

function drawMusicButton(): void {
  const label = music.status.muted ? "Music: Off (F2)" : "Music: On (F2)";
  drawButton("music", label, W - 178, 14, 164, 30);
}

function beginMenu(title: string, subtitle = ""): void {
  buttons = [];
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#10141f");
  bg.addColorStop(1, "#18251f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f4f7ff";
  ctx.font = "bold 46px ui-monospace, monospace";
  ctx.fillText(title, W / 2, 82);
  if (subtitle) {
    ctx.fillStyle = "#9fa9b8";
    ctx.font = "14px ui-monospace, monospace";
    ctx.fillText(subtitle, W / 2, 124);
  }
}

function drawMainMenu(): void {
  beginMenu("BRO FIGHTERS", "Couch or online brawler prototype");
  drawButton("start", "Start Game", W / 2 - 140, 152, 280, 52, true);
  drawButton("story", "Story Mode", W / 2 - 140, 214, 280, 52);
  drawButton("online", "Play Online", W / 2 - 140, 276, 280, 52);
  drawButton("keys", "Configure Keys", W / 2 - 140, 338, 280, 52);
  drawButton("moves", "Move List", W / 2 - 140, 400, 280, 52);
  drawSmallHint("Enter: start  |  S: story  |  O: online  |  C: configure keys  |  M: move list", 485);
}

function drawKeyConfig(): void {
  beginMenu("CONFIGURE KEYS", "Click a button, then press the key you want.");
  drawPlayerKeys("Player 1", "p1", 125);
  drawPlayerKeys("Player 2", "p2", 515);
  drawButton("saveKeys", "Save Buttons", 292, 454, 160, 42, true);
  drawButton("resetKeys", "Reset Defaults", 472, 454, 170, 42);
  drawButton("back", "Back", 662, 454, 110, 42);

  if (awaitingKey) {
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 26px ui-monospace, monospace";
    ctx.fillText("Press a key", W / 2, H / 2 - 16);
    ctx.fillStyle = "#b9c4d6";
    ctx.font = "14px ui-monospace, monospace";
    ctx.fillText("Esc cancels", W / 2, H / 2 + 24);
  }
}

function drawPlayerKeys(title: string, player: "p1" | "p2", x: number): void {
  const layout = draftKeyConfig[player];
  ctx.textAlign = "left";
  ctx.fillStyle = "#f4f7ff";
  ctx.font = "bold 20px ui-monospace, monospace";
  ctx.fillText(title, x, 160);
  let y = 196;
  for (const row of ACTION_ROWS) {
    ctx.fillStyle = "#b9c4d6";
    ctx.font = "15px ui-monospace, monospace";
    ctx.fillText(row.label, x, y + 19);
    drawButton(`bind:${player}:${row.action}`, keyLabel(layout[row.action]), x + 130, y, 180, 34);
    y += 38;
  }
  ctx.textAlign = "center";
}

function drawCharacterSelect(): void {
  beginMenu("SELECT BRO", "Each player chooses a fighter.");
  drawCharacterPanel(0, "Player 1", 70, keyLabel(keyConfig.p1.left), keyLabel(keyConfig.p1.right));
  drawCharacterPanel(1, "Player 2", 520, keyLabel(keyConfig.p2.left), keyLabel(keyConfig.p2.right));
  drawButton("chooseCharacter", "Choose", W / 2 - 80, 414, 160, 42, true);
}

function drawCharacterPanel(
  playerIndex: number,
  label: string,
  x: number,
  leftKey: string,
  rightKey: string,
): void {
  const char = CHARACTER_LIST[selectedCharacterIndexes[playerIndex] ?? 0];
  const portrait = characterPortraits.get(char.id);
  const panelW = 370;

  ctx.fillStyle = "rgba(12,18,28,0.58)";
  ctx.strokeStyle = playerIndex === 0 ? "#e85d5d" : "#5da9e8";
  ctx.lineWidth = 2;
  roundRect(ctx, x, 145, panelW, 240, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f4f7ff";
  ctx.font = "bold 20px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(label, x + panelW / 2, 174);

  if (portrait?.complete) {
    ctx.drawImage(portrait, x + 100, 188, 170, 170);
  }

  drawButton(`charLeft:p${playerIndex}`, "<", x + 24, 244, 46, 46);
  drawButton(`charRight:p${playerIndex}`, ">", x + panelW - 70, 244, 46, 46);

  ctx.fillStyle = "#f4f7ff";
  ctx.font = "bold 18px ui-monospace, monospace";
  ctx.fillText(char.name, x + panelW / 2, 362);
  if (leftKey || rightKey) {
    ctx.fillStyle = "#9fa9b8";
    ctx.font = "12px ui-monospace, monospace";
    ctx.fillText(`${leftKey} / ${rightKey}`, x + panelW / 2, 392);
  }
}

/** Story Mode: Player 1 picks a bro; Player 2 can join or leave; Start goes straight into the stage. */
function drawStorySelect(): void {
  beginMenu("STORY MODE", getStage(STORY_STAGE_ID).name);
  if (touch) {
    // Phone: the touch pad is the only player.
    drawCharacterPanel(0, "Player 1", (W - 370) / 2, "", "");
  } else {
    drawCharacterPanel(0, "Player 1", 70, keyLabel(keyConfig.p1.left), keyLabel(keyConfig.p1.right));
    const joinKey = keyLabel(keyConfig.p2.punch);
    if (storyP2Joined) {
      drawCharacterPanel(1, "Player 2", 520, keyLabel(keyConfig.p2.left), keyLabel(keyConfig.p2.right));
      drawButton("storyJoin", `Leave (${joinKey})`, 520 + 105, 404, 160, 28);
    } else {
      ctx.fillStyle = "rgba(12,18,28,0.35)";
      ctx.strokeStyle = "#3c4a63";
      ctx.lineWidth = 2;
      roundRect(ctx, 520, 145, 370, 240, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#9fa9b8";
      ctx.font = "bold 20px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("Player 2", 520 + 185, 174);
      ctx.font = "15px ui-monospace, monospace";
      ctx.fillText(`Press ${joinKey} to join`, 520 + 185, 250);
      drawButton("storyJoin", "Join", 520 + 125, 290, 120, 40);
    }
  }
  drawButton("storyStart", "Start", W / 2 - 80, 434, 160, 42, true);
  drawSmallHint(
    touch ? "Pick your bro, then Start  |  Select: back" : "Enter: start  |  Esc: back",
    492,
  );
}

function drawArenaSelect(): void {
  const arena = ARENAS[selectedArenaIndex];
  beginMenu("SELECT ARENA", "The fight camera pans across the wider field.");
  drawButton("arenaLeft", "<", 112, 248, 54, 54);
  drawButton("arenaRight", ">", W - 166, 248, 54, 54);

  if (arenaImage?.complete) {
    ctx.drawImage(arenaImage, 205, 155, 550, 260);
    ctx.strokeStyle = "#ffffff55";
    ctx.strokeRect(205, 155, 550, 260);
  }
  ctx.fillStyle = "#f4f7ff";
  ctx.font = "bold 22px ui-monospace, monospace";
  ctx.fillText(arena.name, W / 2, 445);
  drawButton("fight", "Fight", W / 2 - 80, 472, 160, 42, true);
}

const INPUT_TOKEN_LABELS: Record<string, string> = {
  block: "Block",
  forward: "Forward",
  back: "Back",
  up: "Up",
  down: "Down",
  jump: "Jump",
  punch: "Attack",
  kick: "Attack",
};

function drawMoveList(): void {
  const char = CHARACTER_LIST[selectedMoveListIndex];
  const portrait = characterPortraits.get(char.id);

  beginMenu("MOVE LIST", `${char.name}  (${selectedMoveListIndex + 1} / ${CHARACTER_LIST.length})`);

  ctx.fillStyle = "rgba(12,18,28,0.58)";
  ctx.strokeStyle = "#61708d";
  ctx.lineWidth = 2;
  roundRect(ctx, 60, 150, 220, 230, 8);
  ctx.fill();
  ctx.stroke();
  if (portrait?.complete) {
    ctx.drawImage(portrait, 85, 165, 170, 170);
  }
  drawButton("moveLeft", "<", 60, 390, 100, 40);
  drawButton("moveRight", ">", 180, 390, 100, 40);

  const listX = 320;
  let y = 155;
  if (char.specials.length === 0) {
    ctx.fillStyle = "#9fa9b8";
    ctx.font = "16px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.fillText("No special moves yet.", listX, y + 20);
  } else {
    for (const sp of char.specials) {
      ctx.fillStyle = "rgba(12,18,28,0.5)";
      ctx.strokeStyle = "#3c4a63";
      ctx.lineWidth = 1;
      roundRect(ctx, listX, y, 580, 78, 6);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = "#f4f7ff";
      ctx.font = "bold 18px ui-monospace, monospace";
      ctx.fillText(sp.name, listX + 16, y + 26);

      const inputLabel = sp.inputSequence
        .map((token) => INPUT_TOKEN_LABELS[token] ?? token)
        .join("  +  ");
      ctx.fillStyle = "#9fd8ff";
      ctx.font = "15px ui-monospace, monospace";
      ctx.fillText(inputLabel, listX + 16, y + 54);

      // MP cost, right-aligned on the move's row, in the HUD's MP blue.
      ctx.textAlign = "right";
      ctx.fillStyle = "#3d8bff";
      ctx.font = "bold 16px ui-monospace, monospace";
      ctx.fillText(`${sp.mpCost} MP`, listX + 580 - 16, y + 26);
      ctx.textAlign = "left";

      y += 92;
    }
  }
  ctx.textAlign = "center";

  drawButton("back", "Back", W / 2 - 80, 480, 160, 42, true);
  drawSmallHint("Left/Right: change bro", 460);
}

function drawButton(
  id: string,
  label: string,
  x: number,
  y: number,
  w: number,
  h: number,
  primary = false,
): void {
  buttons.push({ id, label, x, y, w, h });
  ctx.fillStyle = primary ? "#65d65f" : "#2a3345";
  ctx.strokeStyle = primary ? "#b9ff91" : "#61708d";
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = primary ? "#071007" : "#f4f7ff";
  ctx.font = "bold 15px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + w / 2, y + h / 2);
}

function drawSmallHint(text: string, y: number): void {
  ctx.fillStyle = "#8f99aa";
  ctx.font = "13px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(text, W / 2, y);
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + w, y, x + w, y + h, r);
  context.arcTo(x + w, y + h, x, y + h, r);
  context.arcTo(x, y + h, x, y, r);
  context.arcTo(x, y, x + w, y, r);
  context.closePath();
}

// --- fixed-timestep simulation loop ---------------------------------------

function snapshot(s: GameState): Map<number, RenderTransform> {
  const m = new Map<number, RenderTransform>();
  for (const f of s.fighters) {
    m.set(f.id, { x: f.x, depth: f.depth, height: f.height, facing: f.facing });
  }
  return m;
}

function lerpTransforms(
  prev: Map<number, RenderTransform>,
  s: GameState,
  alpha: number,
): Map<number, RenderTransform> {
  const m = new Map<number, RenderTransform>();
  for (const f of s.fighters) {
    const p = prev.get(f.id);
    if (!p) {
      m.set(f.id, { x: f.x, depth: f.depth, height: f.height, facing: f.facing });
      continue;
    }
    m.set(f.id, {
      x: p.x + (f.x - p.x) * alpha,
      depth: p.depth + (f.depth - p.depth) * alpha,
      height: p.height + (f.height - p.height) * alpha,
      facing: f.facing,
    });
  }
  return m;
}

// --- online fight (ONLINE.md phase 2) ---------------------------------------

const ONLINE_COLORS = ["#e85d5d", "#5da9e8", "#65d65f", "#ffd27a", "#c77dff", "#ff9f5a", "#5ee6d8", "#f47fb5"];
const onlineArenaImages = new Map<string, HTMLImageElement>();

/** Every button source on this device counts as "me" online (WASD or arrows, pads, touch). */
function sampleOnlineBits(): number {
  const all = input.listPlayers().map((p) => p.sample());
  const merged = all.reduce(
    (acc, i) => {
      for (const k of Object.keys(acc) as (keyof typeof acc)[]) acc[k] = acc[k] || i[k];
      return acc;
    },
    { ...all[0]! },
  );
  return encodeInput(merged);
}

function onlineArenaImage(arenaId: string): HTMLImageElement | null {
  let img = onlineArenaImages.get(arenaId);
  if (!img) {
    const arena = ARENAS.find((a) => a.id === arenaId) ?? ARENAS[0]!;
    img = new Image();
    img.src = assetUrl(arena.imagePath);
    onlineArenaImages.set(arenaId, img);
  }
  return img;
}

function drawOnlineMatch(m: ClientMatch): void {
  const shown = m.update(sampleOnlineBits);
  const s = shown.state;
  const players: PlayerView[] = m.setup.players.map((p, i) => ({
    id: p.id,
    label: p.id === online.client.state.you ? `${p.name} (you)` : p.name,
    color: ONLINE_COLORS[i % ONLINE_COLORS.length]!,
  }));
  buttons = [];
  renderer.render(s, {
    interp: snapshot(s), // prediction already runs every refresh; nothing to blend
    players,
    debug,
    cameraX: cameraFor(s),
    arenaImage: onlineArenaImage(m.setup.arenaId),
    spriteSheets,
  });

  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, H - 24, W, 24);
  ctx.fillStyle = "#dfe6f2";
  ctx.font = "12px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(online.matchBanner(), W / 2, H - 12);

  if (debug) {
    const st = m.stats;
    const lines = [
      `ping ${st.pingMs.toFixed(0)} ms  ahead ${st.aheadFrames} frames`,
      `confirmed ${st.confirmedFrame}  local ${m.localFrame}`,
      `inputs sent ${st.inputsSent}  heals ${st.heals}/${st.syncChecks}`,
    ];
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(W - 300, 60, 290, 58);
    ctx.fillStyle = "#9fd8ff";
    ctx.textAlign = "left";
    lines.forEach((l, i) => ctx.fillText(l, W - 292, 72 + i * 17));
  }
}

let lastTime = performance.now();
let accumulator = 0;
const MAX_ACCUM = 0.25;

function frame(now: number): void {
  const dt = Math.min((now - lastTime) / 1000, MAX_ACCUM);
  lastTime = now;

  const onlineMatch = screen === "online" ? online.client.match : null;
  const fighting = screen === "play" || onlineMatch !== null;
  music.want(fighting ? "fight" : "menu");
  if (touch) {
    touch.setMode(fighting ? "play" : "menu");
    touch.syncTextField(screen === "online" && !onlineMatch ? online.textField() : null);
    touch.update();
  }

  if (onlineMatch) {
    drawOnlineMatch(onlineMatch);
    requestAnimationFrame(frame);
    return;
  }

  if (screen !== "play") {
    drawCurrentScreen();
    requestAnimationFrame(frame);
    return;
  }

  const s = state!;
  accumulator += dt;
  while (accumulator >= TICK_DT) {
    prevTransforms = snapshot(s);
    if (s.stage) prevScrollX = s.stage.scrollX;
    step(s, input.sample(roster.map((r) => r.source)));
    accumulator -= TICK_DT;

    if (s.stage) {
      // Story mode has no round reset: 5 s after LEVEL CLEAR we go back to the menu.
      if (s.stage.phase === "won" && s.stage.phaseTicks >= STAGE_WON_RETURN_TICKS) {
        backToMainMenu();
        requestAnimationFrame(frame);
        return;
      }
    } else if (s.phase === "roundOver" && s.resetTicks <= 0) {
      resetRound(s, spawns);
      prevTransforms = snapshot(s);
    }
  }

  const alpha = accumulator / TICK_DT;
  renderer.render(s, {
    interp: lerpTransforms(prevTransforms, s, alpha),
    players: joinedView(),
    debug,
    // Story: glide the screen between ticks; it scrolls up to 6 per tick.
    cameraX: s.stage ? prevScrollX + (s.stage.scrollX - prevScrollX) * alpha : cameraFor(s),
    arenaImage: s.stage ? onlineArenaImage(getStage(s.stage.id).arena) : arenaImage,
    spriteSheets,
  });

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
