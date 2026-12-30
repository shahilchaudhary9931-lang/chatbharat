import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Download, Share2 } from "lucide-react";
import { CARD_H, CARD_W, drawShareCard } from "@/lib/share-card";
import { copyText } from "@/lib/copy";
import { tick } from "@/lib/feedback";

/** Turns a CSS colour (even oklch / var()) into rgb and darkens it until a QR drawn in it is easy to scan. */
export function scanSafeColor(cssColor: string): string {
  const probe = document.createElement("span");
  probe.style.color = cssColor;
  document.body.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#000";
  ctx.fillStyle = resolved;
  ctx.fillRect(0, 0, 1, 1);
  const [r0, g0, b0] = ctx.getImageData(0, 0, 1, 1).data;
  let [r, g, b] = [r0, g0, b0];
  const lum = (R: number, G: number, B: number) => (0.2126 * R + 0.7152 * G + 0.0722 * B) / 255;
  while (lum(r, g, b) > 0.3 && r + g + b > 30) {
    r = Math.round(r * 0.9); g = Math.round(g * 0.9); b = Math.round(b * 0.9);
  }
  return `rgb(${r},${g},${b})`;
}

function loadLogo(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // keeps the canvas exportable; if the host refuses we fall back to the initial
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Card background presets [name, colour A, colour B]. Both are darkened if needed so the QR stays scannable. */
const CARD_BGS: [string, string, string][] = [
  ["Ocean", "#0e5a8a", "#0a3550"],
  ["Forest", "#1f6b45", "#103d28"],
  ["Purple", "#6b2fa0", "#3d1a60"],
  ["Indigo", "#3b3fa6", "#202363"],
  ["Teal", "#0f7a76", "#094846"],
  ["Rose", "#a82a5a", "#6a1536"],
  ["Orange", "#a8480f", "#6b2a08"],
  ["Charcoal", "#3a4249", "#1c2125"],
];
const BG_PREF = "cw_card_bg"; // "theme" | "p:<index>" | "#rrggbb"
function readBgPref(): string {
  try { return localStorage.getItem(BG_PREF) || "theme"; } catch { return "theme"; }
}
function darken(rgb: string, k: number): string {
  const m = rgb.match(/\d+/g);
  if (!m) return rgb;
  return `rgb(${m.slice(0, 3).map((v) => Math.round(Number(v) * k)).join(",")})`;
}

const APP_LOGO = "/icons/icon-192.png";
const LOGO_PREF = "cw_card_logo";
function readLogoPref(): boolean {
  try { return localStorage.getItem(LOGO_PREF) !== "0"; } catch { return true; }
}

export interface ShareCardProps {
  title: string; // name shown on top
  handle: string; // "@username" or a label like "Group"
  url: string; // link the QR opens
  avatar?: string | null; // DP shown in the QR centre (the kothrix logo if missing)
  footer?: string;
  hi?: boolean;
  fileName?: string;
  children?: ReactNode; // extra controls under the buttons (e.g. "Reset link")
}

/** Styled QR + DP share card with Download (PNG), Copy link and Share buttons. */
export function ShareCard({ title, handle, url, avatar, footer, hi = false, fileName = "kothrix-card", children, menuOpen = false, onMenuClose }: ShareCardProps & { menuOpen?: boolean; onMenuClose?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [notice, setNotice] = useState("");
  const [rendered, setRendered] = useState(false);
  const [showLogo, setShowLogo] = useState(true);
  const [bgPref, setBgPref] = useState("theme");
  useEffect(() => { setShowLogo(readLogoPref()); setBgPref(readBgPref()); }, []);
  const pickBg = (v: string) => {
    setBgPref(v);
    try { localStorage.setItem(BG_PREF, v); } catch { /* not persisted */ }
  };
  const toggleLogo = () => {
    const next = !showLogo;
    setShowLogo(next);
    try { localStorage.setItem(LOGO_PREF, next ? "1" : "0"); } catch { /* not persisted */ }
  };
  const label = footer ?? (hi ? "kothrix पर जुड़ने के लिए स्कैन करें" : "Scan to connect on kothrix");

  useEffect(() => {
    let alive = true;
    setRendered(false);
    void (async () => {
      // no DP (or it can't be loaded) -> the kothrix logo; only skipped when the logo is switched off
      const logo = showLogo ? ((await loadLogo(avatar)) ?? (await loadLogo(APP_LOGO))) : null;
      if (!alive || !canvasRef.current) return;
      const css = getComputedStyle(document.documentElement);
      let a = scanSafeColor(css.getPropertyValue("--color-primary") || "var(--color-primary)");
      let b = scanSafeColor(css.getPropertyValue("--color-accent") || "var(--color-accent)");
      if (bgPref.startsWith("p:")) {
        const p = CARD_BGS[Number(bgPref.slice(2))];
        if (p) { a = scanSafeColor(p[1]); b = scanSafeColor(p[2]); }
      } else if (/^#[0-9a-f]{6}$/i.test(bgPref)) {
        a = scanSafeColor(bgPref); b = darken(a, 0.62);
      }
      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) return;
      drawShareCard(ctx, { title, handle, url, footer: label, colorA: a, colorB: b, logo, showLogo });
      setRendered(true);
    })();
    return () => { alive = false; };
  }, [title, handle, url, avatar, label, showLogo, bgPref]);

  const flash = (t: string) => { setNotice(t); window.setTimeout(() => setNotice(""), 2200); };

  const toBlob = () => new Promise<Blob | null>((res) => canvasRef.current?.toBlob(res, "image/png"));

  const download = async () => {
    const blob = await toBlob();
    if (!blob) return flash(hi ? "कार्ड नहीं बन सका" : "Couldn't make the card");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const copy = async () => {
    if (await copyText(url)) {
      tick();
      flash(hi ? "लिंक कॉपी हो गया" : "Link copied");
    } else {
      flash(hi ? "कॉपी नहीं हो सका" : "Couldn't copy");
    }
  };

  const share = async () => {
    const text = `${title} ${handle} — ${label}\n${url}`;
    try {
      const blob = await toBlob();
      const file = blob ? new File([blob], `${fileName}.png`, { type: "image/png" }) : null;
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${title} on kothrix`, text });
      } else if (navigator.share) {
        await navigator.share({ title: `${title} on kothrix`, text, url });
      } else {
        await copy();
      }
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") await copy();
    }
  };

  return (
    <div className="relative w-full max-w-sm mx-auto">
      <canvas
        ref={canvasRef}
        width={CARD_W}
        height={CARD_H}
        className="w-full h-auto rounded-3xl shadow-2xl"
        style={{ aspectRatio: `${CARD_W} / ${CARD_H}`, opacity: rendered ? 1 : 0.4, transition: "opacity .3s" }}
        aria-label={hi ? "शेयर कार्ड" : "Share card"}
      />
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button onClick={() => void download()} disabled={!rendered} className="flex flex-col items-center gap-1 rounded-2xl py-3 text-xs font-semibold text-primary-foreground press disabled:opacity-50" style={{ background: "var(--color-primary)" }}>
          <Download size={22} strokeWidth={2} aria-hidden />{hi ? "कार्ड डाउनलोड" : "Download card"}
        </button>
        <button onClick={() => void share()} disabled={!rendered} className="flex flex-col items-center gap-1 rounded-2xl py-3 text-xs font-semibold bg-card text-foreground border border-border press disabled:opacity-50">
          <Share2 size={22} strokeWidth={2} aria-hidden />{hi ? "शेयर" : "Share"}
        </button>
      </div>
      {menuOpen && (
        <>
          <div className="fixed inset-0 z-10" onClick={onMenuClose} aria-hidden />
          <div className="absolute right-0 top-0 z-20 w-72 max-w-full overflow-hidden rounded-2xl bg-card text-foreground border border-border shadow-2xl anim-fade" role="menu">
      <div className="px-4 py-3">
        <div className="text-xs font-semibold mb-2">{hi ? "कार्ड का रंग" : "Card colour"}</div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => pickBg("theme")}
            aria-label={hi ? "थीम का रंग" : "Theme colour"}
            aria-pressed={bgPref === "theme"}
            className={`w-8 h-8 rounded-full press ${bgPref === "theme" ? "ring-2 ring-offset-2 ring-offset-card ring-foreground" : ""}`}
            style={{ background: "linear-gradient(135deg, var(--color-primary), var(--color-accent))" }}
          />
          {CARD_BGS.map(([name, c1, c2], i) => (
            <button
              key={name}
              onClick={() => pickBg(`p:${i}`)}
              aria-label={name}
              aria-pressed={bgPref === `p:${i}`}
              className={`w-8 h-8 rounded-full press ${bgPref === `p:${i}` ? "ring-2 ring-offset-2 ring-offset-card ring-foreground" : ""}`}
              style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
            />
          ))}
          <label
            aria-label={hi ? "अपना रंग" : "Custom colour"}
            className={`relative w-8 h-8 rounded-full overflow-hidden press cursor-pointer ${bgPref.startsWith("#") ? "ring-2 ring-offset-2 ring-offset-card ring-foreground" : ""}`}
            style={{ background: "conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #6366f1, #d946ef, #ef4444)" }}
          >
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(bgPref) ? bgPref : "#7a1f2b"}
              onChange={(e) => pickBg(e.target.value)}
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
          </label>
        </div>
      </div>
      <button
        onClick={toggleLogo}
        role="switch"
        aria-checked={showLogo}
        className="w-full flex items-center justify-between border-t border-border px-4 py-3 text-xs font-semibold press"
      >
        <span>{hi ? "QR के बीच में लोगो दिखाएँ" : "Show logo in the centre"}</span>
        <span className="relative w-10 h-5 rounded-full transition-colors" style={{ background: showLogo ? "var(--color-primary)" : "var(--color-border)" }}>
          <span className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform" style={{ transform: showLogo ? "translateX(20px)" : "translateX(0)" }} />
        </span>
      </button>
          </div>
        </>
      )}
      <div className="h-5 mt-2 text-center text-xs text-muted-foreground" role="status">{notice}</div>
      {children}
    </div>
  );
}

/** Full-screen sheet that hosts the card. */
export function ShareCardModal({ onClose, ...card }: ShareCardProps & { onClose: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return createPortal(
    <div className="fixed inset-0 z-[85] bg-black/70 overflow-y-auto overscroll-contain anim-fade" onClick={onClose}>
      <div className="min-h-full flex items-center justify-center p-5" onClick={(e) => e.stopPropagation()}>
        <div className="w-full max-w-sm">
          <div className="flex justify-end gap-2 mb-2">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="w-9 h-9 rounded-full bg-white/15 text-white press grid place-items-center"
              aria-label={card.hi ? "कार्ड सेटिंग" : "Card options"}
              aria-expanded={menuOpen}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
            </button>
            <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/15 text-white press" aria-label="close">✕</button>
          </div>
          <div className="text-white [&_.text-muted-foreground]:text-white/70">
            <ShareCard {...card} menuOpen={menuOpen} onMenuClose={() => setMenuOpen(false)} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
