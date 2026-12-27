"use client";

/**
 * Tactile UI Sound Engine for Syncro POS / CRM / ARM.
 * Uses pre-trimmed zero-latency MP3 clips under /media/sfx/ (ticket.mp3 is reserved for receipt printing).
 * Decodes clips into a shared Web Audio API context for sub-millisecond playback with zero Core i3 lag.
 */

export type UiSoundName =
  | "tick"
  | "options"
  | "button-dropdown"
  | "switch-on"
  | "switch-off"
  | "slide-confirm"
  | "fish"
  | "tap-soft"
  | "modal-open"
  | "modal-close"
  | "nubi-open"
  | "nubi-send"
  | "nubi-reply";

type SoundMeta = {
  src: string;
  gain: number;
  priority: number;
};

const SOUND_MAP: Record<UiSoundName, SoundMeta> = {
  tick: { src: "/media/sfx/tick.mp3", gain: 0.48, priority: 2 },
  options: { src: "/media/sfx/options.mp3", gain: 0.44, priority: 2 },
  "button-dropdown": { src: "/media/sfx/button-dropdown.mp3", gain: 0.48, priority: 2 },
  "switch-on": { src: "/media/sfx/switch-on.mp3", gain: 0.5, priority: 3 },
  "switch-off": { src: "/media/sfx/switch-off.mp3", gain: 0.46, priority: 3 },
  "slide-confirm": { src: "/media/sfx/slide-confirm.mp3", gain: 0.58, priority: 4 },
  fish: { src: "/media/sfx/fish.mp3", gain: 0.52, priority: 3 },
  "tap-soft": { src: "/media/sfx/tap-soft.mp3", gain: 0.42, priority: 1 },
  "modal-open": { src: "/media/sfx/modal-open.mp3", gain: 0.52, priority: 3 },
  "modal-close": { src: "/media/sfx/modal-close.mp3", gain: 0.46, priority: 3 },
  "nubi-open": { src: "/media/sfx/nubi-open.mp3", gain: 0.58, priority: 4 },
  "nubi-send": { src: "/media/sfx/nubi-send.mp3", gain: 0.56, priority: 4 },
  "nubi-reply": { src: "/media/sfx/nubi-reply.mp3", gain: 0.6, priority: 4 },
};

let audioCtx: AudioContext | null = null;
const bufferCache = new Map<UiSoundName, AudioBuffer>();
const pendingDecode = new Map<UiSoundName, Promise<AudioBuffer | null>>();
let preloaded = false;
let lastSemanticAt = 0;
let lastSameSoundAt: Partial<Record<UiSoundName, number>> = {};

function isSoundDisabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem("syncro_ui_sounds") === "off";
  } catch {
    return false;
  }
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

async function loadBuffer(name: UiSoundName): Promise<AudioBuffer | null> {
  const existing = bufferCache.get(name);
  if (existing) return existing;

  const inflight = pendingDecode.get(name);
  if (inflight) return inflight;

  const ctx = getContext();
  if (!ctx) return null;

  const task = (async () => {
    try {
      const res = await fetch(SOUND_MAP[name].src, { cache: "force-cache" });
      if (!res.ok) return null;
      const raw = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(raw);
      bufferCache.set(name, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      pendingDecode.delete(name);
    }
  })();

  pendingDecode.set(name, task);
  return task;
}

function warmPreloadOnce(): void {
  if (preloaded || isSoundDisabled()) return;
  preloaded = true;
  const keys = Object.keys(SOUND_MAP) as UiSoundName[];
  const run = () => {
    for (const k of keys) void loadBuffer(k);
  };
  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    (window as unknown as { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(run);
  } else {
    globalThis.setTimeout(run, 150);
  }
}

function playHtmlAudioFallback(name: UiSoundName): void {
  try {
    const meta = SOUND_MAP[name];
    const el = new Audio(meta.src);
    el.volume = meta.gain;
    void el.play().catch(() => undefined);
  } catch {
    /* ignore autoplay blocks */
  }
}

/**
 * Play a UI sound effect immediately.
 * Guards against back-to-back duplicate hits on the same sound within 45ms.
 */
export function playUiSound(name: UiSoundName): void {
  if (typeof window === "undefined" || isSoundDisabled()) return;
  const meta = SOUND_MAP[name];
  if (!meta) return;

  const now = performance.now();
  const prevSame = lastSameSoundAt[name] ?? 0;
  if (now - prevSame < 45) return;
  lastSameSoundAt[name] = now;

  if (meta.priority >= 2) {
    lastSemanticAt = now;
  }

  warmPreloadOnce();

  const ctx = getContext();
  if (!ctx) {
    playHtmlAudioFallback(name);
    return;
  }

  const cached = bufferCache.get(name);
  if (cached) {
    try {
      const src = ctx.createBufferSource();
      src.buffer = cached;
      const gainNode = ctx.createGain();
      gainNode.gain.value = meta.gain;
      src.connect(gainNode);
      gainNode.connect(ctx.destination);
      src.start(0);
    } catch {
      playHtmlAudioFallback(name);
    }
    return;
  }

  void loadBuffer(name).then((buf) => {
    if (!buf) {
      playHtmlAudioFallback(name);
      return;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gainNode = ctx.createGain();
      gainNode.gain.value = meta.gain;
      src.connect(gainNode);
      gainNode.connect(ctx.destination);
      src.start(0);
    } catch {
      playHtmlAudioFallback(name);
    }
  });
}

/**
 * Deferred fallback sound for generic buttons:
 * Waits a single micro-window (22ms) so both synchronous trigger handlers AND React
 * state-driven modal/switch transitions committed in useLayoutEffect win cleanly.
 */
export function playButtonFallbackSound(name: UiSoundName = "tap-soft"): void {
  if (typeof window === "undefined" || isSoundDisabled()) return;
  const scheduledAt = performance.now();
  window.setTimeout(() => {
    if (lastSemanticAt >= scheduledAt - 12 || performance.now() - lastSemanticAt < 80) {
      return;
    }
    playUiSound(name);
  }, 22);
}

/** Tono corto de error para lecturas incompletas o inválidas de pistola lectora. */
export function playScanErrorSound(): void {
  if (typeof window === "undefined" || isSoundDisabled()) return;
  const ctx = getContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const playTone = (start: number, freq: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    };
    playTone(now, 330, 0.09);
    playTone(now + 0.11, 220, 0.14);
  } catch {
    /* ignore audio errors */
  }
}
