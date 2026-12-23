import { Waves } from "lucide-react";

/**
 * Subtle "you're both here" pill that floats just under the chat header (zero height, so nothing jumps).
 * Fades in/out via opacity + a few px of movement; honours reduced-motion.
 */
export function EchoPill({ mounted, visible, hi }: { mounted: boolean; visible: boolean; hi: boolean }) {
  if (!mounted) return null;
  return (
    <div className="relative h-0 z-20 pointer-events-none" role="status" aria-live="polite">
      <div className="absolute inset-x-0 top-2 flex justify-center">
        <div
          className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold text-primary shadow-sm backdrop-blur-sm transition-all duration-[400ms] ease-out motion-reduce:transition-none"
          style={{
            background: "color-mix(in oklab, var(--color-card) 88%, var(--color-primary) 12%)",
            borderColor: "color-mix(in oklab, var(--color-primary) 35%, transparent)",
            opacity: visible ? 1 : 0,
            transform: visible ? "translateY(0)" : "translateY(-6px)",
          }}
        >
          <Waves size={14} strokeWidth={2.1} aria-hidden />
          {hi ? "आप दोनों अभी यहाँ हैं।" : "Both of you are here right now."}
        </div>
      </div>
    </div>
  );
}
