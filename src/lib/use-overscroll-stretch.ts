import { useEffect, type RefObject } from "react";

/**
 * Android-12-style overscroll stretch for a scroll container.
 * Pulling past the top/bottom (touch or wheel) stretches the container (scaleY, max ~1.1) with
 * rubber-band resistance, then springs back crisply on release.
 * Listeners are delegated on window, so the container may mount later than the hook.
 */
export function useOverscrollStretch(ref: RefObject<HTMLElement | null>, opts: { flingOnly?: boolean; page?: boolean; bounce?: boolean; kids?: boolean } = {}) {
  const flingOnly = !!opts.flingOnly, page = !!opts.page, inner = !!opts.kids, // kids: stretch only the content inside this scroller (same feel as the pages), via the CSS `scale` property so scroll-reveal animations keep working
     bounce = opts.bounce !== false; // bounce: whole list moves like iPhone (+ slight stretch)
  useEffect(() => {
    const MAX = 0.1, RANGE = 420, K = 260, C = 30;
    let raw = 0, x = 0, v = 0, holding = false, raf = 0, last = 0, lastY = 0, releaseTimer: ReturnType<typeof setTimeout> | undefined;
    let active: HTMLElement | null = null;

    const damp = (r: number) => Math.sign(r) * MAX * (1 - Math.exp(-Math.abs(r) / RANGE));
    const apply = () => {
      const el = active ?? ref.current; if (!el) return;
      if (page || inner) {
        // Pages: stretch only the content, the header and bottom bar stay put
        const kids = Array.from(el.children).filter((c): c is HTMLElement => c instanceof HTMLElement && !c.matches("header, nav, [data-fixed]") && getComputedStyle(c).position !== "fixed");
        if (kids.length === 0) return;
        const first = kids[0], last = kids[kids.length - 1];
        for (const c of kids) {
          if (x === 0) { if (inner) { c.style.scale = ""; c.style.translate = ""; } else c.style.transform = ""; c.style.willChange = ""; continue; }
          const top = x >= 0;
          const oy = top ? first.offsetTop - c.offsetTop : last.offsetTop + last.offsetHeight - c.offsetTop;
          c.style.willChange = inner ? "translate" : "transform";
          c.style.transformOrigin = `50% ${oy}px`;
          if (inner) { // chats: soft lift past the end, then spring back
            // the list follows the finger (about half its speed) instead of barely stretching, which felt like a wall
            c.style.translate = `0 ${(Math.sign(x) * Math.min(180, Math.abs(x) * 2300)).toFixed(1)}px`;
          }
          else c.style.transform = `scaleY(${1 + Math.min(Math.abs(x), 0.04)})`;
        }
        return;
      }
      if (x === 0) { el.style.transform = ""; el.style.willChange = ""; return; }
      el.style.willChange = "transform";
      el.style.transformOrigin = x >= 0 ? "50% 0%" : "50% 100%";
      el.style.transform = bounce
        ? `translate3d(0, ${(Math.sign(x) * Math.min(56, Math.abs(x) * 1100)).toFixed(1)}px, 0) scaleY(${1 + Math.min(Math.abs(x), 0.06) * 0.4})`
        : `scaleY(${1 + Math.abs(x)})`;
    };
    const loop = (t: number) => {
      const dt = Math.min(0.032, (t - last) / 1000 || 0.016); last = t;
      if (holding) { x = damp(raw); v = 0; }
      else {
        const prev = x;
        v += (-K * x - C * v) * dt; x += v * dt;
        if (prev * x < 0) { x = 0; v = 0; }
        if (Math.abs(x) < 0.0003 && Math.abs(v) < 0.01) { x = 0; v = 0; raf = 0; apply(); active = null; return; }
      }
      apply();
      raf = requestAnimationFrame(loop);
    };
    const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };
    // Page mode only: touches inside a fixed overlay (theme picker, sheets) or any inner scroller belong to that element, not to the page
    const insideOwnScroller = (t: Node, root: HTMLElement) => {
      for (let n: Node | null = t; n && n !== root && n instanceof HTMLElement; n = n.parentNode) {
        const cs = getComputedStyle(n);
        if (cs.position === "fixed") return true;
        if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && n.scrollHeight > n.clientHeight + 1) return true;
      }
      return false;
    };
    const mine = (e: Event) => {
      const el = ref.current;
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return false;
      return !(page && insideOwnScroller(e.target, el));
    };
    const sc = (el: HTMLElement) => (page ? ((document.scrollingElement as HTMLElement) ?? el) : el);
    const atTop = (el: HTMLElement) => sc(el).scrollTop <= 0;
    const atBottom = (el: HTMLElement) => { const m = sc(el); return m.scrollTop + m.clientHeight >= m.scrollHeight - 1; };

    const pull = (el: HTMLElement, d: number) => {
      if (raw === 0) {
        if (d > 0 && atTop(el)) raw = 0.0001;
        else if (d < 0 && atBottom(el)) raw = -0.0001;
        else return false;
      }
      raw += d * (1 - Math.min(0.85, (Math.abs(damp(raw)) / MAX) * 0.85));
      if ((raw > 0 && !atTop(el)) || (raw < 0 && !atBottom(el)) || Math.abs(raw) < 0.0002) raw = 0;
      holding = raw !== 0; active = el; kick();
      return true;
    };
    const release = () => { raw = 0; holding = false; kick(); };

    const onStart = (e: TouchEvent) => { if (!mine(e)) return; lastY = e.touches[0].clientY; };
    const onMove = (e: TouchEvent) => {
      const el = ref.current; if (!el || !mine(e)) return;
      const y = e.touches[0].clientY, d = y - lastY; lastY = y;
      if (raw !== 0 && Math.sign(d) !== Math.sign(raw)) {
        const before = raw; raw += d * 1.2;
        if (Math.sign(raw) !== Math.sign(before)) raw = 0;
        holding = raw !== 0; active = el; kick(); if (!inner && e.cancelable) e.preventDefault(); return;
      }
      if (pull(el, d) && !inner && e.cancelable) e.preventDefault();
    };
    const onEnd = () => { if (raw !== 0 || x !== 0) release(); };
    const onWheel = (e: WheelEvent) => {
      const el = ref.current; if (!el || !mine(e)) return;
      const d = -e.deltaY;
      if (raw !== 0 && Math.sign(d) !== Math.sign(raw)) { raw += d * 0.6; if (Math.sign(raw) !== Math.sign(d) && Math.abs(raw) < 1) raw = 0; }
      else if (!pull(el, d * 0.5)) return;
      holding = raw !== 0; kick(); e.preventDefault();
      clearTimeout(releaseTimer); releaseTimer = setTimeout(release, 90);
    };

    // Fast fling that runs into the top/bottom: the stretch kicks in by itself, no finger needed
    let touching = false, lastKick = 0, startTouchY = 0, endTouchY = 0, swipedAt = -1e9;
    let samples: { t: number; y: number }[] = [];
    const onTouchOn = (e: TouchEvent) => { swipedAt = -1e9; if (mine(e)) { touching = true; startTouchY = endTouchY = e.touches[0].clientY; } };
    const onTouchOff = (e: TouchEvent) => {
      if (!touching) return;
      touching = false;
      endTouchY = e.changedTouches?.[0]?.clientY ?? endTouchY;
      if (Math.abs(endTouchY - startTouchY) > 8) swipedAt = performance.now();
    };
    // Chats: a hard flick into the top/bottom gives one quick "jolt" — the messages stretch away from the edge, overshoot a little, and settle
    let joltAnims: Animation[] = [];
    const jolt = (el: HTMLElement, atTopEdge: boolean, speed: number) => {
      const list = Array.from(el.children).filter((c): c is HTMLElement => c instanceof HTMLElement && !c.matches("header, nav, [data-fixed]") && getComputedStyle(c).position !== "fixed");
      if (list.length === 0 || typeof list[0].animate !== "function") return;
      joltAnims.forEach((a) => a.cancel()); joltAnims = [];
      const first = list[0], lastEl = list[list.length - 1];
      const amp = Math.min(0.16, 0.008 + speed * 0.06); // gentle scroll = gentle effect, hard flick = big jolt
      for (const c of list) {
        const oy = atTopEdge ? first.offsetTop - c.offsetTop : lastEl.offsetTop + lastEl.offsetHeight - c.offsetTop;
        c.style.transformOrigin = `50% ${oy}px`;
        joltAnims.push(c.animate(
          [{ scale: "1 1" }, { scale: `1 ${1 + amp}`, offset: 0.3 }, { scale: `1 ${1 - amp * 0.22}`, offset: 0.62 }, { scale: `1 ${1 + amp * 0.07}`, offset: 0.82 }, { scale: "1 1" }],
          { duration: 560, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)" },
        ));
      }
    };
    const onScroll = (e: Event) => {
      const el = ref.current;
      if (!el || e.target !== (page ? document : el)) return;
      const now = performance.now(), top = sc(el).scrollTop;
      samples.push({ t: now, y: top });
      samples = samples.filter((p) => now - p.t <= 110); // speed over the last ~0.1 s (a fling slows down before it reaches the end)
      if (touching || holding || samples.length < 2 || now - lastKick < 400) return;
      const first = samples[0];
      const dt = now - first.t, dy = top - first.y;
      if (dt <= 0) return;
      const speed = Math.abs(dy) / dt; // px per ms
      if (speed < (inner ? 0.03 : 0.3)) return;
      if (inner && now - swipedAt > 1800) return; // new message / "jump to bottom" auto-scroll: no jolt
      const hitTop = dy < 0 && atTop(el), hitBottom = dy > 0 && atBottom(el);
      if (!hitTop && !hitBottom) return;
      lastKick = now; samples = [];
      if (inner) { jolt(el, hitTop, speed); return; }
      active = el; raw = 0; holding = false;
      v = (hitTop ? 1 : -1) * Math.min(40, Math.max(12, speed * 40));
      kick();
    };

    window.addEventListener("touchstart", onTouchOn, { passive: true, capture: true });
    window.addEventListener("touchend", onTouchOff, true);
    window.addEventListener("touchcancel", onTouchOff, true);
    window.addEventListener("scroll", onScroll, true);
    // flingOnly: never touch the finger drag itself (so normal/fast scrolling stays native); only react when a fling hits an end
    if (!flingOnly) {
      window.addEventListener("touchstart", onStart, { passive: true, capture: true });
      window.addEventListener("touchmove", onMove, { passive: inner, capture: true }); // chats: passive, so scrolling is never blocked
      window.addEventListener("touchend", onEnd, true);
      window.addEventListener("touchcancel", onEnd, true);
      window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    }
    return () => {
      window.removeEventListener("touchstart", onTouchOn, true);
      window.removeEventListener("touchend", onTouchOff, true);
      window.removeEventListener("touchcancel", onTouchOff, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("touchstart", onStart, true);
      window.removeEventListener("touchmove", onMove, true);
      window.removeEventListener("touchend", onEnd, true);
      window.removeEventListener("touchcancel", onEnd, true);
      window.removeEventListener("wheel", onWheel, true);
      cancelAnimationFrame(raf); clearTimeout(releaseTimer);
      const el = active ?? ref.current; if (el) { el.style.transform = ""; el.style.willChange = ""; Array.from(el.children).forEach((c) => { (c as HTMLElement).style.transform = ""; }); }
    };
  }, [ref, flingOnly]);
}
