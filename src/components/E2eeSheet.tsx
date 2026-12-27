import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { setupE2ee, unlockE2ee, useE2ee } from "@/lib/e2ee";

/** Setup / unlock / reset sheet for end-to-end encryption keys. Opened from Settings > Security. */
export function E2eeSheet({ userId, onClose }: { userId: string; onClose: () => void }) {
  const status = useE2ee(userId);
  const [mounted, setMounted] = useState(false);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const creating = status === "none" || reset;
  const run = async () => {
    setMsg(null);
    if (creating) {
      if (pass.length < 8) return setMsg({ ok: false, text: "Passphrase kam se kam 8 akshar ka rakho." });
      if (pass !== pass2) return setMsg({ ok: false, text: "Dono passphrase same nahi hain." });
    }
    setBusy(true);
    try {
      if (creating) {
        await setupE2ee(userId, pass);
        setReset(false);
        setMsg({ ok: true, text: "Encryption chalu ho gaya." });
      } else {
        const ok = await unlockE2ee(userId, pass);
        setMsg(ok ? { ok: true, text: "Unlock ho gaya." } : { ok: false, text: "Passphrase galat hai." });
      }
      setPass(""); setPass2("");
    } catch (e) {
      setMsg({ ok: false, text: `Nahi ho paya: ${(e as Error).message}` });
    }
    setBusy(false);
  };

  const input = "mt-3 w-full py-3 px-4 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary text-sm";
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-card text-foreground w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 max-h-[90vh] overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-lg">🔐 End-to-end encryption</h3>

        {status === "unsupported" && (
          <p className="text-sm text-muted-foreground mt-3">Ye phone/browser ya server abhi encryption support nahi kar raha (SQL 30 chalaya hai?). Chat normal tarah chalti rahegi.</p>
        )}
        {status === "loading" && <p className="text-sm text-muted-foreground mt-3">Dekh raha hoon…</p>}

        {status === "ready" && !reset && (
          <>
            <p className="text-sm mt-3">✅ Is phone par encryption chalu hai. Jab dono taraf keys hongi, 1-to-1 text messages encrypt hokar jayenge.</p>
            <p className="text-xs text-muted-foreground mt-2">Naye phone par login karke yahi passphrase daalna hoga, warna purane encrypted messages nahi khulenge.</p>
            <button onClick={() => setReset(true)} className="mt-4 text-xs font-semibold text-destructive underline">Naye keys banao (purane encrypted messages nahi khulenge)</button>
          </>
        )}

        {(status === "none" || reset) && (
          <>
            <p className="text-sm text-muted-foreground mt-3">
              Ek passphrase chuno. Isse tumhari key ka backup lock hota hai. <b>Ye passphrase bhool gaye to purane encrypted messages wapas nahi aayenge</b> — mere paas ya server par iska koi recovery nahi hai.
            </p>
            <input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase (min 8)" className={input} />
            <input type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} placeholder="Passphrase dobara" className={input} />
          </>
        )}

        {status === "locked" && !reset && (
          <>
            <p className="text-sm text-muted-foreground mt-3">Is phone par key nahi hai. Apni passphrase daalo to purane encrypted messages khul jayenge.</p>
            <input type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase" className={input} />
            <button onClick={() => setReset(true)} className="mt-3 text-xs font-semibold text-destructive underline">Passphrase bhool gaye? Naye keys banao</button>
          </>
        )}

        {msg && <div className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ${msg.ok ? "bg-primary/15" : "bg-destructive/10 text-destructive"}`}>{msg.text}</div>}

        <p className="text-[11px] text-muted-foreground mt-4 leading-snug">
          Abhi sirf 1-to-1 <b>text</b> encrypted hai. Photo, voice, group, view-once, poll aur location-lock abhi encrypted nahi hain.
        </p>

        <div className="flex gap-2 mt-4 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-full text-sm font-semibold border border-border press">Band</button>
          {(creating || status === "locked") && (
            <button onClick={() => void run()} disabled={busy || !pass}
              className="px-5 py-2 rounded-full text-sm font-semibold text-primary-foreground shadow disabled:opacity-50 press"
              style={{ background: "var(--color-primary)" }}>
              {busy ? "…" : creating ? "Chalu karo" : "Unlock"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
