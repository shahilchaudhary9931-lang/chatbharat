import { useRef, useState } from "react";

const MAX_SCALE = 6;
interface Tf { s: number; x: number; y: number }

/** Photo you can pinch-zoom, drag when zoomed, double-tap to zoom in/out, and wheel-zoom on desktop. */
export function ZoomableImage({ src, alt = "", className = "" }: { src: string; alt?: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [tf, setTfState] = useState<Tf>({ s: 1, x: 0, y: 0 });
  const [anim, setAnim] = useState(false);
  const tfRef = useRef<Tf>(tf);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number; cx: number; cy: number; x: number; y: number } | null>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null);
  const lastTap = useRef({ t: 0, x: 0, y: 0 });

  const setTf = (next: Tf, animate = false) => {
    const el = box.current;
    const w = el?.clientWidth ?? 0, h = el?.clientHeight ?? 0;
    const s = Math.min(MAX_SCALE, Math.max(1, next.s));
    const mx = ((s - 1) * w) / 2, my = ((s - 1) * h) / 2;
    const v = s === 1 ? { s, x: 0, y: 0 } : { s, x: Math.max(-mx, Math.min(mx, next.x)), y: Math.max(-my, Math.min(my, next.y)) };
    tfRef.current = v;
    setAnim(animate);
    setTfState(v);
  };

  // coordinates relative to the box centre (the transform origin)
  const rel = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: cx - r.left - r.width / 2, y: cy - r.top - r.height / 2 };
  };

  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      const c = rel((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: tfRef.current.s, cx: c.x, cy: c.y, x: tfRef.current.x, y: tfRef.current.y };
      drag.current = null;
    } else if (pts.current.size === 1) {
      drag.current = { px: e.clientX, py: e.clientY, x: tfRef.current.x, y: tfRef.current.y, moved: false };
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size >= 2 && pinch.current) {
      const [a, b] = [...pts.current.values()];
      const p = pinch.current;
      const s1 = Math.min(MAX_SCALE, Math.max(1, (p.s * (Math.hypot(a.x - b.x, a.y - b.y) || 1)) / p.d));
      const m = rel((a.x + b.x) / 2, (a.y + b.y) / 2);
      const k = s1 / p.s;
      setTf({ s: s1, x: m.x - (p.cx - p.x) * k, y: m.y - (p.cy - p.y) * k });
    } else if (drag.current) {
      const d = drag.current;
      const dx = e.clientX - d.px, dy = e.clientY - d.py;
      if (Math.abs(dx) + Math.abs(dy) > 8) d.moved = true;
      if (tfRef.current.s > 1) setTf({ s: tfRef.current.s, x: d.x + dx, y: d.y + dy });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const wasSingle = pts.current.size === 1;
    pts.current.delete(e.pointerId);
    if (pts.current.size < 2) pinch.current = null;
    if (pts.current.size === 1) {
      const [p] = [...pts.current.values()];
      drag.current = { px: p.x, py: p.y, x: tfRef.current.x, y: tfRef.current.y, moved: true };
    }
    const d = drag.current;
    if (wasSingle && d && !d.moved) {
      const now = Date.now();
      const lt = lastTap.current;
      if (now - lt.t < 300 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 30) {
        // double tap: zoom into the tapped point, or back to fit
        if (tfRef.current.s > 1) setTf({ s: 1, x: 0, y: 0 }, true);
        else {
          const c = rel(e.clientX, e.clientY);
          const s = 2.6;
          setTf({ s, x: -c.x * (s - 1), y: -c.y * (s - 1) }, true);
        }
        lastTap.current = { t: 0, x: 0, y: 0 };
      } else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
    }
    if (pts.current.size === 0) drag.current = null;
  };

  const onWheel = (e: React.WheelEvent) => {
    const t = tfRef.current;
    const s1 = Math.min(MAX_SCALE, Math.max(1, t.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const c = rel(e.clientX, e.clientY);
    const k = s1 / t.s;
    setTf({ s: s1, x: c.x - (c.x - t.x) * k, y: c.y - (c.y - t.y) * k });
  };

  return (
    <div
      ref={box}
      className={`relative w-full h-full overflow-hidden select-none ${className}`}
      style={{ touchAction: "none" }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={onWheel}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        style={{
          transform: `translate(${tf.x}px, ${tf.y}px) scale(${tf.s})`,
          transition: anim ? "transform .22s ease-out" : "none",
          willChange: "transform",
        }}
      />
    </div>
  );
}
