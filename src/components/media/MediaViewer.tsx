import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ZoomableImage } from "@/components/media/ZoomableImage";

/** Full-screen photo / video viewer. Photos: pinch, drag, double-tap zoom. Phone Back button closes it. */
export function MediaViewer({ kind, src, name, hi, onClose }: { kind: "image" | "video"; src: string; name?: string | null; hi: boolean; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    try { history.pushState({ kxMedia: 1 }, ""); } catch { /* ignore */ }
    const pop = () => onClose();
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      try { if (history.state?.kxMedia) history.back(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[110] bg-black text-white flex flex-col" style={{ height: "100dvh" }}>
      <div className="absolute top-0 inset-x-0 z-10 flex items-center justify-between px-3 pt-3 pb-8 bg-gradient-to-b from-black/70 to-transparent pointer-events-none">
        <div className="text-sm font-semibold truncate pr-3">{name ?? ""}</div>
        <button onClick={onClose} aria-label={hi ? "बंद करें" : "Close"} className="pointer-events-auto w-10 h-10 rounded-full bg-white/15 flex items-center justify-center press">
          <X size={20} strokeWidth={2} />
        </button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center">
        {kind === "image" ? (
          <ZoomableImage src={src} alt={name ?? ""} />
        ) : (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video src={src} controls autoPlay playsInline className="w-full h-full object-contain bg-black" />
        )}
      </div>
    </div>,
    document.body,
  );
}
