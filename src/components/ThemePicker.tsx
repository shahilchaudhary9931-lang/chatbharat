import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { THEMES, type ThemeDef } from "@/lib/themes";
import { useTheme } from "@/lib/theme";
import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { WallpaperPicker } from "@/components/WallpaperPicker";

function Card({ t, active, onPick }: { t: ThemeDef; active: boolean; onPick: () => void }) {
  return (
    <button
      onClick={onPick}
      className={`relative text-left rounded-2xl border-2 overflow-hidden press transition-colors ${active ? "border-primary" : "border-border"}`}
      aria-pressed={active}
    >
      <div className="h-6" style={{ background: t.header }} />
      <div className="px-2 py-3 bg-card space-y-1.5">
        <div className="h-4 w-3/5 rounded-full" style={{ background: t.bubble }} />
        <div className="h-4 w-2/5 rounded-full bg-muted ml-auto" />
        <div className="flex justify-end pt-1">
          <span className="w-6 h-6 rounded-full" style={{ background: t.primary }} />
        </div>
      </div>
      <div className="px-2 py-2 text-xs font-semibold bg-card border-t border-border/60 flex items-center justify-between">
        <span>{t.name}</span>
        {active && <span className="text-primary">✓</span>}
      </div>
    </button>
  );
}

const WHEEL = `conic-gradient(${Array.from({ length: 13 }, (_, i) => `oklch(0.75 0.17 ${i * 30}) ${(i * 100) / 12}%`).join(", ")})`;

function CustomCard({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className={`relative text-left rounded-2xl border-2 overflow-hidden press transition-colors ${active ? "border-primary" : "border-border"}`}
      aria-pressed={active}
    >
      <div className="h-6" style={{ background: active ? "var(--color-header)" : "var(--color-muted)" }} />
      <div className="px-2 py-3 bg-card flex items-center justify-center" style={{ minHeight: 94 }}>
        <span className="w-16 h-16 rounded-full" style={{ background: WHEEL, WebkitMask: "radial-gradient(circle, transparent 38%, #000 40%)", mask: "radial-gradient(circle, transparent 38%, #000 40%)" }} />
      </div>
      <div className="px-2 py-2 text-xs font-semibold bg-card border-t border-border/60 flex items-center justify-between">
        <span>Custom colour</span>
        {active && <span className="text-primary">✓</span>}
      </div>
    </button>
  );
}

function WheelSheet({ onClose }: { onClose: () => void }) {
  const { custom, setCustom } = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const pick = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360; // 0 = top, clockwise
    setCustom({ ...custom, h });
  };
  const R = 110, ring = 0.82; // knob sits on the ring
  const a = (custom.h * Math.PI) / 180;
  const kx = R + Math.sin(a) * R * ring, ky = R - Math.cos(a) * R * ring;
  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/40 anim-page" onClick={onClose}>
      <div className="w-full bg-background rounded-t-3xl px-5 pt-4 pb-8" onClick={(e) => e.stopPropagation()}>
        <div className="w-10 h-1 rounded-full bg-muted-foreground/30 mx-auto mb-4" />
        <h3 className="text-base font-semibold text-center">Pick your colour</h3>
        <p className="text-xs text-muted-foreground text-center mb-4">Touch or drag on the wheel. The app changes live.</p>
        <div
          ref={ref}
          className="relative mx-auto touch-none select-none"
          style={{ width: R * 2, height: R * 2 }}
          onPointerDown={(e) => { setDrag(true); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); pick(e); }}
          onPointerMove={(e) => { if (drag) pick(e); }}
          onPointerUp={() => setDrag(false)}
          onPointerCancel={() => setDrag(false)}
        >
          <div className="absolute inset-0 rounded-full" style={{ background: WHEEL, WebkitMask: "radial-gradient(circle, transparent 58%, #000 60%)", mask: "radial-gradient(circle, transparent 58%, #000 60%)" }} />
          <div className="absolute rounded-full border-4 border-white shadow-lg" style={{ width: 34, height: 34, left: kx - 17, top: ky - 17, background: "var(--color-primary)" }} />
          <div className="absolute inset-0 m-auto rounded-full shadow-inner" style={{ width: 96, height: 96, background: "var(--color-primary)" }} />
        </div>
        <div className="mt-5">
          <div className="flex justify-between text-xs text-muted-foreground mb-1"><span>Soft</span><span>Colour strength</span><span>Vivid</span></div>
          <input
            type="range" min={4} max={22} step={1} value={Math.round(custom.c * 100)}
            onChange={(e) => setCustom({ ...custom, c: Number(e.target.value) / 100 })}
            className="w-full accent-[var(--color-primary)]"
          />
        </div>
        <button onClick={onClose} className="mt-5 w-full py-3 rounded-full bg-primary text-primary-foreground font-semibold press">Done</button>
      </div>
    </div>
  );
}

export function ThemePicker({ onClose }: { onClose: () => void }) {
  const { colorTheme, setColorTheme, dark, setDark } = useTheme();
  const sheetRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(sheetRef, { bounce: false }); // soft stretch at the top/bottom
  const [wheel, setWheel] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const groups: { key: ThemeDef["group"]; title: string }[] = [
    { key: "gallery", title: "Theme gallery" },
    { key: "classic", title: "Classic themes" },
  ];

  // Portal to <body>: the page wrapper keeps a transform, which makes position:fixed scroll with the page (header jumped up)
  const ui = (
    <div ref={sheetRef} className="fixed inset-0 z-50 bg-background overflow-y-auto overscroll-contain anim-page">
      <header
        className="px-3 py-3 flex items-center gap-3 sticky top-0 z-10"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={onClose} className="p-1.5 -ml-1 rounded-full hover:bg-foreground/10 press" aria-label="Back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <h1 className="font-semibold text-lg">Themes</h1>
      </header>

      <div className="px-4 py-4 flex items-center justify-between border-b border-border">
        <div>
          <div className="text-[15px] font-medium">Dark mode</div>
          <div className="text-xs text-muted-foreground">Works with every theme</div>
        </div>
        <button
          onClick={() => setDark(!dark)}
          role="switch"
          aria-checked={dark}
          className={`w-12 h-7 rounded-full p-0.5 transition-colors ${dark ? "bg-primary" : "bg-muted"}`}
        >
          <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${dark ? "translate-x-5" : ""}`} />
        </button>
      </div>

      {groups.map((g) => (
        <section key={g.key} className="px-4 pt-5 anim-soft-pop" style={{ "--sd": `${120 + groups.indexOf(g) * 120}ms` } as CSSProperties}>
          <h2 className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground mb-3">{g.title}</h2>
          <div className="grid grid-cols-2 gap-3 anim-scroll">
            {THEMES.filter((t) => t.group === g.key).map((t) => (
              <Card key={t.id} t={t} active={colorTheme === t.id} onPick={() => setColorTheme(t.id)} />
            ))}
            {g.key === "gallery" && <CustomCard active={colorTheme === "custom"} onOpen={() => setWheel(true)} />}
          </div>
        </section>
      ))}

      <section className="px-4 pt-6 anim-soft-pop" style={{ "--sd": "360ms" } as CSSProperties}>
        <h2 className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground mb-3">Chat themes</h2>
        <WallpaperPicker />
      </section>

      {wheel && <WheelSheet onClose={() => setWheel(false)} />}
      <p className="px-4 py-6 text-[11px] text-muted-foreground">Your theme is saved on this device.</p>
    </div>
  );
  return mounted ? createPortal(ui, document.body) : null;
}
