import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** Bottom sheet used by the Safety center. Closes on backdrop tap, the X button or Escape. */
export function Sheet({ title, onClose, children, locked }: {
  title: string; onClose: () => void; children: ReactNode; locked?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = locked ? () => {} : onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => close.current()}>
      <div
        ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        className="bg-card text-foreground w-full max-w-md rounded-t-2xl max-h-[85vh] flex flex-col anim-slide-up outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 pt-4 pb-2">
          <h3 className="font-semibold text-lg flex-1">{title}</h3>
          <button type="button" aria-label="Close" disabled={locked} onClick={() => close.current()} className="p-1.5 rounded-full press disabled:opacity-40">
            <X size={20} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}
