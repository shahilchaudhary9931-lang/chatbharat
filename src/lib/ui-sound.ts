// Soft "tap" sound + tiny pop for button presses, synthesized with Web Audio (no audio files).
const KEY = "cw_ui_sound";

export function isUiSoundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setUiSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
}

let ctx: AudioContext | null = null;
let lastAt = 0;

export function playTap() {
  if (!isUiSoundOn()) return;
  const now = performance.now();
  if (now - lastAt < 60) return; // avoid stacking on rapid taps
  lastAt = now;
  try {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(700, t);
    osc.frequency.exponentialRampToValueAtTime(430, t + 0.07);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.07, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.11);
  } catch {
    /* audio not available */
  }
}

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
