import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * Keeps a chat list glued to the bottom — unless the user scrolled up to read.
 * - new message while stuck (or sent by me) => scroll down
 * - new message while reading older ones    => no jump, `newCount` goes up (show a "New messages ↓" chip)
 * - keyboard opens / list resizes while stuck => stay at the bottom
 */
export function useStickyBottom(ref: RefObject<HTMLElement | null>, count: number, lastIsMine: boolean, ready: boolean, extra?: unknown) {
  const stuck = useRef(true);
  const prev = useRef(0);
  const first = useRef(true);
  const [newCount, setNewCount] = useState(0);

  const toBottom = useCallback((smooth: boolean) => {
    const el = ref.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!ready || !el) return;
    const on = () => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
      stuck.current = near;
      if (near) setNewCount(0);
    };
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, [ref, ready]);

  useEffect(() => {
    if (!ready) return;
    const added = count - prev.current;
    prev.current = count;
    if (first.current) { first.current = false; toBottom(false); return; }
    if (added <= 0) { if (stuck.current) toBottom(false); return; }
    if (stuck.current || lastIsMine) { stuck.current = true; toBottom(true); setNewCount(0); }
    else setNewCount((n) => n + added);
  }, [count, ready, extra, lastIsMine, toBottom]);

  useEffect(() => {
    const el = ref.current;
    if (!ready || !el) return;
    const fix = () => { if (stuck.current) toBottom(false); };
    const ro = new ResizeObserver(fix);
    ro.observe(el);
    const v = window.visualViewport;
    v?.addEventListener("resize", fix);
    return () => { ro.disconnect(); v?.removeEventListener("resize", fix); };
  }, [ref, ready, toBottom]);

  const jump = useCallback(() => { stuck.current = true; setNewCount(0); toBottom(true); }, [toBottom]);
  return { newCount, jump };
}
