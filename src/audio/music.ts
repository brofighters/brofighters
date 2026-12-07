/**
 * Background music player (Web Audio, gapless loops). Lives outside the
 * simulation: it never reads or writes game state. See AUDIO.md.
 *
 * Browsers block sound until the player presses a key or clicks, so the
 * player stays "locked" until unlock() is called from such an event.
 */

import { MUSIC_FADE_SECONDS, MUSIC_MUTED_STORAGE, MUSIC_VOLUME, TRACKS, type TrackId } from "./tracks";

export interface MusicStatus {
  state: "locked" | "loading" | "playing" | "stopped" | "error";
  muted: boolean;
  wanted: TrackId | null;
  playing: TrackId | null;
  error: string | null;
  log: string[];
}

interface Playing {
  id: TrackId;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly bytes = new Map<TrackId, Promise<ArrayBuffer>>();
  private readonly buffers = new Map<TrackId, AudioBuffer>();
  private current: Playing | null = null;
  private starting: TrackId | null = null;
  readonly status: MusicStatus;

  constructor(private readonly resolveUrl: (path: string) => string) {
    this.status = {
      state: "locked",
      muted: readMuted(),
      wanted: null,
      playing: null,
      error: null,
      log: [],
    };
    (window as unknown as { __broMusic: MusicStatus }).__broMusic = this.status;
    this.log(`ready, muted=${this.status.muted}`);
  }

  /** Start downloading a track early so it is ready the moment sound unlocks. */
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

  /** Which track should be playing (null = silence). Cheap to call every frame. */
  want(id: TrackId | null): void {
    if (this.status.wanted === id) return;
    this.status.wanted = id;
    this.log(`want ${id ?? "silence"}`);
    if (id) this.preload(id);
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

  private sync(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const wanted = this.status.wanted;
    if (this.current && this.current.id !== wanted) this.fadeOut();
    if (!wanted) {
      if (this.status.state !== "error") this.status.state = "stopped";
      return;
    }
    if (this.current?.id === wanted || this.starting === wanted) return;
    this.starting = wanted;
    this.status.state = "loading";
    void this.decode(wanted).then((buffer) => {
      if (this.starting === wanted) this.starting = null;
      if (!buffer || this.status.wanted !== wanted || this.current?.id === wanted) return;
      this.start(wanted, buffer);
    });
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

  private start(id: TrackId, buffer: AudioBuffer): void {
    const ctx = this.ctx!;
    const track = TRACKS[id];
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = track.loopStart;
    source.loopEnd = Math.min(track.loopEnd, buffer.duration);
    const gain = ctx.createGain();
    gain.gain.value = 1;
    source.connect(gain).connect(this.master!);
    source.start();
    this.current = { id, source, gain };
    this.status.playing = id;
    this.status.state = "playing";
    this.log(`playing ${id}`);
  }

  private fadeOut(): void {
    const cur = this.current;
    if (!cur || !this.ctx) return;
    const now = this.ctx.currentTime;
    cur.gain.gain.setValueAtTime(cur.gain.gain.value, now);
    cur.gain.gain.linearRampToValueAtTime(0, now + MUSIC_FADE_SECONDS);
    cur.source.stop(now + MUSIC_FADE_SECONDS + 0.05);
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
