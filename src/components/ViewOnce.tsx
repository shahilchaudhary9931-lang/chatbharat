import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { openViewOnce, parseOnce, type OnceType, type OpenOnceResult } from "@/lib/view-once";
import { tick } from "@/lib/feedback";
import { canEncryptTo } from "@/lib/e2ee";
import { ZoomableImage } from "@/components/media/ZoomableImage";

/** WhatsApp-style "1" in a circle. */
export function OnceIcon({ size = 20, active = false }: { size?: number; active?: boolean }) {
  return (
    <span
      aria-hidden
      className="inline-flex items-center justify-center rounded-full font-extrabold leading-none"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.55),
        border: `${active ? 2.2 : 1.8}px ${active ? "solid" : "dashed"} currentColor`,
      }}
    >1</span>
  );
}

const LABEL: Record<OnceType, [string, string, string]> = {
  text: ["View message", "संदेश देखें", "message"],
  image: ["View photo", "फ़ोटो देखें", "photo"],
  audio: ["Play voice message", "वॉइस सुनें", "voice message"],
};

/** The placeholder bubble. Receiver: tap to open ONCE. Sender: sees only the status. */
export function OnceBody({ id, text, fromMe, hi, senderId }: { id: string; text: string; fromMe: boolean; hi: boolean; senderId: string }) {
  const info = parseOnce(text);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [content, setContent] = useState<Extract<OpenOnceResult, { status: "ok" }> | null>(null);
  const [err, setErr] = useState("");
  if (!info) return <span className="text-muted-foreground">👁 View once</span>;
  const type = info.t;
  const done = info.o || opened;
  const [en, hin] = LABEL[type];

  if (fromMe) {
    return (
      <div className="inline-flex items-center gap-2 text-sm">
        <OnceIcon size={18} active={!done} />
        <span>{LABEL[type][2] && (hi ? "एक बार देखें" : `View once ${LABEL[type][2]}`)}</span>
        <span className="text-[11px] font-semibold text-muted-foreground">· {done ? (hi ? "खोला गया" : "Opened") : (hi ? "अभी नहीं खोला" : "Not opened yet")}</span>
      </div>
    );
  }

  if (done && !content) {
    return (
      <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <OnceIcon size={18} />{hi ? "खोला गया" : "Opened"}
      </div>
    );
  }

  const open = async () => {
    if (busy) return;
    setBusy(true);
    setErr("");
    tick();
    // it opens only once, so first make sure this phone can decrypt it
    if (!(await canEncryptTo(senderId))) { setBusy(false); setErr(hi ? "पहले अपना chat password डालें" : "Enter your chat password first"); return; }
    const r = await openViewOnce(id, senderId);
    setBusy(false);
    if (r.status === "ok") { setContent(r); setOpened(true); return; }
    if (r.status === "opened" || r.status === "gone") { setOpened(true); return; }
    setErr(hi ? "खुल नहीं सका (SQL 28 चलाई?)" : "Couldn't open (SQL 28 run?)");
  };

  return (
    <>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); void open(); }}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-full bg-primary/15 px-3.5 py-2 text-sm font-semibold text-primary press disabled:opacity-60"
      >
        <OnceIcon size={20} active />{busy ? (hi ? "खुल रहा है…" : "Opening…") : (hi ? hin : en)}
      </button>
      {err && <div className="mt-1 text-[11px] text-destructive">{err}</div>}
      {content && <OnceViewer content={content} hi={hi} onClose={() => { if (content.url?.startsWith("blob:")) URL.revokeObjectURL(content.url); setContent(null); }} />}
    </>
  );
}

/** Full-screen viewer. Closing it throws the content away; the server will not give it again. */
function OnceViewer({ content, hi, onClose }: { content: Extract<OpenOnceResult, { status: "ok" }>; hi: boolean; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [covered, setCovered] = useState(false);
  useEffect(() => setMounted(true), []);

  // Best effort only (a web app cannot truly block screenshots / screen recording): hide the content whenever the
  // page is not in front (app switcher, notification shade, other window) or a screenshot key is pressed.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const cover = (ms = 0) => { setCovered(true); clearTimeout(t); if (ms) t = setTimeout(() => setCovered(document.hidden || !document.hasFocus()), ms); };
    const sync = () => setCovered(document.hidden || !document.hasFocus());
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "printscreen" || ((e.metaKey || e.ctrlKey) && e.shiftKey && ["3", "4", "5", "s"].includes(k))) {
        cover(3000);
        try { void navigator.clipboard?.writeText(" "); } catch { /* ignore */ }
      }
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("blur", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("blur", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, []);

  if (!mounted) return null;
  const noCtx = (e: React.SyntheticEvent) => e.preventDefault();
  const missing = content.type !== "text" && !content.url;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-black text-white" onContextMenu={noCtx}>
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <div className="inline-flex items-center gap-2 text-sm font-semibold"><OnceIcon size={20} active />{hi ? "सिर्फ़ एक बार" : "View once"}</div>
        <button onClick={onClose} aria-label={hi ? "बंद करें" : "Close"} className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center press"><X size={18} strokeWidth={2} /></button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 px-5 pb-8 overflow-auto select-none" style={{ WebkitTouchCallout: "none" } as React.CSSProperties}>
        {missing && <div className="text-sm text-white/80">{hi ? "फ़ाइल लोड नहीं हो सकी" : "Couldn't load the file"}</div>}
        {content.type === "image" && content.url && (
          <div className="w-full h-[75dvh]"><ZoomableImage src={content.url} /></div>
        )}
        {content.type === "audio" && content.url && (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <audio src={content.url} controls autoPlay controlsList="nodownload noplaybackrate" className="w-full max-w-sm" />
        )}
        {content.body && (
          <div className="max-w-md w-full rounded-2xl bg-white/10 px-5 py-4 text-lg leading-relaxed whitespace-pre-wrap break-words">{content.body}</div>
        )}
        <div className="text-xs text-white/60 text-center">{hi ? "बंद करने के बाद यह दोबारा नहीं खुलेगा" : "Once you close this, it can't be opened again"}</div>
      </div>
      {covered && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black text-center text-sm text-white/70 px-8">
          {hi ? "सुरक्षा के लिए छिपाया गया — वापस आने पर दिखेगा" : "Hidden for privacy — it comes back when you return"}
        </div>
      )}
    </div>,
    document.body,
  );
}
