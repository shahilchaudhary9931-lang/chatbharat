// Soft UI sounds synthesized with Web Audio (no audio files) + per-sound on/off settings.
export type SoundKind = "tap" | "sent" | "received" | "ring";

export const SOUND_KINDS: SoundKind[] = ["tap", "sent", "received", "ring"];

const KEY = (k: string) => `cw_sound_${k}`;

function read(k: string): boolean {
  try {
    return localStorage.getItem(KEY(k)) !== "off";
  } catch {
    return true;
  }
}

function write(k: string, on: boolean) {
  try {
    localStorage.setItem(KEY(k), on ? "on" : "off");
    window.dispatchEvent(new Event("cw-sound-settings"));
  } catch {
    /* ignore */
  }
}

/** Master switch ("all sounds"). */
export const isMasterOn = () => read("master");
export const setMasterOn = (on: boolean) => write("master", on);

/** A single sound is audible only if the master switch and its own switch are on. */
export const isSoundOn = (kind: SoundKind) => isMasterOn() && read(kind);
export const isKindEnabled = (kind: SoundKind) => read(kind);
export const setKindEnabled = (kind: SoundKind, on: boolean) => write(kind, on);

const VOL_KEY = "cw_sound_volume";
export const DEFAULT_VOLUME = 70;

/** Volume in percent (10-100). 70 matches the original loudness. */
export function getVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOL_KEY));
    return Number.isFinite(v) && v >= 10 && v <= 100 ? v : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

export function setVolume(v: number) {
  try {
    localStorage.setItem(VOL_KEY, String(Math.max(10, Math.min(100, Math.round(v)))));
    window.dispatchEvent(new Event("cw-sound-settings"));
  } catch {
    /* ignore */
  }
}

/** Multiplier applied to every synthesized sound (1 = original loudness before the boost). */
/** The slider still shows 10-100 %, but every app sound is played 2x louder than that setting used to be. */
export const SOUND_BOOST = 2;
export const volumeScale = () => (getVolume() / DEFAULT_VOLUME) * SOUND_BOOST;

let ctx: AudioContext | null = null;
let lastAt = 0;

function audio(): AudioContext | null {
  try {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** One soft sine "blip": glides from f1 to f2 with a quick fade in/out. */
function blip(c: AudioContext, start: number, f1: number, f2: number, dur: number, peak: number) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(f1, start);
  osc.frequency.exponentialRampToValueAtTime(f2, start + dur * 0.7);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.min(0.4, peak * volumeScale()), start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

/** Play a sound if it's enabled. Pass force=true to preview it from Settings. */
export function playSound(kind: SoundKind, force = false) {
  if (!force && !isSoundOn(kind)) return;
  const now = performance.now();
  if (kind === "tap" && now - lastAt < 60) return; // don't stack on rapid taps
  lastAt = now;
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  try {
    if (kind === "tap") {
      blip(c, t, 700, 430, 0.1, 0.07);
    } else if (kind === "sent") {
      // quick rising "pop-pop"
      blip(c, t, 520, 640, 0.09, 0.06);
      blip(c, t + 0.07, 700, 880, 0.12, 0.05);
    } else if (kind === "received") {
      // gentle two-note chime
      blip(c, t, 880, 840, 0.16, 0.06);
      blip(c, t + 0.12, 660, 640, 0.22, 0.055);
    } else {
      // ring preview: two beeps like the call ringtone
      blip(c, t, 440, 440, 0.25, 0.08);
      blip(c, t + 0.35, 440, 440, 0.25, 0.08);
    }
  } catch {
    /* audio not available */
  }
}

export const playTap = () => playSound("tap");

const CLICKABLE = 'button, a[href], [role="button"], summary, [role="switch"], [role="tab"]';

/** Global click feedback: soft sound + a quick pop on the pressed element. Returns a cleanup. */
export function installUiFeedback(): () => void {
  const onClick = (e: MouseEvent) => {
    const target = e.target as Element | null;
    const el = target?.closest?.(CLICKABLE) as HTMLElement | null;
    if (!el) return;
    if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return;
    if (el.closest("[data-no-sound]")) return;
    playTap();
    if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches && typeof el.animate === "function") {
      // Web Animations API: layers on top of any CSS animation without restarting it.
      el.animate(
        [{ scale: "1" }, { scale: "0.93", offset: 0.4 }, { scale: "1" }],
        { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
    }
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
