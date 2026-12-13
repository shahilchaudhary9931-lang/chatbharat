import { useEffect, useRef, useState } from "react";
import { useSecurity } from "@/lib/privacy-store";
import { verifyBiometric, verifyPin } from "@/lib/app-lock";

const SESSION_KEY = "cw_app_unlocked";
const RELOCK_AFTER_MS = 30_000;

export function AppLockGate() {
  const [s] = useSecurity();
  const [unlocked, setUnlocked] = useState(true);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const hiddenAt = useRef<number | null>(null);

  // Old "fingerprint"/"face" settings had no real check; they only count once a device credential exists.
  const mode: "off" | "pin" | "biometric" =
    s.appLock === "pin" && s.appLockPin ? "pin"
    : (s.appLock === "biometric" || s.appLock === "fingerprint" || s.appLock === "face") && s.appLockCred ? "biometric"
    : "off";

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (mode === "off") { setUnlocked(true); return; }
    setUnlocked(sessionStorage.getItem(SESSION_KEY) === "1");
  }, [mode]);

  // Lock again after the app was in the background for a while
  useEffect(() => {
    if (mode === "off") return;
    const onVis = () => {
      if (document.hidden) { hiddenAt.current = Date.now(); return; }
      if (hiddenAt.current && Date.now() - hiddenAt.current > RELOCK_AFTER_MS) {
        sessionStorage.removeItem(SESSION_KEY);
        setUnlocked(false);
      }
      hiddenAt.current = null;
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [mode]);

  if (mode === "off" || unlocked) return null;

  const done = () => {
    sessionStorage.setItem(SESSION_KEY, "1");
    setUnlocked(true);
    setPin(""); setErr("");
  };

  const unlockPin = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await verifyPin(s.appLockPin, pin);
    setBusy(false);
    if (ok) done(); else { setErr("Incorrect PIN"); setPin(""); }
  };

  const unlockBio = async () => {
    if (busy || !s.appLockCred) return;
    setBusy(true);
    const ok = await verifyBiometric(s.appLockCred);
    setBusy(false);
    if (ok) done(); else setErr("Couldn't verify. Try again.");
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background anim-page px-6">
      <div className="w-20 h-20 rounded-full flex items-center justify-center text-4xl mb-4"
        style={{ background: "color-mix(in oklab, var(--color-primary) 15%, transparent)" }}>{mode === "pin" ? "🔐" : "👆"}</div>
      <h1 className="text-xl font-semibold">KOTHRIX is locked</h1>
      <p className="text-sm text-muted-foreground mt-1">
        {mode === "pin" ? "Enter your PIN" : "Use your fingerprint, face or screen lock"}
      </p>

      {mode === "pin" ? (
        <div className="mt-6 w-full max-w-xs">
          <input
            autoFocus
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, "").slice(0, 6)); setErr(""); }}
            onKeyDown={(e) => e.key === "Enter" && void unlockPin()}
            placeholder="••••"
            className="w-full text-center text-2xl tracking-[0.5em] font-bold py-3 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary"
          />
          {err && <div className="text-xs text-destructive text-center mt-2">{err}</div>}
          <button onClick={() => void unlockPin()} disabled={busy || pin.length < 4}
            className="w-full mt-4 py-3 rounded-full font-semibold text-primary-foreground shadow press disabled:opacity-60"
            style={{ background: "var(--color-primary)" }}>Unlock</button>
        </div>
      ) : (
        <div className="mt-6 flex flex-col items-center">
          {err && <div className="text-xs text-destructive mb-2">{err}</div>}
          <button onClick={() => void unlockBio()} disabled={busy}
            className="py-3 px-8 rounded-full font-semibold text-primary-foreground shadow press disabled:opacity-60"
            style={{ background: "var(--color-primary)" }}>Unlock</button>
        </div>
      )}
    </div>
  );
}
