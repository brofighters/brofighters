/**
 * The "Play Online" screens: name + create/join, code entry, and the lobby.
 * Drawing helpers come from main.ts so the look matches the other menus.
 */

import type { CharacterDef } from "../sim/index";
import { OnlineClient, onlineAvailable } from "./client";
import { CODE_LENGTH, MAX_PLAYERS, MIN_PLAYERS_TO_START, NAME_MAX, cleanName, normalizeCode } from "./protocol";

export interface MenuUi {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  beginMenu(title: string, subtitle?: string): void;
  drawButton(id: string, label: string, x: number, y: number, w: number, h: number, primary?: boolean): void;
  drawSmallHint(text: string, y: number): void;
  roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void;
  portraits: Map<string, HTMLImageElement>;
  characters: CharacterDef[];
  arenas: { id: string; name: string }[];
}

type Page = "menu" | "join" | "invite" | "lobby";
/** Invite link query parameter: ?join=ABCD (ONLINE.md "Invite links"). */
const INVITE_PARAM = "join";
const FLASH_MS = 2500;
const PREFS_KEY = "bro-fighters-online-v1";
const GAME_ADDRESS = "brofighters.galvingames.workers.dev";
const JOIN_BOX = 72;
const JOIN_GAP = 16;

/** What main.ts should do after an online key/click. */
export type OnlineResult = "stay" | "exit";

export class OnlineScreens {
  readonly client = new OnlineClient();
  private page: Page = "menu";
  private name = "";
  private codeDraft = "";
  private charIndex = 0;
  /** room code from an invite link, "" when none */
  private inviteCode = "";
  /** short message on the lobby's invite button ("Link copied!") */
  private flash = { text: "", until: 0 };

  constructor(private readonly ui: MenuUi) {
    this.loadPrefs();
    window.addEventListener("paste", (e) => {
      if (this.page !== "join") return;
      this.codeDraft = normalizeCode(e.clipboardData?.getData("text") ?? "");
    });
  }

  enter(): void {
    this.client.clearError();
    this.page = this.client.state.status === "lobby" ? "lobby" : this.inviteCode ? "invite" : "menu";
  }

  /**
   * Called once at startup. If the page was opened from an invite link, go
   * straight to that room: join at once with a saved name, else ask for one.
   * Returns true when main.ts should show the online screens.
   */
  openFromLink(): boolean {
    const code = normalizeCode(new URLSearchParams(location.search).get(INVITE_PARAM) ?? "");
    if (code.length !== CODE_LENGTH || !onlineAvailable()) return false;
    this.inviteCode = code;
    this.page = "invite";
    if (this.name.trim()) this.joinInvite();
    return true;
  }

  private joinInvite(): void {
    if (this.client.state.status === "connecting") return;
    this.client.join(this.inviteCode, cleanName(this.name), this.characterId());
    // Leave a clean address bar so a later refresh doesn't re-join an old room.
    history.replaceState(null, "", location.pathname);
  }

  private dropInvite(): void {
    this.inviteCode = "";
    this.client.clearError();
    this.page = "menu";
  }

  /** The link friends open to land in this room. */
  inviteUrl(): string {
    return `${location.origin}${location.pathname}?${INVITE_PARAM}=${this.client.state.code}`;
  }

  /** PC: copy the link. Phone: share sheet (WhatsApp etc.), falling back to copy. */
  private async copyInvite(): Promise<void> {
    const url = this.inviteUrl();
    const code = this.client.state.code;
    const phone = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (phone && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Bro Fighters", text: `Join my Bro Fighters room ${code}`, url });
        this.showFlash("Invite sent!");
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return; // they closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      this.showFlash("Link copied! Paste it in WhatsApp");
    } catch {
      this.showFlash(url); // copying blocked: show it so they can copy by hand
    }
  }

  private showFlash(text: string): void {
    this.flash = { text, until: performance.now() + FLASH_MS };
  }

  // --- input ------------------------------------------------------------------

  handleKey(e: KeyboardEvent): OnlineResult {
    const status = this.client.state.status;
    if (this.client.match) {
      // In a fight: only Esc means something here (buttons are read by the fight).
      if (e.code !== "Escape") return "stay";
      e.preventDefault();
      if (this.client.isHost()) {
        this.client.endMatch();
        return "stay";
      }
      this.client.leave();
      this.page = "menu";
      return "exit";
    }
    if (e.code === "Escape") {
      e.preventDefault();
      if (this.page === "invite" && status !== "lobby") {
        this.client.leave();
        this.dropInvite();
        return "stay";
      }
      if (this.page === "join") {
        this.client.clearError();
        this.page = "menu";
        return "stay";
      }
      this.client.leave();
      this.page = "menu";
      return "exit";
    }

    if (this.page === "menu" || this.page === "invite") {
      if (e.code === "Enter") {
        if (this.page === "invite") this.joinInvite();
        else this.create();
      } else if (e.code === "Backspace") this.setName(this.name.slice(0, -1));
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) this.setName(this.name + e.key);
      e.preventDefault();
    } else if (this.page === "join") {
      if (e.code === "Enter") this.joinDraft();
      else if (e.code === "Backspace") this.codeDraft = this.codeDraft.slice(0, -1);
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
        if (status === "error") this.client.clearError();
        this.codeDraft = normalizeCode(this.codeDraft + e.key);
      }
      if (!(e.ctrlKey || e.metaKey)) e.preventDefault();
    } else if (this.page === "lobby") {
      if (e.code === "ArrowLeft" || e.code === "KeyA") this.cycleCharacter(-1);
      if (e.code === "ArrowRight" || e.code === "KeyD") this.cycleCharacter(1);
      if (e.code === "ArrowUp" || e.code === "KeyW") this.cycleArena(-1);
      if (e.code === "ArrowDown" || e.code === "KeyS") this.cycleArena(1);
      if (e.code === "Enter") this.start();
      if (e.code === "KeyC") void this.copyInvite();
    }
    return "stay";
  }

  /** Returns true if the click id belonged to these screens. */
  handleClick(id: string): OnlineResult {
    if (id === "online:create") this.create();
    else if (id === "online:goJoin") this.goJoin();
    else if (id === "online:join") this.joinDraft();
    else if (id === "online:backToMenu") {
      this.client.clearError();
      this.page = "menu";
    } else if (id === "online:charLeft") this.cycleCharacter(-1);
    else if (id === "online:charRight") this.cycleCharacter(1);
    else if (id === "online:arenaLeft") this.cycleArena(-1);
    else if (id === "online:arenaRight") this.cycleArena(1);
    else if (id === "online:start") this.start();
    else if (id === "online:invite") void this.copyInvite();
    else if (id === "online:joinInvite") this.joinInvite();
    else if (id === "online:dropInvite") this.dropInvite();
    else if (id === "online:leave" || id === "online:exit") {
      this.client.leave();
      this.page = "menu";
      return "exit";
    }
    return "stay";
  }

  // --- phone text field (MOBILE.md) --------------------------------------------

  /** Where the name / room-code box is on the current page, so a phone can put a
   *  real text field over it (brings up the phone keyboard). Null when none. */
  textField(): { kind: "name" | "code"; rect: { x: number; y: number; w: number; h: number }; value: string; maxLength: number } | null {
    const W = this.ui.W;
    if ((this.page === "menu" || this.page === "invite") && onlineAvailable() && this.client.state.status !== "lobby") {
      return { kind: "name", rect: { x: W / 2 - 160, y: 190, w: 320, h: 50 }, value: this.name, maxLength: NAME_MAX };
    }
    if (this.page === "join") {
      const total = CODE_LENGTH * JOIN_BOX + (CODE_LENGTH - 1) * JOIN_GAP;
      return { kind: "code", rect: { x: W / 2 - total / 2, y: 180, w: total, h: 86 }, value: this.codeDraft, maxLength: CODE_LENGTH };
    }
    return null;
  }

  /** Text typed into the phone field. Returns the cleaned value to show. */
  setText(kind: "name" | "code", raw: string): string {
    if (kind === "name") {
      this.setName(raw);
      return this.name;
    }
    if (this.client.state.status === "error") this.client.clearError();
    this.codeDraft = normalizeCode(raw);
    return this.codeDraft;
  }

  /** The phone keyboard's Go/Enter key. */
  submitText(kind: "name" | "code"): void {
    if (kind === "name") {
      if (this.page === "invite") this.joinInvite();
      else this.create();
    } else this.joinDraft();
  }

  // --- drawing ----------------------------------------------------------------

  draw(): void {
    // Follow the connection: joined -> lobby; dropped -> back to menu with the error.
    const status = this.client.state.status;
    if (status === "lobby") {
      this.page = "lobby";
      this.inviteCode = "";
    } else if (this.page === "lobby") this.page = "menu";

    if (this.page === "menu") this.drawMenu();
    else if (this.page === "join") this.drawJoin();
    else if (this.page === "invite") this.drawInvite();
    else this.drawLobby();
  }

  private drawInvite(): void {
    const { ui } = this;
    const { ctx, W } = ui;
    ui.beginMenu(`JOIN ROOM ${this.inviteCode}`, "A friend invited you. Type your name, then join.");
    ctx.fillStyle = "#b9c4d6";
    ctx.font = "15px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText("Your name (type it)", W / 2, 172);
    this.drawField(this.name || "", W / 2 - 160, 190, 320, 50, this.name ? "" : "type your name");
    const busy = this.client.state.status === "connecting";
    ui.drawButton("online:joinInvite", busy ? "Joining..." : `Join Room ${this.inviteCode}`, W / 2 - 140, 270, 280, 54, true);
    ui.drawButton("online:dropInvite", "Back", W / 2 - 80, 340, 160, 42);
    this.drawStatus(430);
    ui.drawSmallHint("Enter: join  |  Esc: back", 515);
  }

  private drawMenu(): void {
    const { ui } = this;
    const { ctx, W } = ui;
    ui.beginMenu("PLAY ONLINE", `Up to ${MAX_PLAYERS} friends. One creates a room, the others join with its code.`);

    if (!onlineAvailable()) {
      ctx.fillStyle = "#ffd27a";
      ctx.font = "bold 18px ui-monospace, monospace";
      ctx.fillText("Online play only works at", W / 2, 230);
      ctx.fillStyle = "#9fd8ff";
      ctx.fillText(GAME_ADDRESS, W / 2, 262);
      ui.drawButton("online:exit", "Back", W / 2 - 80, 330, 160, 42);
      return;
    }

    ctx.fillStyle = "#b9c4d6";
    ctx.font = "15px ui-monospace, monospace";
    ctx.fillText("Your name (type it)", W / 2, 172);
    this.drawField(this.name || "", W / 2 - 160, 190, 320, 50, this.name ? "" : "type your name");

    const busy = this.client.state.status === "creating" || this.client.state.status === "connecting";
    ui.drawButton("online:create", busy ? "Creating..." : "Create Room", W / 2 - 140, 270, 280, 54, true);
    ui.drawButton("online:goJoin", "Join Room", W / 2 - 140, 340, 280, 54);
    ui.drawButton("online:exit", "Back", W / 2 - 80, 410, 160, 42);
    this.drawStatus(488);
    ui.drawSmallHint("Enter: create room  |  Esc: back", 515);
  }

  private drawJoin(): void {
    const { ui } = this;
    const { ctx, W } = ui;
    ui.beginMenu("JOIN ROOM", "Type the 4-letter code your friend sees on their screen.");

    const box = JOIN_BOX;
    const gap = JOIN_GAP;
    const total = CODE_LENGTH * box + (CODE_LENGTH - 1) * gap;
    const x0 = W / 2 - total / 2;
    for (let i = 0; i < CODE_LENGTH; i++) {
      const x = x0 + i * (box + gap);
      ctx.fillStyle = "rgba(12,18,28,0.75)";
      ctx.strokeStyle = i === this.codeDraft.length ? "#b9ff91" : "#61708d";
      ctx.lineWidth = 2;
      ui.roundRect(ctx, x, 180, box, 86, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f4f7ff";
      ctx.font = "bold 44px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(this.codeDraft[i] ?? "", x + box / 2, 225);
    }

    const busy = this.client.state.status === "connecting";
    ui.drawButton("online:join", busy ? "Joining..." : "Join", W / 2 - 140, 310, 280, 54, true);
    ui.drawButton("online:backToMenu", "Back", W / 2 - 80, 384, 160, 42);
    this.drawStatus(470);
    ui.drawSmallHint("Enter: join  |  Ctrl+V: paste code  |  Esc: back", 515);
  }

  private drawLobby(): void {
    const { ui } = this;
    const { ctx, W } = ui;
    const { code, players, you } = this.client.state;
    ui.beginMenu(`ROOM ${code}`);
    const flashing = this.flash.text && performance.now() < this.flash.until;
    const label = flashing ? this.flash.text : "Copy Invite Link (C)";
    const inviteW = flashing ? Math.max(280, Math.min(W - 40, label.length * 9 + 30)) : 280;
    ui.drawButton("online:invite", label, W / 2 - inviteW / 2, 108, inviteW, 30, !flashing);

    const slotW = 200;
    const slotH = 140;
    const gap = 16;
    const x0 = (W - (4 * slotW + 3 * gap)) / 2;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const x = x0 + (i % 4) * (slotW + gap);
      const y = 146 + Math.floor(i / 4) * (slotH + 14);
      const p = players[i];
      const isMe = p?.id === you;
      ctx.fillStyle = p ? "rgba(12,18,28,0.75)" : "rgba(12,18,28,0.35)";
      ctx.strokeStyle = isMe ? "#b9ff91" : p ? "#61708d" : "#2f3a4d";
      ctx.lineWidth = isMe ? 3 : 1.5;
      ui.roundRect(ctx, x, y, slotW, slotH, 8);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = "center";
      if (!p) {
        ctx.fillStyle = "#4f5b70";
        ctx.font = "14px ui-monospace, monospace";
        ctx.fillText("waiting...", x + slotW / 2, y + slotH / 2);
        continue;
      }
      const portrait = ui.portraits.get(p.characterId);
      if (portrait?.complete && portrait.naturalWidth > 0) {
        ctx.drawImage(portrait, x + slotW / 2 - 42, y + 8, 84, 84);
      } else {
        // No portrait art (e.g. Template Guy): initials on a tile.
        ctx.fillStyle = "#2a3345";
        ui.roundRect(ctx, x + slotW / 2 - 36, y + 14, 72, 72, 8);
        ctx.fill();
        ctx.fillStyle = "#9fd8ff";
        ctx.font = "bold 28px ui-monospace, monospace";
        const initials = this.characterName(p.characterId)
          .split(/\s+/)
          .map((w) => w[0] ?? "")
          .join("")
          .slice(0, 2)
          .toUpperCase();
        ctx.fillText(initials, x + slotW / 2, y + 51);
      }
      ctx.fillStyle = "#f4f7ff";
      ctx.font = "bold 16px ui-monospace, monospace";
      ctx.fillText(p.name, x + slotW / 2, y + 106);
      ctx.fillStyle = "#9fa9b8";
      ctx.font = "12px ui-monospace, monospace";
      ctx.fillText(this.characterName(p.characterId), x + slotW / 2, y + 126);
      const tags = [p.host ? "HOST" : "", isMe ? "YOU" : ""].filter(Boolean).join(" · ");
      if (tags) {
        ctx.fillStyle = isMe ? "#b9ff91" : "#ffd27a";
        ctx.font = "bold 11px ui-monospace, monospace";
        ctx.textAlign = "left";
        ctx.fillText(tags, x + 8, y + 14);
        ctx.textAlign = "center";
      }
    }

    const host = this.client.isHost();
    const canStart = host && players.length >= MIN_PLAYERS_TO_START && !this.client.state.inMatch;
    let hint = `${players.length}/${MAX_PLAYERS} in room  ·  `;
    if (this.client.state.inMatch) hint += "A fight is running: you are in the next one";
    else if (!host) hint += "Waiting for the host to start the fight";
    else if (!canStart) hint += `Need ${MIN_PLAYERS_TO_START}+ players to start`;
    else hint += "Up/Down: arena  ·  Enter: start fight";
    ui.drawSmallHint(hint, 456);

    ui.drawButton("online:charLeft", "< Bro", 40, 474, 90, 42);
    ui.drawButton("online:charRight", "Bro >", 136, 474, 90, 42);
    if (host) {
      ui.drawButton("online:arenaLeft", "<", 250, 474, 40, 42);
      ui.drawButton("online:arenaRight", ">", 500, 474, 40, 42);
    }
    ctx.fillStyle = "#f4f7ff";
    ctx.font = "bold 14px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText(this.arenaName(this.client.state.arenaId), 395, 488);
    ctx.fillStyle = "#9fa9b8";
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillText("arena", 395, 507);
    if (canStart) ui.drawButton("online:start", "Start Fight", 565, 474, 170, 42, true);
    ui.drawButton("online:leave", "Leave Room", 760, 474, 160, 42);
  }

  /** Header text drawn over an online fight. */
  matchBanner(): string {
    const m = this.client.match;
    if (!m) return "";
    const who = m.isPlayer ? "" : "WATCHING  ·  ";
    const esc = this.client.isHost() ? "Esc: end fight for everyone" : "Esc: leave room";
    return `${who}ROOM ${this.client.state.code}  ·  ping ${Math.round(m.stats.pingMs)} ms  ·  ${esc}`;
  }

  private start(): void {
    const s = this.client.state;
    if (this.client.isHost() && s.players.length >= MIN_PLAYERS_TO_START && !s.inMatch) this.client.startMatch();
  }

  private cycleArena(delta: number): void {
    if (!this.client.isHost() || this.client.state.inMatch) return;
    const list = this.ui.arenas;
    const cur = Math.max(0, list.findIndex((a) => a.id === this.client.state.arenaId));
    const next = list[(((cur + delta) % list.length) + list.length) % list.length]!;
    this.client.state.arenaId = next.id; // show at once; the server confirms
    this.client.setArena(next.id);
  }

  private arenaName(id: string): string {
    return this.ui.arenas.find((a) => a.id === id)?.name ?? this.ui.arenas[0]?.name ?? id;
  }

  private drawField(text: string, x: number, y: number, w: number, h: number, placeholder: string): void {
    const { ctx, roundRect } = this.ui;
    ctx.fillStyle = "rgba(12,18,28,0.75)";
    ctx.strokeStyle = "#b9ff91";
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    const caret = Math.floor(performance.now() / 500) % 2 === 0 ? "_" : " ";
    ctx.textAlign = "center";
    ctx.font = "bold 22px ui-monospace, monospace";
    ctx.fillStyle = text ? "#f4f7ff" : "#5d687c";
    ctx.fillText(text ? text + caret : placeholder, x + w / 2, y + h / 2);
  }

  private drawStatus(y: number): void {
    const { ctx, W } = this.ui;
    const s = this.client.state;
    let text = "";
    let color = "#9fa9b8";
    if (s.status === "error") {
      text = s.error;
      color = "#ff8a8a";
    } else if (s.status === "creating") text = "Creating a room...";
    else if (s.status === "connecting") text = `Joining room ${s.code}...`;
    if (!text) return;
    ctx.fillStyle = color;
    ctx.font = "bold 15px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText(text, W / 2, y);
  }

  // --- actions ----------------------------------------------------------------

  private create(): void {
    const st = this.client.state.status;
    if (st === "creating" || st === "connecting") return;
    void this.client.createAndJoin(cleanName(this.name), this.characterId());
  }

  private goJoin(): void {
    this.client.clearError();
    this.codeDraft = "";
    this.page = "join";
  }

  private joinDraft(): void {
    if (this.client.state.status === "connecting") return;
    if (this.codeDraft.length !== CODE_LENGTH) return;
    this.client.join(this.codeDraft, cleanName(this.name), this.characterId());
  }

  private cycleCharacter(delta: number): void {
    const n = this.ui.characters.length;
    this.charIndex = (((this.charIndex + delta) % n) + n) % n;
    this.savePrefs();
    this.client.pick(this.characterId());
  }

  private setName(raw: string): void {
    this.name = raw.replace(/[^A-Za-z0-9 _\-.!]/g, "").slice(0, NAME_MAX);
    this.savePrefs();
  }

  private characterId(): string {
    return this.ui.characters[this.charIndex]?.id ?? this.ui.characters[0]!.id;
  }

  private characterName(id: string): string {
    return this.ui.characters.find((c) => c.id === id)?.name ?? id;
  }

  private loadPrefs(): void {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as { name?: string; characterId?: string };
      this.name = (p.name ?? "").slice(0, NAME_MAX);
      const idx = this.ui.characters.findIndex((c) => c.id === p.characterId);
      if (idx >= 0) this.charIndex = idx;
    } catch {
      /* ignore bad prefs */
    }
  }

  private savePrefs(): void {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ name: this.name, characterId: this.characterId() }));
  }
}
