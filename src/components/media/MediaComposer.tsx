import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Pencil, Scissors, Send, X } from "lucide-react";
import { cropToBox, detectBlackBorder, type TrimBox } from "@/lib/trim-border";
import { ImageEditor } from "@/components/media/ImageEditor";

/** Shown after picking a photo/video: full-screen preview, "Add a caption…", and (photos only) Edit. */
export function MediaComposer({
  file: initial, initialCaption, hi, onSend, onCancel,
}: { file: File; initialCaption: string; hi: boolean; onSend: (file: File, caption: string) => Promise<void>; onCancel: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [file, setFile] = useState(initial);
  const [caption, setCaption] = useState(initialCaption);
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [border, setBorder] = useState<TrimBox | null>(null);
  const isImage = file.type.startsWith("image/");
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => setMounted(true), []);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  // offer to cut off a solid black frame (only shown when one is really there)
  useEffect(() => {
    let alive = true;
    setBorder(null);
    if (file.type.startsWith("image/")) void detectBlackBorder(file).then((b) => { if (alive) setBorder(b); });
    return () => { alive = false; };
  }, [file]);

  if (!mounted) return null;
  if (editing && isImage) {
    return <ImageEditor file={file} hi={hi} onCancel={() => setEditing(false)} onDone={(f) => { setFile(f); setEditing(false); }} />;
  }

  const send = async () => {
    if (sending) return;
    setSending(true);
    try { await onSend(file, caption.trim()); } finally { setSending(false); }
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] bg-black text-white flex flex-col" style={{ height: "100dvh" }}>
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <button onClick={onCancel} disabled={sending} aria-label={hi ? "रद्द करें" : "Cancel"} className="w-11 h-11 rounded-full bg-white/15 flex items-center justify-center press"><X size={20} strokeWidth={2} /></button>
        {isImage && (
          <button onClick={() => setEditing(true)} disabled={sending} className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white/15 text-sm font-semibold press">
            <Pencil size={17} strokeWidth={2} />{hi ? "एडिट" : "Edit"}
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center px-2">
        {isImage
          ? <img src={url} alt="" draggable={false} className="max-w-full max-h-full object-contain rounded-lg" />
          // eslint-disable-next-line jsx-a11y/media-has-caption
          : <video src={url} controls playsInline className="max-w-full max-h-full rounded-lg bg-black" />}
      </div>
      {border && !sending && (
        <div className="flex justify-center pt-2">
          <button
            onClick={() => { const b = border; setBorder(null); void cropToBox(file, b).then(setFile); }}
            className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold press"
          >
            <Scissors size={16} strokeWidth={2} />{hi ? "काला बॉर्डर हटाएँ" : "Remove black border"}
          </button>
        </div>
      )}
      <div className="flex items-center gap-2 px-3 pt-2" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <input
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void send(); } }}
          maxLength={1000}
          enterKeyHint="send"
          placeholder={hi ? "कैप्शन जोड़ें…" : "Add a caption…"}
          className="flex-1 rounded-full bg-white/15 px-4 py-3 text-sm outline-none placeholder:text-white/60"
        />
        <button onClick={() => void send()} disabled={sending} aria-label={hi ? "भेजें" : "Send"} className="w-12 h-12 rounded-full flex items-center justify-center press disabled:opacity-60" style={{ background: "var(--color-primary)" }}>
          {sending ? <span className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" /> : <Send size={20} strokeWidth={2.1} />}
        </button>
      </div>
    </div>,
    document.body,
  );
}
