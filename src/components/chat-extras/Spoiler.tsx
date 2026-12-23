import { useEffect, useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { isSpoilerOpen, markSpoilerOpen } from "@/lib/spoiler";
import { tick } from "@/lib/feedback";

/**
 * Wraps a spoiler message body. The receiver sees it blurred until they tap; the sender always sees it clear.
 * This is a "don't spoil it at a glance" blur, not encryption.
 */
export function SpoilerBlock({
  id, hide, hi, children,
}: { id: string; hide: boolean; hi: boolean; children: (revealed: boolean) => ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(isSpoilerOpen(id)); }, [id]);
  const revealed = !hide || open;

  if (revealed) {
    return (
      <div>
        <div className="mb-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
          <EyeOff size={11} strokeWidth={2} />{hi ? "स्पॉइलर" : "Spoiler"}
        </div>
        <div>{children(true)}</div>
      </div>
    );
  }

  return (
    <div className="relative min-h-[2.5rem] min-w-[8.5rem] overflow-hidden rounded-xl">
      <div aria-hidden style={{ filter: "blur(14px)", pointerEvents: "none", userSelect: "none", transform: "scale(1.02)" }}>
        {children(false)}
      </div>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); tick(); markSpoilerOpen(id); setOpen(true); }}
        className="absolute inset-0 flex items-center justify-center press"
        aria-label={hi ? "स्पॉइलर दिखाएँ" : "Reveal spoiler"}
      >
        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
          <Eye size={14} strokeWidth={2} />{hi ? "दिखाने के लिए टैप करें" : "Tap to reveal"}
        </span>
      </button>
    </div>
  );
}
