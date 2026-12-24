import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Crop, Pencil, RotateCw, Undo2, X } from "lucide-react";

const MAX_EDGE = 1600;
const COLORS = ["#ffffff", "#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#000000"];
const RATIOS: { id: string; label: string; r: number | null }[] = [
  { id: "orig", label: "Original", r: null },
  { id: "1:1", label: "1:1", r: 1 },
  { id: "4:5", label: "4:5", r: 4 / 5 },
  { id: "3:4", label: "3:4", r: 3 / 4 },
  { id: "16:9", label: "16:9", r: 16 / 9 },
];

/** Photo-only editor: rotate, centre-crop to a ratio, draw with a pen, undo. */
export function ImageEditor({ file, hi, onDone, onCancel }: { file: File; hi: boolean; onDone: (f: File) => void; onCancel: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);
  const [pen, setPen] = useState(false);
  const [color, setColor] = useState(COLORS[1]);
  const [showCrop, setShowCrop] = useState(false);
  const [undoCount, setUndoCount] = useState(0);
  const cv = useRef<HTMLCanvasElement>(null);
  const undo = useRef<HTMLCanvasElement[]>([]);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => setMounted(true), []);

  const snapshot = () => {
    const c = cv.current;
    if (!c) return;
    const copy = document.createElement("canvas");
    copy.width = c.width; copy.height = c.height;
    copy.getContext("2d")?.drawImage(c, 0, 0);
    undo.current.push(copy);
    if (undo.current.length > 8) undo.current.shift();
    setUndoCount(undo.current.length);
  };

  const replaceWith = (src: CanvasImageSource, w: number, h: number) => {
    const c = cv.current!;
    c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(src, 0, 0);
  };

  // load the picture (EXIF rotation is applied by createImageBitmap's default "from-image" orientation)
  useEffect(() => {
    if (!mounted) return;
    let alive = true;
    void (async () => {
      try {
        const bmp = await createImageBitmap(file);
        const sc = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * sc)), h = Math.max(1, Math.round(bmp.height * sc));
        if (!alive || !cv.current) return;
        const c = cv.current;
        c.width = w; c.height = h;
        c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
        bmp.close();
        setReady(true);
      } catch {
        if (alive) onCancel();
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, file]);

  const rotate = () => {
    const c = cv.current!;
    snapshot();
    const t = document.createElement("canvas");
    t.width = c.height; t.height = c.width;
    const x = t.getContext("2d")!;
    x.translate(t.width, 0);
    x.rotate(Math.PI / 2);
    x.drawImage(c, 0, 0);
    replaceWith(t, t.width, t.height);
  };

  const crop = (ratio: number | null) => {
    if (ratio == null) return;
    const c = cv.current!;
    let w = c.width, h = c.height;
    if (w / h > ratio) w = Math.round(h * ratio); else h = Math.round(w / ratio);
    snapshot();
    const t = document.createElement("canvas");
    t.width = w; t.height = h;
    t.getContext("2d")!.drawImage(c, Math.round((c.width - w) / 2), Math.round((c.height - h) / 2), w, h, 0, 0, w, h);
    replaceWith(t, w, h);
    setShowCrop(false);
  };

  const undoLast = () => {
    const prev = undo.current.pop();
    setUndoCount(undo.current.length);
    if (prev) replaceWith(prev, prev.width, prev.height);
  };

  const pos = (e: React.PointerEvent) => {
    const c = cv.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const down = (e: React.PointerEvent) => {
    if (!pen) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    snapshot();
    const p = pos(e);
    drawing.current = p;
    const x = cv.current!.getContext("2d")!;
    x.fillStyle = color;
    x.beginPath(); x.arc(p.x, p.y, Math.max(3, cv.current!.width / 220), 0, Math.PI * 2); x.fill();
  };
  const move = (e: React.PointerEvent) => {
    if (!pen || !drawing.current) return;
    const p = pos(e);
    const c = cv.current!;
    const x = c.getContext("2d")!;
    x.strokeStyle = color; x.lineCap = "round"; x.lineJoin = "round";
    x.lineWidth = Math.max(6, c.width / 110);
    x.beginPath(); x.moveTo(drawing.current.x, drawing.current.y); x.lineTo(p.x, p.y); x.stroke();
    drawing.current = p;
  };
  const up = () => { drawing.current = null; };

  const done = () => {
    cv.current?.toBlob((b) => {
      if (!b) return onCancel();
      const base = file.name.replace(/\.[^.]+$/, "") || "photo";
      onDone(new File([b], `${base}-edited.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.9);
  };

  if (!mounted) return null;
  const btn = "w-11 h-11 rounded-full flex items-center justify-center press";
  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black text-white flex flex-col" style={{ height: "100dvh" }}>
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <button onClick={onCancel} aria-label={hi ? "रद्द करें" : "Cancel"} className={`${btn} bg-white/15`}><X size={20} strokeWidth={2} /></button>
        <div className="flex items-center gap-2">
          <button onClick={undoLast} disabled={!undoCount} aria-label="Undo" className={`${btn} bg-white/15 disabled:opacity-35`}><Undo2 size={19} strokeWidth={2} /></button>
          <button onClick={rotate} aria-label={hi ? "घुमाएँ" : "Rotate"} className={`${btn} bg-white/15`}><RotateCw size={19} strokeWidth={2} /></button>
          <button onClick={() => { setShowCrop((v) => !v); setPen(false); }} aria-label={hi ? "क्रॉप" : "Crop"} className={`${btn} ${showCrop ? "bg-primary" : "bg-white/15"}`}><Crop size={19} strokeWidth={2} /></button>
          <button onClick={() => { setPen((v) => !v); setShowCrop(false); }} aria-label={hi ? "ड्रॉ" : "Draw"} className={`${btn} ${pen ? "bg-primary" : "bg-white/15"}`}><Pencil size={19} strokeWidth={2} /></button>
        </div>
        <button onClick={done} disabled={!ready} aria-label={hi ? "हो गया" : "Done"} className={`${btn} bg-primary disabled:opacity-40`}><Check size={21} strokeWidth={2.4} /></button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center p-2">
        <canvas
          ref={cv}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="max-w-full max-h-full rounded-lg"
          style={{ touchAction: pen ? "none" : "auto", opacity: ready ? 1 : 0.3 }}
        />
      </div>
      <div className="min-h-[3.5rem] px-3 pb-4 flex items-center justify-center gap-2 overflow-x-auto">
        {pen && COLORS.map((c) => (
          <button key={c} onClick={() => setColor(c)} aria-label={c} className="w-8 h-8 rounded-full border-2 shrink-0" style={{ background: c, borderColor: color === c ? "var(--color-primary)" : "rgba(255,255,255,.5)" }} />
        ))}
        {showCrop && RATIOS.map((r) => (
          <button key={r.id} onClick={() => (r.r == null ? setShowCrop(false) : crop(r.r))} className="px-3 py-1.5 rounded-full bg-white/15 text-xs font-semibold shrink-0 press">
            {r.id === "orig" ? (hi ? "मूल" : r.label) : r.label}
          </button>
        ))}
        {!pen && !showCrop && <div className="text-xs text-white/60">{hi ? "घुमाएँ, क्रॉप करें या ड्रॉ करें" : "Rotate, crop or draw"}</div>}
      </div>
    </div>,
    document.body,
  );
}
