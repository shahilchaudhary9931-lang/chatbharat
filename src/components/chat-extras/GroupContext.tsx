import { AtSign, ChevronDown, ChevronUp, Pin } from "lucide-react";
import { Avatar } from "@/components/Avatar";

/** 1-line sticky bar under the header showing a pinned decision/plan. Tap = scroll to the message. */
export function PinnedStrip({ text, index, total, onTap, hi }: { text: string; index: number; total: number; onTap: () => void; hi: boolean }) {
  return (
    <button
      onClick={onTap}
      className="shrink-0 w-full flex items-center gap-2 px-3 py-1.5 text-left z-10 border-b border-border/60 press"
      style={{ background: "color-mix(in oklab, var(--color-card) 92%, transparent)", backdropFilter: "blur(8px)" }}
    >
      <Pin size={15} strokeWidth={2} className="text-primary shrink-0" />
      <span className="text-[11px] font-semibold text-primary shrink-0">{hi ? "तय / प्लान" : "Plan"}{total > 1 ? ` ${index + 1}/${total}` : ""}</span>
      <span className="text-xs truncate flex-1 text-foreground/90">{text}</span>
    </button>
  );
}

/** Floating "@" button: unread mention above (↑) or below (↓). */
export function MentionJump({ count, dir, onTap }: { count: number; dir: "up" | "down"; onTap: () => void }) {
  const Arrow = dir === "up" ? ChevronUp : ChevronDown;
  return (
    <div className="sticky bottom-3 h-0 flex justify-end pointer-events-none z-10">
      <button
        onClick={onTap}
        aria-label="unread mention"
        className="pointer-events-auto -translate-y-full inline-flex items-center gap-0.5 rounded-full bg-primary text-primary-foreground shadow-lg pl-2.5 pr-2 py-2 press anim-pop"
      >
        <AtSign size={18} strokeWidth={2.2} />
        {count > 1 && <span className="text-[11px] font-bold">{count}</span>}
        <Arrow size={16} strokeWidth={2.4} />
      </button>
    </div>
  );
}

/** Overlapping avatars of people who have seen a message, with "+N". */
export function SeenBy({ people, max = 4 }: { people: { id: string; name: string; avatar: string | null; hue: number }[]; max?: number }) {
  if (!people.length) return null;
  const shown = people.slice(0, max), rest = people.length - shown.length;
  return (
    <div className="mt-0.5 flex items-center" aria-label={`Seen by ${people.map((p) => p.name).join(", ")}`}>
      <div className="flex -space-x-1.5">
        {shown.map((p) => (
          <span key={p.id} className="rounded-full ring-2 ring-background inline-flex">
            <Avatar name={p.name} hue={p.hue} size={16} src={p.avatar} />
          </span>
        ))}
      </div>
      {rest > 0 && <span className="ml-1 text-[10px] font-semibold text-muted-foreground">+{rest}</span>}
    </div>
  );
}
