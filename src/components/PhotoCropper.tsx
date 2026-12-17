import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

const SIZES = [500, 720, 1080];

/** Manual square (1:1) photo setter: drag to move, zoom, pick output size 500-1080 px. */
export function PhotoCropper({ file, hi, onCancel, onDone }: {
  file: File;
  hi: boolean;
  onCancel: () => void;
  onDone: (blob: Blob) => void | Promise<void>;
}) {
  const src = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(src), [src]);

  const [img, setImg] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [size, setSize] = useState(1080);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const imgEl = useRef<HTMLImageElement>(null);
  const V = Math.min(360, Math.round((typeof window !== "undefined" ? window.innerWidth : 360) * 0.86));
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; z: number } | null>(null);

  const base = img ? V / Math.min(img.w, img.h) : 1;
  const k = base * zoom; // viewport px per image px

  const clamp = (x: number, y: number, z = zoom) => {
    if (!img) return { x: 0, y: 0 };
    const kk = base * z;
    const mx = Math.max(0, (img.w * kk - V) / 2);
    const my = Math.max(0, (img.h * kk - V) / 2);
    return { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  };

  const setZ = (z: number) => {
    const nz = Math.max(1, Math.min(5, z));
    setZoom(nz);
    setOff((o) => clamp(o.x, o.y, nz));
  };

  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    if (pointers.current.size === 2 && pinch.current) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...pointers.current.values()];
      setZ(pinch.current.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d));
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setOff((o) => clamp(o.x + dx, o.y + dy));
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const save = async () => {
    if (!img || !imgEl.current) return;
    setBusy(true);
    setErr("");
    try {
      const side = V / k; // crop side in image pixels
      const sx = img.w / 2 - (V / 2 + off.x) / k;
      const sy = img.h / 2 - (V / 2 + off.y) / k;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(imgEl.current, sx, sy, side, side, 0, 0, size, size);
      const blob: Blob | null = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.88));
      if (!blob) throw new Error("blob");
      await onDone(blob);
    } catch {
      setErr(hi ? "फ़ोटो नहीं बन सकी" : "Couldn't prepare the photo");
      setBusy(false);
    }
  };

  const small = img ? Math.min(img.w, img.h) < size : false;

  return createPortal(
    <div className="fixed inset-0 z-[95] bg-black text-white flex flex-col anim-fade">
      <div className="flex items-center justify-between px-4 py-3">
        <button onClick={onCancel} className="px-2 py-1 text-sm press">{hi ? "रद्द करें" : "Cancel"}</button>
        <div className="font-semibold">{hi ? "फ़ोटो सेट करें" : "Set photo"}</div>
        <button onClick={() => void save()} disabled={busy || !img} className="px-3 py-1.5 rounded-full text-sm font-semibold press disabled:opacity-50" style={{ background: "var(--color-primary)" }}>
          {busy ? "…" : (hi ? "सेव" : "Save")}
        </button>
      </div>

      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-5 px-4">
        <div
          className="relative overflow-hidden touch-none bg-neutral-900"
          style={{ width: V, height: V }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <img
            ref={imgEl}
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => setImg({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="absolute max-w-none select-none pointer-events-none"
            style={img ? {
              width: img.w * k,
              height: img.h * k,
              left: V / 2 + off.x - (img.w * k) / 2,
              top: V / 2 + off.y - (img.h * k) / 2,
            } : { opacity: 0 }}
          />
          {/* circle guide: shows how the DP will look in chats */}
          <div className="absolute inset-0 pointer-events-none" style={{ boxShadow: "inset 0 0 0 2px rgba(255,255,255,.7)" }} />
          <div className="absolute inset-0 pointer-events-none rounded-full" style={{ boxShadow: "0 0 0 999px rgba(0,0,0,.55), inset 0 0 0 2px rgba(255,255,255,.9)" }} />
        </div>

        <div className="w-full max-w-sm">
          <div className="flex items-center gap-3 text-sm">
            <span aria-hidden>🔍</span>
            <input type="range" min={1} max={5} step={0.02} value={zoom} onChange={(e) => setZ(Number(e.target.value))} className="flex-1 accent-[var(--color-primary)]" aria-label="zoom" />
          </div>
          <div className="mt-4 text-xs text-white/70 text-center">{hi ? "साइज़ (1:1)" : "Size (1:1)"}</div>
          <div className="mt-2 flex justify-center gap-2">
            {SIZES.map((s) => (
              <button key={s} onClick={() => setSize(s)} className={`px-4 py-2 rounded-full text-sm press border ${size === s ? "bg-white text-black border-white font-semibold" : "border-white/40"}`}>
                {s}×{s}{s === 1080 ? " HD" : ""}
              </button>
            ))}
          </div>
          {small && <div className="mt-2 text-[11px] text-amber-300 text-center">{hi ? "फ़ोटो छोटी है, HD में धुंधली दिख सकती है" : "This photo is smaller than the chosen size and may look soft"}</div>}
          {err && <div className="mt-2 text-xs text-red-300 text-center">{err}</div>}
        </div>
      </div>
      <div style={{ height: "max(1rem, env(safe-area-inset-bottom))" }} />
    </div>,
    document.body,
  );
}
