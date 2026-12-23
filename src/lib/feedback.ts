// Tiny sound + haptic helper. Follows the "Button tap sound & pop" toggle (and the master sound switch) from Advanced settings.
import { isSoundOn, playSound } from "@/lib/ui-sound";

/** Android vibration; silently does nothing where unsupported (iOS, desktop) or blocked. */
export function buzz(ms = 10) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms);
  } catch {
    /* ignore */
  }
}

/** Subtle tick: soft sound + 10 ms vibration, only if the user left the tap sound/pop setting on. */
export function tick() {
  try {
    if (!isSoundOn("tap")) return;
    playSound("tap");
    buzz(10);
  } catch {
    /* ignore */
  }
}
