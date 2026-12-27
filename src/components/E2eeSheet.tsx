import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { setupE2ee, unlockE2ee, useE2ee } from "@/lib/e2ee";

function EyeBtn({ show, onToggle }: { show: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-label={show ? "Hide passphrase" : "Show passphrase"}
      className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground">
      {show ? <EyeOff size={20} /> : <Eye size={20} />}
    </button>
  );
}

/** Setup / unlock / reset sheet for end-to-end encryption keys. Opened from Settings > Security. */
export function E2eeSheet({ userId, onClose }: { userId: string; onClose: () => void }) {
  const status = useE2ee(userId);
  const [mounted, setMounted] = useState(false);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [reset, setReset] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const creating = status === "none" || reset;
  const run = async () => {
    setMsg(null);
    if (creating) {
      if (pass.length < 8) return setMsg({ ok: false, text: "Passphrase must be at least 8 characters." });
      if (pass !== pass2) return setMsg({ ok: false, text: "The two passphrases do not match." });
    }
    setBusy(true);
    try {
      if (creating) {
        await setupE2ee(userId, pass);
        setReset(false);
        setMsg({ ok: true, text: "Encryption is on." });
      } else {
        const ok = await unlockE2ee(userId, pass);
        setMsg(ok ? { ok: true, text: "Unlocked." } : { ok: false, text: "Wrong passphrase." });
      }
      setPass(""); setPass2("");
    } catch (e) {
      setMsg({ ok: false, text: `Failed: ${(e as Error).message}` });
    }
    setBusy(false);
  };

  const input = "mt-3 w-full py-3 px-4 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary text-sm";
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-card text-foreground w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 max-h-[90vh] overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-lg flex items-center gap-2"><ShieldCheck size={22} className="text-primary" />End-to-end encryption</h3>

        {status === "unsupported" && (
          <p className="text-sm text-muted-foreground mt-3">This phone, browser or server does not support encryption yet (has SQL 30 been run?). Chats keep working normally.</p>
        )}
        {status === "loading" && <p className="text-sm text-muted-foreground mt-3">Checking…</p>}

        {status === "ready" && !reset && (
          <>
            <p className="text-sm mt-3">Encryption is on for this phone. When both people have it on, 1-to-1 messages, photos and videos are sent encrypted.</p>
            <p className="text-xs text-muted-foreground mt-2">On a new phone, log in and enter this same passphrase, otherwise old encrypted messages will not open.</p>
            <button onClick={() => setReset(true)} className="mt-4 text-xs font-semibold text-destructive underline">Create new keys (old encrypted messages will not open)</button>
          </>
        )}

        {(status === "none" || reset) && (
          <>
            <p className="text-sm text-muted-foreground mt-3">
              Choose a passphrase. It locks the backup of your key. <b>If you forget it, your old encrypted messages cannot be recovered</b> — there is no recovery on the server or anywhere else.
            </p>
            <div className="relative"><input type={show ? "text" : "password"} autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase (min 8 characters)" className={`${input} pr-12`} /><EyeBtn show={show} onToggle={() => setShow((v) => !v)} /></div>
            <div className="relative"><input type={show ? "text" : "password"} autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} placeholder="Repeat passphrase" className={`${input} pr-12`} /><EyeBtn show={show} onToggle={() => setShow((v) => !v)} /></div>
          </>
        )}

        {status === "locked" && !reset && (
          <>
            <p className="text-sm text-muted-foreground mt-3">This phone does not have your key yet. Enter your passphrase to open your encrypted messages.</p>
            <div className="relative"><input type={show ? "text" : "password"} autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase" className={`${input} pr-12`} /><EyeBtn show={show} onToggle={() => setShow((v) => !v)} /></div>
            <button onClick={() => setReset(true)} className="mt-3 text-xs font-semibold text-destructive underline">Forgot your passphrase? Create new keys</button>
          </>
        )}

        {msg && <div className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ${msg.ok ? "bg-primary/15" : "bg-destructive/10 text-destructive"}`}>{msg.text}</div>}

        <p className="text-[11px] text-muted-foreground mt-4 leading-snug">
          Currently encrypted: 1-to-1 text, photos, videos and files. Not yet encrypted: voice messages, groups, view-once, polls and location-lock.
        </p>

        <div className="flex gap-2 mt-4 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-full text-sm font-semibold border border-border press">Close</button>
          {(creating || status === "locked") && (
            <button onClick={() => void run()} disabled={busy || !pass}
              className="px-5 py-2 rounded-full text-sm font-semibold text-primary-foreground shadow disabled:opacity-50 press"
              style={{ background: "var(--color-primary)" }}>
              {busy ? "…" : creating ? "Turn on" : "Unlock"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
