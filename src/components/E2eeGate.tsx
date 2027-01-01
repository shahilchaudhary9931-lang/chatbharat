import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { initE2ee, setupE2ee, unlockE2ee, useE2ee } from "@/lib/e2ee";

/** Encryption is not optional: a signed-in user creates (or enters) the chat password before using the app. */
export function E2eeGate() {
  const { user, signOut } = useAuth();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const status = useE2ee(user?.id);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [show, setShow] = useState(false);
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // if the key check failed (no internet), try again when the network / app comes back
  useEffect(() => {
    if (!user) return;
    const again = () => { void initE2ee(user.id); };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => { window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [user]);
  useEffect(() => { setPass(""); setPass2(""); setReset(false); setErr(""); }, [user?.id]);

  if (!user || (status !== "none" && status !== "locked") || typeof document === "undefined") return null;
  const creating = status === "none" || reset;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (creating && pass.length < 8) return setErr(hi ? "कम से कम 8 अक्षर" : "At least 8 characters");
    if (creating && pass !== pass2) return setErr(hi ? "दोनों password अलग हैं" : "The two passwords do not match");
    setBusy(true);
    try {
      if (creating) await setupE2ee(user.id, pass);
      else if (!(await unlockE2ee(user.id, pass))) setErr(hi ? "गलत password" : "Wrong password");
    } catch (x) {
      setErr((x as Error).message);
    }
    setBusy(false);
  };

  const input = "w-full py-3 px-4 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary text-sm";
  return createPortal(
    <div className="fixed inset-0 z-[90] overflow-y-auto bg-background text-foreground px-6 py-10" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="mx-auto max-w-sm flex flex-col gap-3">
        <ShieldCheck size={44} className="text-primary" />
        <h1 className="text-xl font-semibold">{creating ? (hi ? "अपना chat password बनाएँ" : "Create your chat password") : (hi ? "Chat password डालें" : "Enter your chat password")}</h1>
        <p className="text-sm text-muted-foreground">
          {creating
            ? (hi ? "आपके संदेश end-to-end encrypted हैं। नए phone पर इसी password से पुराने संदेश खुलेंगे। भूल गए तो पुराने संदेश वापस नहीं आएँगे।" : "Your messages are end-to-end encrypted. This password opens them on a new phone. If you forget it, old messages cannot be recovered.")
            : (hi ? "इस phone पर संदेश खोलने के लिए।" : "Needed to open your messages on this phone.")}
        </p>
        <div className="relative">
          <input type={show ? "text" : "password"} autoComplete={creating ? "new-password" : "current-password"} value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Chat password" className={`${input} pr-12`} />
          <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-muted-foreground">
            {show ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>
        {creating && <input type={show ? "text" : "password"} autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} placeholder={hi ? "Password दोबारा" : "Repeat password"} className={input} />}
        {err && <p className="text-xs font-medium text-destructive">{err}</p>}
        <button type="submit" disabled={busy || !pass} className="py-3 rounded-full text-sm font-semibold text-primary-foreground disabled:opacity-50" style={{ background: "var(--color-primary)" }}>
          {busy ? "…" : creating ? (hi ? "आगे बढ़ें" : "Continue") : (hi ? "खोलें" : "Unlock")}
        </button>
        {status === "locked" && (
          <button type="button" onClick={() => { setReset((r) => !r); setErr(""); }} className="text-xs font-semibold text-destructive underline">
            {reset ? (hi ? "वापस" : "Back") : (hi ? "Password भूल गए? नया बनाएँ (पुराने संदेश नहीं खुलेंगे)" : "Forgot it? Create a new one (old messages will not open)")}
          </button>
        )}
        <button type="button" onClick={() => void signOut()} className="text-xs text-muted-foreground underline">{hi ? "Sign out" : "Sign out"}</button>
      </form>
    </div>,
    document.body,
  );
}
