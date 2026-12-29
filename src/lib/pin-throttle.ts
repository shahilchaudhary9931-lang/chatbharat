/** Wrong-PIN counter with growing cool-downs. Saved on the phone so reloading the app doesn't reset it. */
export interface Throttle { fails: number; until: number }
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

const KEY = "cw_pin_fail";
export const FREE_TRIES = 5;
/** after the 5th wrong try: 30 s, after the 6th: 1 min, from the 7th on: 5 min */
export const COOLDOWNS_MS = [30_000, 60_000, 300_000];

export const cooldownFor = (fails: number): number => (fails < FREE_TRIES ? 0 : COOLDOWNS_MS[Math.min(fails - FREE_TRIES, COOLDOWNS_MS.length - 1)]);

const ls = (): Store | null => { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } };

export function readThrottle(store: Store | null = ls()): Throttle {
  try {
    const v = store?.getItem(KEY);
    if (v) {
      const j = JSON.parse(v) as Partial<Throttle>;
      return { fails: Math.max(0, Number(j.fails) || 0), until: Number(j.until) || 0 };
    }
  } catch { /* ignore */ }
  return { fails: 0, until: 0 };
}

export function recordFailure(now = Date.now(), store: Store | null = ls()): Throttle {
  const prev = readThrottle(store);
  const fails = prev.fails + 1;
  const wait = cooldownFor(fails);
  const next = { fails, until: wait ? now + wait : 0 };
  try { store?.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export function clearThrottle(store: Store | null = ls()): void {
  try { store?.removeItem(KEY); } catch { /* ignore */ }
}

export const remainingMs = (t: Throttle, now = Date.now()): number => Math.max(0, t.until - now);

export function fmtWait(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
}
