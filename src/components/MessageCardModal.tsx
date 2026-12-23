import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Share2, X } from "lucide-react";
import { drawMessageCard, MSG_CARD_W } from "@/lib/message-card";
import { scanSafeColor } from "@/components/ShareCard";
import { tick } from "@/lib/feedback";
import { CopyButton } from "@/components/CopyButton";

export interface MessageCardModalProps {
  open: boolean;
  onClose: () => void;
  text: string;
  sender: string;
  time: string;
  mine: boolean;
  hi?: boolean;
}

/** Screenshot-ready branded image of one chat bubble, with Download / Share / Copy text. */
export function MessageCardModal({ open, onClose, text, sender, time, mine, hi = false }: MessageCardModalProps) {
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open || !mounted) return;
    setReady(false);
    const id = requestAnimationFrame(() => {
      const c = canvasRef.current;
      if (!c) return;
      try {
        const css = getComputedStyle(document.documentElement);
        const a = scanSafeColor(css.getPropertyValue("--color-primary") || "var(--color-primary)");
        const b = scanSafeColor(css.getPropertyValue("--color-accent") || "var(--color-accent)");
        drawMessageCard(c, {
          sender, text, time, mine, colorA: a, colorB: b,
          footer: hi ? "KOTHRIX — सुरक्षित चैट" : "KOTHRIX — chat that feels yours",
        });
        setReady(true);
      } catch (e) {
        console.error("message card failed", e);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [open, mounted, sender, text, time, mine, hi]);

  if (!open || !mounted) return null;

  const flash = (t: string) => { setNotice(t); window.setTimeout(() => setNotice(""), 2200); };
  const toBlob = () => new Promise<Blob | null>((res) => canvasRef.current?.toBlob(res, "image/png"));

  const download = async () => {
    tick();
    const blob = await toBlob();
    if (!blob) return flash(hi ? "कार्ड नहीं बन सका" : "Couldn't make the card");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kothrix-message-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    flash(hi ? "डाउनलोड हो गया" : "Saved");
  };

  const share = async () => {
    tick();
    try {
      const blob = await toBlob();
      if (!blob) return flash(hi ? "कार्ड नहीं बन सका" : "Couldn't make the card");
      const file = new File([blob], "kothrix-message.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "KOTHRIX" });
      } else {
        await download(); // browser can't share files: save the image instead
      }
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") flash(hi ? "शेयर नहीं हो सका" : "Couldn't share");
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] flex flex-col items-center bg-black/70 anim-fade" onClick={onClose}>
      <div className="w-full max-w-sm flex items-center justify-between px-4 pt-4 pb-2 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="font-semibold">{hi ? "मैसेज कार्ड" : "Message card"}</div>
        <button onClick={onClose} aria-label={hi ? "बंद करें" : "Close"} className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center press">
          <X size={18} strokeWidth={2} />
        </button>
      </div>
      <div className="flex-1 min-h-0 w-full max-w-sm overflow-y-auto px-4" onClick={(e) => e.stopPropagation()}>
        <canvas
          ref={canvasRef}
          width={MSG_CARD_W}
          height={600}
          className="w-full h-auto rounded-3xl shadow-2xl"
          style={{ opacity: ready ? 1 : 0.3, transition: "opacity .25s" }}
          aria-label={hi ? "मैसेज कार्ड" : "Message card"}
        />
      </div>
      <div className="w-full max-w-sm px-4 pt-3 pb-5" onClick={(e) => e.stopPropagation()}>
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => void download()} disabled={!ready} className="flex flex-col items-center gap-1 rounded-2xl py-3 text-xs font-semibold text-primary-foreground press disabled:opacity-50" style={{ background: "var(--color-primary)" }}>
            <Download size={20} strokeWidth={2} />{hi ? "डाउनलोड" : "Download"}
          </button>
          <button onClick={() => void share()} disabled={!ready} className="flex flex-col items-center gap-1 rounded-2xl py-3 text-xs font-semibold bg-white/15 text-white press disabled:opacity-50">
            <Share2 size={20} strokeWidth={2} />{hi ? "शेयर" : "Share"}
          </button>
          <CopyButton value={text} hi={hi} className="flex-col justify-center rounded-2xl py-3 text-xs font-semibold bg-white/15 text-white" />
        </div>
        <div className="h-5 mt-2 text-center text-xs text-white/80" role="status">{notice}</div>
      </div>
    </div>,
    document.body,
  );
}
