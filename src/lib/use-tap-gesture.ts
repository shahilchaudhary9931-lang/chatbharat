import { useCallback, useEffect, useRef } from "react";

/**
 * Double-tap detector. `tap(key)` — call on every tap.
 * Two taps on the same key within `gap` ms => onDouble(key). If `onSingle` is given it fires after the gap
 * when no second tap came (so a single tap and a double tap don't both trigger).
 */
export function useTapGesture(onDouble: (key: string) => void, onSingle?: (key: string) => void, gap = 280) {
  const last = useRef<{ k: string; t: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dbl = useRef(onDouble); dbl.current = onDouble;
  const one = useRef(onSingle); one.current = onSingle;
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return useCallback((key: string) => {
    const now = Date.now();
    if (last.current && last.current.k === key && now - last.current.t < gap) {
      if (timer.current) clearTimeout(timer.current);
      last.current = null;
      dbl.current(key);
      return;
    }
    last.current = { k: key, t: now };
    if (one.current) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (last.current?.k === key) { last.current = null; one.current?.(key); }
      }, gap + 5);
    }
  }, [gap]);
}

const QR = "kx-quick-react";
export const getQuickEmoji = () => { try { return localStorage.getItem(QR) || "❤️"; } catch { return "❤️"; } };
export const setQuickEmoji = (e: string) => { try { localStorage.setItem(QR, e); } catch { /* ignore */ } };
