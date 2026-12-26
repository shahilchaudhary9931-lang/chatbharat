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
  const MAX = opts.max ?? 40; // px the list can be pulled at most
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;

    // Listeners live on window and look the container up on every event, so the bounce keeps
    // working when the list re-mounts (loading states, chat switches) — no stale element.
    let raw = 0, lastY = 0, touching = false, wheelTimer: ReturnType<typeof setTimeout> | undefined;
    let samples: { t: number; y: number }[] = [], lastKick = 0;
    let pulled: HTMLElement | null = null; // element currently displaced
    let lastInput = 0; // last time a finger/wheel touched the list: a fling only counts if it follows real input
    let dbg: HTMLDivElement | null = null, dbgOn = false;
    try {
      if (/[?&]bouncedebug/.test(location.search)) localStorage.setItem("cw_bounce_debug", "1");
      if (/[?&]bouncedebug=0/.test(location.search)) localStorage.removeItem("cw_bounce_debug");
      dbgOn = localStorage.getItem("cw_bounce_debug") === "1";
    } catch { /* ignore */ }
    const log = (msg: string) => {
      if (!dbgOn) return;
      if (!dbg) {
        dbg = document.createElement("div");
        dbg.style.cssText = "position:fixed;left:6px;bottom:90px;z-index:9999;background:rgba(0,0,0,.75);color:#0f0;font:11px monospace;padding:4px 6px;border-radius:6px;pointer-events:none;white-space:pre";
        document.body.appendChild(dbg);
      }
      dbg.textContent = msg;
    };
    let gen = 0; // bumped on every new pull, so a finished spring never wipes a newer pull

    const inList = (e: Event, el: HTMLElement) => e.target instanceof Node && el.contains(e.target);
    const atTop = (el: HTMLElement) => el.scrollTop <= 4;
    const atBottom = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 5;
    const rubber = (r: number) => Math.sign(r) * MAX * (1 - Math.exp(-Math.abs(r) / (MAX * 2.2)));
    const prep = (el: HTMLElement) => { el.style.overscrollBehaviorY = "contain"; };
    const set = (el: HTMLElement, px: number) => {
      pulled = el; gen++;
      el.style.willChange = "transform";
      el.style.transition = "none";
      el.style.transform = `translateY(${px.toFixed(1)}px)`;
    };
    const springBack = () => {
      raw = 0;
      const el = pulled; if (!el) return;
      pulled = null;
      el.style.transition = "transform 520ms cubic-bezier(0.34, 1.56, 0.64, 1)"; // slight overshoot = spring
      el.style.transform = "translateY(0px)";
      const my = ++gen;
      const done = () => {
        el.removeEventListener("transitionend", done);
        if (gen !== my) return; // a newer pull started: leave it alone
        el.style.transition = ""; el.style.transform = ""; el.style.willChange = "";
      };
      el.addEventListener("transitionend", done);
      setTimeout(done, 700); // safety if transitionend never fires
    };

    // Move the pull by d px (positive = dragging down). Returns true while the bounce owns the gesture.
    const pull = (el: HTMLElement, d: number, gain: number): boolean => {
      if (raw === 0) {
        if (d > 0 && atTop(el)) raw = 0.001;
        else if (d < 0 && atBottom(el)) raw = -0.001;
        else return false;
      }
      const resist = 1 - Math.min(0.9, Math.abs(rubber(raw)) / MAX); // harder the further you pull
      const next = raw + d * gain * resist;
      if (Math.sign(next) !== Math.sign(raw)) { raw = 0; set(el, 0); el.style.transform = ""; return false; } // back at the edge: normal scrolling
      raw = next;
      set(el, rubber(raw));
      return true;
    };

    const onStart = (e: TouchEvent) => {
      const el = ref.current; if (!el || !inList(e, el)) return;
      lastInput = performance.now();
      prep(el); touching = true; lastY = e.touches[0].clientY; raw = 0;
      // Caught the list in the middle of a spring-back: freeze it where it is and carry on from there
      if (el.style.transform) {
        const m = /matrix\(.*?,\s*(-?[\d.]+)\)$/.exec(getComputedStyle(el).transform || "");
        const px = m ? Math.max(-MAX * 0.95, Math.min(MAX * 0.95, parseFloat(m[1]))) : 0;
        if (Math.abs(px) > 0.5) { raw = Math.sign(px) * MAX * 2.2 * -Math.log(1 - Math.abs(px) / MAX); set(el, px); }
        else { el.style.transition = "none"; el.style.transform = ""; }
      }
    };
    const onMove = (e: TouchEvent) => {
      const el = ref.current; if (!el || !touching || !inList(e, el)) return;
      lastInput = performance.now();
      const y = e.touches[0].clientY, d = y - lastY; lastY = y;
      const owned = pull(el, d, 1);
      log(`move d=${d.toFixed(0)} top=${el.scrollTop.toFixed(0)} atTop=${atTop(el)} atBot=${atBottom(el)}\nraw=${raw.toFixed(1)} owned=${owned} cancelable=${e.cancelable}`);
      if (owned && e.cancelable) e.preventDefault();
    };
    const onEnd = () => { lastInput = performance.now(); if (!touching && raw === 0) return; touching = false; springBack(); };

    const onWheel = (e: WheelEvent) => {
      const el = ref.current; if (!el || !inList(e, el)) return;
      prep(el); lastInput = performance.now();
      if (!pull(el, -e.deltaY, 0.55)) return;
      if (e.cancelable) e.preventDefault();
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(springBack, 90);
    };

    // A fling that slows down and hits the top/bottom: short bounce
    const onScroll = (e: Event) => {
      const el = ref.current; if (!el || e.target !== el) return;
      if (touching || raw !== 0) return;
      const now = performance.now(), top = el.scrollTop;
      samples.push({ t: now, y: top });
      samples = samples.filter((p) => now - p.t <= 160);
      if (samples.length < 2 || now - lastKick < 400) return;
      if (lastInput === 0 || now - lastInput > 2500) return; // programmatic scroll (new message): no bounce
      const dt = now - samples[0].t, dy = top - samples[0].y;
      if (dt <= 0 || Math.abs(dy) / dt < 0.08) return;
      const hitTop = dy < 0 && atTop(el), hitBottom = dy > 0 && atBottom(el);
      if (!hitTop && !hitBottom) return;
      lastKick = now; samples = [];
      const px = Math.min(MAX * 0.7, 8 + (Math.abs(dy) / dt) * 14);
      log(`fling hit ${hitTop ? "top" : "bottom"} speed=${(Math.abs(dy) / dt).toFixed(2)}`);
      set(el, hitTop ? px : -px);
      void el.offsetHeight; // commit the start position, then spring back
      springBack();
    };

    window.addEventListener("touchstart", onStart, { passive: true, capture: true });
    window.addEventListener("touchmove", onMove, { passive: false, capture: true });
    window.addEventListener("touchend", onEnd, true);
    window.addEventListener("touchcancel", onEnd, true);
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("touchstart", onStart, true);
      window.removeEventListener("touchmove", onMove, true);
      window.removeEventListener("touchend", onEnd, true);
      window.removeEventListener("touchcancel", onEnd, true);
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("scroll", onScroll, true);
      clearTimeout(wheelTimer);
      dbg?.remove();
      const el = pulled; if (el) { el.style.transition = ""; el.style.transform = ""; el.style.willChange = ""; }
    };
  }, [ref, MAX]);
}
