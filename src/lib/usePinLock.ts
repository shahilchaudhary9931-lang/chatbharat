import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useSecurity } from "@/lib/privacy-store";
import { biometricAvailable, verifyBiometric, verifyPin } from "@/lib/app-lock";
import { forgetLocalKeys, useE2ee, type E2eeStatus } from "@/lib/e2ee";
import { clearThrottle, fmtWait, readThrottle, recordFailure, remainingMs, type Throttle } from "@/lib/pin-throttle";

const SESSION_KEY = "cw_app_unlocked";
const RESET_KEY = "cw_pin_reset"; // "signed-out" = the user chose Forgot PIN and has been signed out; the next real sign-in clears the PIN
const RELOCK_AFTER_MS = 30_000;
const BIO_SUCCESS_MS = 1200;
const BIO_FAIL_MS = 1400;

export interface PinLock {
  mode: "off" | "pin" | "biometric";
  /** true while the lock screen must be shown */
  locked: boolean;
  pin: string;
  setPin: (v: string) => void;
  error: string;
  busy: boolean;
  /** seconds-based message while cooling down, "" otherwise */
  cooldownText: string;
  cooling: boolean;
  shake: number;
  /** result animation of the last fingerprint attempt */
  bio: "idle" | "success" | "fail";
  canBiometric: boolean;
  e2eeStatus: E2eeStatus;
  submitPin: () => Promise<void>;
  unlockWithBiometric: () => Promise<void>;
  /** Forgot PIN: needs a fresh sign-in. The PIN is cleared only after the user signs in again with Supabase. */
  forgotPin: (opts: { wipeLocalKeys: boolean }) => Promise<string>;
}

export function usePinLock(): PinLock {
  const { user, loading, signOut } = useAuth();
  const [s, update] = useSecurity();
  const e2eeStatus = useE2ee(user?.id);
  const [unlocked, setUnlocked] = useState(true);
  const [bio, setBio] = useState<"idle" | "success" | "fail">("idle");
  const [pin, setPinRaw] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [throttle, setThrottle] = useState<Throttle>({ fails: 0, until: 0 });
  const [now, setNow] = useState(() => Date.now());
  const [shake, setShake] = useState(0);
  const [canBio, setCanBio] = useState(false);
  const hiddenAt = useRef<number | null>(null);

  // Old "fingerprint"/"face" settings had no real check; they only count once a device credential exists.
  const mode: PinLock["mode"] =
    s.appLock === "pin" && s.appLockPin ? "pin"
    : (s.appLock === "biometric" || s.appLock === "fingerprint" || s.appLock === "face") && s.appLockCred ? "biometric"
    : "off";

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (mode === "off") { setUnlocked(true); return; }
    setUnlocked(sessionStorage.getItem(SESSION_KEY) === "1");
    setThrottle(readThrottle());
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

  // Fingerprint / face / screen lock as a shortcut (the PIN or the account sign-in always stays as the fallback)
  useEffect(() => {
    let live = true;
    if (!s.appLockCred) { setCanBio(false); return; }
    void biometricAvailable().then((ok) => { if (live) setCanBio(ok); });
    return () => { live = false; };
  }, [s.appLockCred]);

  // Cool-down countdown
  const remaining = remainingMs(throttle, now);
  useEffect(() => {
    if (remaining <= 0) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [remaining > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Forgot-PIN completion: only after the app has really been signed out AND someone signs in again with Supabase.
  useEffect(() => {
    if (loading || !user) return;
    try {
      if (localStorage.getItem(RESET_KEY) === "signed-out") {
        localStorage.removeItem(RESET_KEY);
        clearThrottle();
        sessionStorage.removeItem(SESSION_KEY);
        update({ appLock: "off", appLockPin: null, appLockCred: null });
        setUnlocked(true);
      }
    } catch { /* ignore */ }
  }, [loading, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const setPin = useCallback((v: string) => { setPinRaw(v.replace(/\D/g, "").slice(0, 6)); setError(""); }, []);

  const done = () => {
    sessionStorage.setItem(SESSION_KEY, "1");
    clearThrottle();
    setThrottle({ fails: 0, until: 0 });
    setUnlocked(true);
    setPinRaw(""); setError("");
  };

  const failed = () => {
    const t = recordFailure();
    setThrottle(t); setNow(Date.now());
    setShake((n) => n + 1);
    setPinRaw("");
    const left = 5 - t.fails;
    setError(t.until ? "" : left > 0 && t.fails >= 3 ? `Incorrect PIN · ${left} ${left === 1 ? "try" : "tries"} left` : "Incorrect PIN");
  };

  const submitPin = async () => {
    if (busy || remainingMs(throttle) > 0 || pin.length < 4) return;
    setBusy(true);
    const ok = await verifyPin(s.appLockPin, pin);
    setBusy(false);
    if (ok) done(); else failed();
  };

  const unlockWithBiometric = async () => {
    if (busy || bio !== "idle" || !s.appLockCred || remainingMs(throttle) > 0) return;
    setBusy(true);
    const ok = await verifyBiometric(s.appLockCred);
    setBusy(false);
    if (ok) {
      // let the tick animation play, then open the app
      setBio("success");
      setTimeout(() => { done(); setBio("idle"); }, BIO_SUCCESS_MS);
    } else {
      setBio("fail");
      setError("Fingerprint didn't match. Try again, or use Forgot PIN to sign in again.");
      setTimeout(() => setBio("idle"), BIO_FAIL_MS);
    }
  };

  const forgotPin = async ({ wipeLocalKeys }: { wipeLocalKeys: boolean }): Promise<string> => {
    try {
      if (wipeLocalKeys && user) await forgetLocalKeys(user.id);
      await signOut();
      const { data } = await supabase.auth.getSession();
      if (data.session) return "Couldn't sign out. Check your connection and try again."; // never reset without really signing out
      localStorage.setItem(RESET_KEY, "signed-out");
      sessionStorage.removeItem(SESSION_KEY);
      setPinRaw(""); setError("");
      return "";
    } catch {
      return "Couldn't sign out. Check your connection and try again.";
    }
  };

  const cooling = remaining > 0;
  // With no signed-in user there is nothing to protect (and the sign-in page must stay reachable)
  const locked = mode !== "off" && !unlocked && (loading || !!user);

  // Fingerprint-only lock: ask for the fingerprint as soon as the lock screen shows (no tap on Unlock needed).
  // Tried once per lock; if the browser refuses (cancelled, page not focused), the Unlock button stays as the fallback.
  const bioRef = useRef(unlockWithBiometric);
  bioRef.current = unlockWithBiometric;
  const autoTried = useRef(false);
  useEffect(() => {
    if (!locked) { autoTried.current = false; return; }
    if (mode !== "biometric" || loading || autoTried.current) return;
    const go = () => {
      if (autoTried.current || document.visibilityState !== "visible") return;
      autoTried.current = true;
      void bioRef.current();
    };
    go();
    document.addEventListener("visibilitychange", go);
    return () => document.removeEventListener("visibilitychange", go);
  }, [locked, mode, loading]);

  return {
    mode, locked, pin, setPin, error, busy, shake, bio,
    cooling,
    cooldownText: cooling ? `Too many wrong tries. Try again in ${fmtWait(remaining)}.` : "",
    canBiometric: canBio, e2eeStatus,
    submitPin, unlockWithBiometric, forgotPin,
  };
}
