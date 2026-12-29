import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Download, Share2 } from "lucide-react";
import { CARD_H, CARD_W, drawShareCard } from "@/lib/share-card";
import { CopyButton } from "@/components/CopyButton";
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
export function ShareCard({ title, handle, url, avatar, footer, hi = false, fileName = "kothrix-card", children }: ShareCardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [notice, setNotice] = useState("");
  const [rendered, setRendered] = useState(false);
  const [showLogo, setShowLogo] = useState(true);
  useEffect(() => setShowLogo(readLogoPref()), []);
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
      const a = scanSafeColor(css.getPropertyValue("--color-primary") || "var(--color-primary)");
      const b = scanSafeColor(css.getPropertyValue("--color-accent") || "var(--color-accent)");
      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) return;
      drawShareCard(ctx, { title, handle, url, footer: label, colorA: a, colorB: b, logo, showLogo });
      setRendered(true);
    })();
    return () => { alive = false; };
  }, [title, handle, url, avatar, label, showLogo]);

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
    <div className="w-full max-w-sm mx-auto">
      <canvas
        ref={canvasRef}
        width={CARD_W}
        height={CARD_H}
        className="w-full h-auto rounded-3xl shadow-2xl"
        style={{ aspectRatio: `${CARD_W} / ${CARD_H}`, opacity: rendered ? 1 : 0.4, transition: "opacity .3s" }}
        aria-label={hi ? "शेयर कार्ड" : "Share card"}
      />
      <div className="mt-4 grid grid-cols-3 gap-2">
        <button onClick={() => void download()} disabled={!rendered} className="flex flex-col items-center gap-1 rounded-2xl py-3 text-xs font-semibold text-primary-foreground press disabled:opacity-50" style={{ background: "var(--color-primary)" }}>
          <Download size={22} strokeWidth={2} aria-hidden />{hi ? "कार्ड डाउनलोड" : "Download card"}
        </button>
        <CopyButton value={url} hi={hi} label={hi ? "लिंक कॉपी" : "Copy link"} className="flex-col justify-center rounded-2xl py-3 text-xs font-semibold bg-card text-foreground border border-border" />
        <button onClick={() => void share()} disabled={!rendered} className="flex flex-col items-center gap-1 rounded-2xl py-3 text-xs font-semibold bg-card text-foreground border border-border press disabled:opacity-50">
          <Share2 size={22} strokeWidth={2} aria-hidden />{hi ? "शेयर" : "Share"}
        </button>
      </div>
      <button
        onClick={toggleLogo}
        role="switch"
        aria-checked={showLogo}
        className="mt-2 w-full flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs font-semibold bg-card text-foreground border border-border press"
      >
        <span>{hi ? "QR के बीच में लोगो दिखाएँ" : "Show logo in the centre"}</span>
        <span className="relative w-10 h-5 rounded-full transition-colors" style={{ background: showLogo ? "var(--color-primary)" : "var(--color-border)" }}>
          <span className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform" style={{ transform: showLogo ? "translateX(20px)" : "translateX(0)" }} />
        </span>
      </button>
      {handle.startsWith("@") && (
        <div className="mt-2 flex">
          <CopyButton value={handle} hi={hi} label={hi ? `${handle} कॉपी` : `Copy ${handle}`} className="w-full justify-center rounded-2xl py-2.5 text-xs font-semibold bg-card text-foreground border border-border" />
        </div>
      )}
      <div className="h-5 mt-2 text-center text-xs text-muted-foreground" role="status">{notice}</div>
      {children}
    </div>
  );
}

/** Full-screen sheet that hosts the card. */
export function ShareCardModal({ onClose, ...card }: ShareCardProps & { onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-[85] bg-black/70 overflow-y-auto overscroll-contain anim-fade" onClick={onClose}>
      <div className="min-h-full flex items-center justify-center p-5" onClick={(e) => e.stopPropagation()}>
        <div className="w-full max-w-sm">
          <div className="flex justify-end mb-2">
            <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/15 text-white press" aria-label="close">✕</button>
          </div>
          <div className="text-white [&_.text-muted-foreground]:text-white/70">
            <ShareCard {...card} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
