import { useEffect, type RefObject } from "react";

/**
 * Elastic "rubber-band" overscroll for a scroll container (chat message list).
 *
 *  - Pull past the top/bottom with a finger or mouse wheel/trackpad: the list follows with
 *    resistance (max ~MAX px) and springs back on release.
 *  - A fast fling that runs into the top/bottom gives a short bounce too.
 *  - Only `transform: translateY` + a cubic-bezier transition are used (GPU, no layout work),
 *    so scrollTop, the sticky-bottom anchor, the "New messages" chip, header and composer are untouched.
 *  - `overscroll-behavior-y: contain` stops the browser's pull-to-refresh / parent scroll chaining.
 *  - Disabled when the user prefers reduced motion.
 *
 * Usage:  const listRef = useRef<HTMLDivElement>(null);
 *         useScrollBounce(listRef);
 *         <div ref={listRef} className="overflow-y-auto"> ...messages... </div>
 */
export function useScrollBounce(ref: RefObject<HTMLElement | null>, opts: { max?: number } = {}) {
  const MAX = opts.max ?? 56; // px the list can be pulled at most
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;

    let off: (() => void) | null = null;
    let mountTimer: ReturnType<typeof setInterval> | undefined;

    const attach = (el: HTMLElement) => {
      el.style.overscrollBehaviorY = "contain";
      let raw = 0, lastY = 0, touching = false, wheelTimer: ReturnType<typeof setTimeout> | undefined;
      let samples: { t: number; y: number }[] = [], lastKick = 0;

      const atTop = () => el.scrollTop <= 0;
      const atBottom = () => el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
      const rubber = (r: number) => Math.sign(r) * MAX * (1 - Math.exp(-Math.abs(r) / (MAX * 2.2)));
      const set = (px: number) => {
        el.style.willChange = "transform";
        el.style.transition = "none";
        el.style.transform = `translateY(${px.toFixed(1)}px)`;
      };
      const springBack = () => {
        raw = 0;
        if (!el.style.transform) return;
        el.style.transition = "transform 520ms cubic-bezier(0.34, 1.56, 0.64, 1)"; // slight overshoot = spring
        el.style.transform = "translateY(0px)";
        const done = () => { el.style.transition = ""; el.style.transform = ""; el.style.willChange = ""; el.removeEventListener("transitionend", done); };
        el.addEventListener("transitionend", done);
      };

      // Move the pull by d px (positive = dragging down). Returns true while the bounce owns the gesture.
      const pull = (d: number, gain: number): boolean => {
        if (raw === 0) {
          if (d > 0 && atTop()) raw = 0.001;
          else if (d < 0 && atBottom()) raw = -0.001;
          else return false;
        }
        const resist = 1 - Math.min(0.9, Math.abs(rubber(raw)) / MAX); // gets harder the further you pull
        const next = raw + d * gain * resist;
        if (Math.sign(next) !== Math.sign(raw)) { raw = 0; set(0); el.style.transform = ""; return false; } // back to the edge: normal scrolling
        raw = next;
        set(rubber(raw));
        return true;
      };

      const onStart = (e: TouchEvent) => { touching = true; lastY = e.touches[0].clientY; el.style.transition = "none"; };
      const onMove = (e: TouchEvent) => {
        const y = e.touches[0].clientY, d = y - lastY; lastY = y;
        if (pull(d, 1) && e.cancelable) e.preventDefault();
      };
      const onEnd = () => { touching = false; springBack(); };

      const onWheel = (e: WheelEvent) => {
        if (!pull(-e.deltaY, 0.55)) return;
        if (e.cancelable) e.preventDefault();
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(springBack, 90);
      };

      // A fling that slows down and hits the top/bottom: short bounce
      const onScroll = () => {
        if (touching || raw !== 0) return;
        const now = performance.now(), top = el.scrollTop;
        samples.push({ t: now, y: top });
        samples = samples.filter((p) => now - p.t <= 110);
        if (samples.length < 2 || now - lastKick < 400) return;
        const dt = now - samples[0].t, dy = top - samples[0].y;
        if (dt <= 0 || Math.abs(dy) / dt < 0.3) return;
        const hitTop = dy < 0 && atTop(), hitBottom = dy > 0 && atBottom();
        if (!hitTop && !hitBottom) return;
        lastKick = now; samples = [];
        const px = Math.min(MAX * 0.8, 14 + (Math.abs(dy) / dt) * 18);
        set(hitTop ? px : -px);
        void el.offsetHeight; // commit the start position, then spring back
        springBack();
      };

      el.addEventListener("touchstart", onStart, { passive: true });
      el.addEventListener("touchmove", onMove, { passive: false });
      el.addEventListener("touchend", onEnd);
      el.addEventListener("touchcancel", onEnd);
      el.addEventListener("wheel", onWheel, { passive: false });
      el.addEventListener("scroll", onScroll, { passive: true });
      off = () => {
        el.removeEventListener("touchstart", onStart);
        el.removeEventListener("touchmove", onMove);
        el.removeEventListener("touchend", onEnd);
        el.removeEventListener("touchcancel", onEnd);
        el.removeEventListener("wheel", onWheel);
        el.removeEventListener("scroll", onScroll);
        clearTimeout(wheelTimer);
        el.style.transition = ""; el.style.transform = ""; el.style.willChange = "";
      };
    };

    // The container may mount a little after the hook (loading states), so wait for it
    if (ref.current) attach(ref.current);
    else mountTimer = setInterval(() => { if (ref.current) { clearInterval(mountTimer); attach(ref.current); } }, 200);

    return () => { clearInterval(mountTimer); off?.(); };
  }, [ref, MAX]);
}
