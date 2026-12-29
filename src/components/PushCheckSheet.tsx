import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useServerFn } from "@tanstack/react-start";
import { Check, X } from "lucide-react";
import { getVapidPublicKey, pushSelfTest, savePushSubscription } from "@/lib/push.functions";
import { runPushCheck, type CheckStep } from "@/lib/push-check";

/** Settings › Security › Notification check: runs every layer of web push and shows the first one that fails. */
export function PushCheckSheet({ onClose }: { onClose: () => void }) {
  const getKey = useServerFn(getVapidPublicKey);
  const save = useServerFn(savePushSubscription);
  const selfTest = useServerFn(pushSelfTest);
  const [mounted, setMounted] = useState(false);
  const [steps, setSteps] = useState<CheckStep[]>([]);
  const [running, setRunning] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const run = async () => {
    setSteps([]); setRunning(true);
    try {
      await runPushCheck(
        { getKey: () => getKey({}), save: (a) => save(a), selfTest: () => selfTest({}) },
        (s) => setSteps((p) => [...p, s]),
      );
    } catch (e) { setSteps((p) => [...p, { name: "Check", ok: false, detail: String((e as Error).message) }]); }
    setRunning(false);
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div className="max-h-[90vh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-card p-5 text-foreground sm:max-w-sm sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">Notification check</h3>
        <p className="mt-1 text-xs text-muted-foreground">Tests permission, service worker, subscription and the server, and sends you a test notification.</p>
        <ul className="mt-4 space-y-2">
          {steps.map((s) => (
            <li key={s.name} className="flex gap-2 text-sm">
              <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${s.ok ? "bg-primary/15 text-primary" : "bg-destructive/15 text-destructive"}`}>
                {s.ok ? <Check size={13} /> : <X size={13} />}
              </span>
              <span><b>{s.name}</b><span className="block text-xs text-muted-foreground">{s.detail}</span></span>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="press rounded-full border border-border px-4 py-2 text-sm font-semibold">Close</button>
          <button onClick={() => void run()} disabled={running} className="press rounded-full px-5 py-2 text-sm font-semibold text-primary-foreground shadow disabled:opacity-60" style={{ background: "var(--color-primary)" }}>
            {running ? "Checking…" : steps.length ? "Run again" : "Run check"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
