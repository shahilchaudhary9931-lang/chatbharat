import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { diffWords, type MsgEdit } from "@/lib/message-edits";
import { stripSpoiler } from "@/lib/spoiler";

const when = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Small badge shown inside a bubble's time row. */
export function EditedBadge({ onOpen, hi }: { onOpen: () => void; hi: boolean }) {
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      className="underline decoration-dotted underline-offset-2 press"
      aria-label={hi ? "एडिट इतिहास देखें" : "View edit history"}
    >
      {hi ? "एडिट किया" : "Edited"}
    </button>
  );
}

/** Bottom popup: newest change first, removed words struck through in red, added words in green. */
export function EditHistoryModal({ edits, hi, onClose }: { edits: MsgEdit[] | null; hi: boolean; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!edits || !mounted) return null;
  const list = [...edits].sort((a, b) => b.edited_at.localeCompare(a.edited_at));
  const original = edits.length ? stripSpoiler(edits[0].previous_text) : "";

  return createPortal(
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/50 anim-fade" onClick={onClose}>
      <div className="w-full max-w-md max-h-[80dvh] flex flex-col rounded-t-2xl bg-card text-foreground shadow-2xl anim-slide-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <div className="font-semibold">{hi ? "एडिट इतिहास" : "Edit history"}</div>
          <button onClick={onClose} aria-label={hi ? "बंद करें" : "Close"} className="w-8 h-8 rounded-full bg-muted flex items-center justify-center press">
            <X size={16} strokeWidth={2} />
          </button>
        </div>
        <div className="overflow-y-auto px-4 pb-5 space-y-3">
          {list.map((e, idx) => {
            const parts = diffWords(stripSpoiler(e.previous_text), stripSpoiler(e.new_text));
            return (
              <div key={e.id} className="rounded-xl bg-muted/60 px-3 py-2.5">
                <div className="text-[11px] font-semibold text-muted-foreground mb-1">
                  {idx === 0 ? (hi ? "आख़िरी बदलाव" : "Latest change") : (hi ? "बदलाव" : "Change")} · {when(e.edited_at)}
                </div>
                <div className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                  {parts.map((p, i) =>
                    p.op === "same" ? <span key={i}>{p.t}</span>
                    : p.op === "del" ? <del key={i} className="rounded px-0.5 bg-red-500/15 text-red-600 dark:text-red-400">{p.t}</del>
                    : <ins key={i} className="rounded px-0.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 no-underline">{p.t}</ins>,
                  )}
                </div>
              </div>
            );
          })}
          <div className="rounded-xl border border-border px-3 py-2.5">
            <div className="text-[11px] font-semibold text-muted-foreground mb-1">{hi ? "पहला संदेश" : "Original message"}</div>
            <div className="text-sm whitespace-pre-wrap break-words text-muted-foreground">{original || (hi ? "(खाली)" : "(empty)")}</div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
