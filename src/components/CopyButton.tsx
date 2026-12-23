import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/lib/copy";
import { tick } from "@/lib/feedback";

/** One-tap copy: instant "Copied" state (check icon) for 1.6 s, with tick + haptic. */
export function CopyButton({
  value, label, hi = false, className = "", children,
}: { value: string; label?: string; hi?: boolean; className?: string; children?: ReactNode }) {
  const [done, setDone] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  return (
    <button
      type="button"
      aria-label={label ?? (hi ? "कॉपी" : "Copy")}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={async (e) => {
        e.stopPropagation();
        const ok = await copyText(value);
        if (!ok) return;
        tick();
        setDone(true);
        if (timer.current) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setDone(false), 1600);
      }}
      className={`inline-flex items-center gap-1.5 press ${className}`}
    >
      {done ? <Check size={16} strokeWidth={2.2} /> : <Copy size={16} strokeWidth={2} />}
      {children ?? <span>{done ? (hi ? "कॉपी हो गया" : "Copied") : (label ?? (hi ? "कॉपी" : "Copy"))}</span>}
      {children && done && <span className="text-xs font-semibold">{hi ? "कॉपी हो गया" : "Copied"}</span>}
    </button>
  );
}
