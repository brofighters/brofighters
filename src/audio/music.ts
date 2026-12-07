/**
 * Background music player. Lives outside the simulation: it never reads or
 * writes game state. See AUDIO.md.
 *
 * - The menu theme is decoded once and looped gaplessly (Web Audio buffer).
 * - Playlists (fight music) are streamed through an <audio> element, one song
 *   after another, so ten minutes of music is never held in memory at once.
 *
 * Browsers block sound until the player presses a key or clicks, so the
 * player stays "locked" until unlock() is called from such an event.
 */

import {
  MUSIC_FADE_SECONDS,
  MUSIC_MUTED_STORAGE,
  MUSIC_VOLUME,
  PLAYLISTS,
  TRACKS,
  type MusicTarget,
  type TrackId,
} from "./tracks";

export interface MusicStatus {
  state: "locked" | "loading" | "playing" | "stopped" | "error";
  muted: boolean;
  wanted: MusicTarget | null;
  playing: TrackId | null;
  /** Position in the fight playlist of the song for the current / last fight. */
  fightIndex: number;
  error: string | null;
  log: string[];
}

interface Playing {
  target: MusicTarget;
  id: TrackId;
  gain: GainNode;
  /** Stop and release everything at AudioContext time `at`. */
  stop(at: number): void;
  /** Streamed songs only: the element, for the debug skip. */
  el?: HTMLAudioElement;
}

export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly bytes = new Map<TrackId, Promise<ArrayBuffer>>();
  private readonly buffers = new Map<TrackId, AudioBuffer>();
  private current: Playing | null = null;
  private starting: MusicTarget | null = null;
  readonly status: MusicStatus;

  constructor(private readonly resolveUrl: (path: string) => string) {
    this.status = {
      state: "locked",
      muted: readMuted(),
      wanted: null,
      playing: null,
      fightIndex: -1,
      error: null,
      log: [],
    };
    const w = window as unknown as { __broMusic: MusicStatus; __broMusicPlayer: MusicPlayer };
    w.__broMusic = this.status;
    w.__broMusicPlayer = this; // debug: __broMusicPlayer.debugSkipNearEnd()
    this.log(`ready, muted=${this.status.muted}`);
  }

  /** Start downloading a looping track early so it is ready the moment sound unlocks. */
  preload(id: TrackId): void {
    if (this.bytes.has(id)) return;
    const url = this.resolveUrl(TRACKS[id].path);
    const p = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res.arrayBuffer();
    });
    p.catch((err) => this.fail(`download ${id}: ${String(err)}`));
    this.bytes.set(id, p);
  }

  /** Call from a key press or click. Safe to call on every one. */
  unlock(): void {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.status.muted ? 0 : MUSIC_VOLUME;
        this.master.connect(this.ctx.destination);
        this.log("audio unlocked");
      }
      if (this.ctx.state === "suspended") void this.ctx.resume().then(() => this.sync());
    } catch (err) {
      this.fail(`unlock: ${String(err)}`);
      return;
    }
    this.sync();
  }

  /** What should be playing (null = silence). Cheap to call every frame. */
  want(target: MusicTarget | null): void {
    if (this.status.wanted === target) return;
    if (target && target !== "menu") {
      // A new fight starts on the next song in the playlist.
      this.status.fightIndex = (this.status.fightIndex + 1) % PLAYLISTS[target].length;
    }
    this.status.wanted = target;
    this.log(`want ${target ?? "silence"}`);
    if (target === "menu") this.preload("menu");
    this.sync();
  }

  toggleMute(): void {
    this.status.muted = !this.status.muted;
    try {
      localStorage.setItem(MUSIC_MUTED_STORAGE, this.status.muted ? "1" : "0");
    } catch {
      /* private mode: not saved, still works this session */
    }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(this.status.muted ? 0 : MUSIC_VOLUME, now + 0.15);
    }
    this.log(this.status.muted ? "muted" : "unmuted");
  }

  /** Debug only: jump a streamed song to `seconds` before its end. */
  debugSkipNearEnd(seconds = 2): void {
    const el = this.current?.el;
    if (el && Number.isFinite(el.duration)) {
      el.currentTime = Math.max(0, el.duration - seconds);
      this.log(`debug skip ${this.current!.id} to ${el.currentTime.toFixed(1)} s`);
    }
  }

  private sync(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const wanted = this.status.wanted;
    if (this.current && this.current.target !== wanted) this.fadeOut();
    if (!wanted) {
      if (this.status.state !== "error") this.status.state = "stopped";
      return;
    }
    if (this.current?.target === wanted || this.starting === wanted) return;

    if (wanted === "menu") {
      this.starting = wanted;
      this.status.state = "loading";
      void this.decode("menu").then((buffer) => {
        if (this.starting === wanted) this.starting = null;
        if (!buffer || this.status.wanted !== wanted || this.current?.target === wanted) return;
        this.startLooping(buffer);
      });
    } else {
      const list = PLAYLISTS[wanted];
      this.startStream(wanted, list[this.status.fightIndex % list.length]);
    }
  }

  private async decode(id: TrackId): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(id);
    if (cached) return cached;
    try {
      this.preload(id);
      // decodeAudioData detaches the bytes, so decode a copy.
      const data = (await this.bytes.get(id)!).slice(0);
      const buffer = await this.ctx!.decodeAudioData(data);
      this.buffers.set(id, buffer);
      this.log(`decoded ${id}: ${buffer.duration.toFixed(3)} s, ${buffer.numberOfChannels} ch`);
      return buffer;
    } catch (err) {
      this.fail(`decode ${id}: ${String(err)}`);
      return null;
    }
  }

  private startLooping(buffer: AudioBuffer): void {
    const ctx = this.ctx!;
    const loop = TRACKS.menu.loop;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loop.start;
    source.loopEnd = Math.min(loop.end, buffer.duration);
    const gain = ctx.createGain();
    source.connect(gain).connect(this.master!);
    source.start();
    this.current = { target: "menu", id: "menu", gain, stop: (at) => source.stop(at) };
    this.status.playing = "menu";
    this.status.state = "playing";
    this.log("playing menu");
  }

  private startStream(target: MusicTarget, id: TrackId): void {
    const ctx = this.ctx!;
    const el = new Audio(this.resolveUrl(TRACKS[id].path));
    el.preload = "auto";
    const node = ctx.createMediaElementSource(el);
    const gain = ctx.createGain();
    node.connect(gain).connect(this.master!);

    const playing: Playing = {
      target,
      id,
      gain,
      el,
      stop: (at) => {
        const ms = Math.max(0, (at - ctx.currentTime) * 1000);
        window.setTimeout(() => {
          el.pause();
          el.removeAttribute("src");
          el.load();
          node.disconnect();
          gain.disconnect();
        }, ms);
      },
    };
    el.addEventListener("playing", () => {
      if (this.current === playing) this.status.state = "playing";
    });
    el.addEventListener("ended", () => {
      if (this.current !== playing) return;
      this.log(`ended ${id}`);
      playing.stop(ctx.currentTime);
      this.current = null;
      this.status.playing = null;
      if (target !== "menu") {
        this.status.fightIndex = (this.status.fightIndex + 1) % PLAYLISTS[target].length;
      }
      this.sync();
    });
    el.addEventListener("error", () => {
      if (this.current === playing) this.fail(`stream ${id}: media error ${el.error?.code ?? "?"}`);
    });

    this.current = playing;
    this.status.playing = id;
    this.status.state = "loading";
    this.log(`streaming ${id} (song ${this.status.fightIndex + 1})`);
    el.play().catch((err) => {
      if (this.current === playing) this.fail(`play ${id}: ${String(err)}`);
    });
  }

  private fadeOut(): void {
    const cur = this.current;
    if (!cur || !this.ctx) return;
    const now = this.ctx.currentTime;
    cur.gain.gain.setValueAtTime(cur.gain.gain.value, now);
    cur.gain.gain.linearRampToValueAtTime(0, now + MUSIC_FADE_SECONDS);
    cur.stop(now + MUSIC_FADE_SECONDS + 0.05);
    this.current = null;
    this.status.playing = null;
    this.log(`fade out ${cur.id}`);
  }

  private fail(message: string): void {
    this.status.state = "error";
    this.status.error = message;
    this.log(`ERROR ${message}`);
  }

  private log(message: string): void {
    console.info("[music]", message);
    this.status.log.push(message);
    if (this.status.log.length > 30) this.status.log.shift();
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUSIC_MUTED_STORAGE) === "1";
  } catch {
    return false;
  }
}
