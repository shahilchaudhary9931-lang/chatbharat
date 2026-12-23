import { ArrowDown, RotateCw, WifiOff } from "lucide-react";

/** Subtle status bar above the composer while offline / while queued messages are flushing. */
export function OfflineBar({ online, pending, flushing, hi }: { online: boolean; pending: number; flushing: boolean; hi: boolean }) {
  if (online && !flushing) return null;
  return (
    <div
      className="mx-3 mb-1 flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-medium anim-pop"
      style={{ background: "color-mix(in oklab, var(--color-foreground) 8%, var(--color-card))", color: "var(--color-muted-foreground)" }}
      role="status"
    >
      {online ? <RotateCw size={13} className="animate-spin shrink-0" /> : <WifiOff size={13} className="shrink-0" />}
      <span className="truncate">
        {online
          ? (hi ? "वापस ऑनलाइन — भेज रहे हैं…" : "Back online — sending…")
          : pending > 0
            ? (hi ? `ऑफ़लाइन · ${pending} संदेश नेट आते ही भेजे जाएँगे` : `Offline · ${pending} message${pending > 1 ? "s" : ""} will send when you're back`)
            : (hi ? "ऑफ़लाइन — नेट आने पर संदेश भेजे जाएँगे" : "Offline — messages will send when you're back")}
      </span>
    </div>
  );
}

/** Floating "New messages ↓" chip, sticks to the bottom of the scroller. */
export function NewMessagesChip({ count, onTap, hi }: { count: number; onTap: () => void; hi: boolean }) {
  if (count <= 0) return null;
  return (
    <div className="sticky bottom-3 h-0 flex justify-center pointer-events-none z-10">
      <button
        onClick={onTap}
        className="pointer-events-auto -translate-y-full inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground shadow-lg px-3.5 py-1.5 text-xs font-semibold press anim-pop"
      >
        {hi ? `${count} नए संदेश` : `${count} new message${count > 1 ? "s" : ""}`}
        <ArrowDown size={14} strokeWidth={2.4} />
      </button>
    </div>
  );
}

/** Small red "Failed · Retry" pill for a message that didn't go through. */
export function RetryPill({ onRetry, hi }: { onRetry: () => void; hi: boolean }) {
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onRetry(); }}
      className="ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold press text-destructive align-bottom"
      style={{ background: "color-mix(in oklab, var(--color-destructive) 12%, transparent)", border: "1px solid color-mix(in oklab, var(--color-destructive) 30%, transparent)" }}
    >
      <RotateCw size={11} strokeWidth={2.4} />
      {hi ? "फिर भेजें" : "Retry"}
    </button>
  );
}
