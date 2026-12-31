import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { Ic } from "@/components/AppIcon";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { SettingsHeader, Section, SettingsRow } from "@/components/SettingsShell";
import { useSecurity } from "@/lib/privacy-store";
import { biometricAvailable, hashPin, registerBiometric, verifyBiometric, verifyPin } from "@/lib/app-lock";
import { clearThrottle, fmtWait, readThrottle, recordFailure, remainingMs } from "@/lib/pin-throttle";

export const Route = createFileRoute("/settings/app-lock")({
  head: () => ({
    meta: [
      { title: "App Lock | kothrix" },
      { name: "description", content: "Manage the kothrix app lock preference." },
      { property: "og:title", content: "App Lock | kothrix" },
      { property: "og:description", content: "Manage the kothrix app lock preference." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AppLockPage,
});

function AppLockPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true }); // soft bounce at the top/bottom
  const [s, update] = useSecurity();
  const [pinPrompt, setPinPrompt] = useState(false);
  const [pin, setPin] = useState("");
  const [bioOk, setBioOk] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { void biometricAvailable().then(setBioOk); }, []);

  const active: "off" | "pin" | "biometric" =
    s.appLock === "pin" && s.appLockPin ? "pin"
    : (s.appLock === "biometric" || s.appLock === "fingerprint" || s.appLock === "face") && s.appLockCred ? "biometric"
    : "off";

  // Changing or switching off an active lock first needs the CURRENT PIN / fingerprint.
  type Action = "off" | "pin" | "bio";
  const [pending, setPending] = useState<Action | null>(null);
  const [curPin, setCurPin] = useState("");
  const [curErr, setCurErr] = useState("");
  const [, tick] = useState(0);
  const [verifying, setVerifying] = useState(false);

  const run = (a: Action) => {
    if (a === "off") { setMsg(null); update({ appLock: "off", appLockPin: null, appLockCred: null }); clearThrottle(); }
    else if (a === "pin") { setMsg(null); setPinPrompt(true); }
    else void enableBiometricNow();
  };

  const guard = async (a: Action) => {
    if (active === "off") { run(a); return; }
    if (active === "biometric") {
      if (!s.appLockCred) return;
      setMsg("Confirm with your fingerprint / face to continue.");
      const ok = await verifyBiometric(s.appLockCred);
      if (ok) { setMsg(null); run(a); } else setMsg("Couldn't verify. Nothing was changed.");
      return;
    }
    setCurPin(""); setCurErr(""); setPending(a);
  };

  const wait = remainingMs(readThrottle());
  useEffect(() => {
    if (!pending || wait <= 0) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [pending, wait > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const confirmCurrent = async () => {
    if (!pending || verifying || curPin.length < 4 || remainingMs(readThrottle()) > 0) return;
    setVerifying(true);
    const ok = await verifyPin(s.appLockPin, curPin);
    setVerifying(false);
    if (ok) { clearThrottle(); const a = pending; setPending(null); setCurPin(""); run(a); return; }
    const t = recordFailure();
    setCurPin("");
    setCurErr(t.until ? "" : "Incorrect PIN");
  };

  const turnOff = () => void guard("off");

  const enableBiometric = () => void guard("bio");
  const enableBiometricNow = async () => {
    setMsg(null);
    if (!bioOk) {
      setMsg("This browser or phone can't use fingerprint/face here. Open kothrix from chatbharat.lovable.app in Chrome, and make sure a screen lock is set on your phone.");
      return;
    }
    setBusy(true);
    try {
      const cred = await registerBiometric();
      update({ appLock: "biometric", appLockCred: cred, appLockPin: null });
      sessionStorage.setItem("cw_app_unlocked", "1");
      setMsg("Fingerprint / face lock is on.");
    } catch {
      setMsg("Couldn't set it up. Try again and confirm with your fingerprint, face or screen lock.");
    } finally {
      setBusy(false);
    }
  };

  const savePin = async () => {
    if (pin.length < 4) return;
    const hashed = await hashPin(pin);
    update({ appLock: "pin", appLockPin: hashed, appLockCred: null });
    sessionStorage.setItem("cw_app_unlocked", "1");
    setPinPrompt(false); setPin(""); setMsg("PIN lock is on.");
  };

  return (
    <div ref={pageRef} className="min-h-screen bg-background pb-12">
      <SettingsHeader title="App lock" back="/settings" />
      <div className="px-6 py-6 text-center">
        <div className="w-14 h-14 rounded-full mx-auto flex items-center justify-center text-2xl"
          style={{ background: "color-mix(in oklab, var(--color-primary) 15%, transparent)" }}><Ic e="🔐" size={26} className="text-primary" /></div>
        <p className="text-xs text-muted-foreground mt-3 max-w-xs mx-auto">
          Ask for a PIN or your phone&apos;s fingerprint / face lock when kothrix opens or comes back from the background. It protects the app on this phone only.
        </p>
      </div>

      {msg && <div className="mx-4 mb-3 rounded-lg bg-muted px-3 py-2 text-xs">{msg}</div>}

      <Section>
        <Choice label="Off" sub="App lock disabled" active={active === "off"} onClick={turnOff} />
        <Choice label="PIN" sub="4 to 6 digit code" active={active === "pin"} onClick={() => void guard("pin")} />
        <Choice
          label="Fingerprint / Face"
          sub={bioOk === false ? "Not available on this browser" : busy ? "Waiting for your phone…" : "Uses your phone's own lock"}
          active={active === "biometric"}
          onClick={() => void enableBiometric()}
        />
      </Section>

      {pending && createPortal(
        <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50" onClick={() => setPending(null)}>
          <div className="bg-card text-foreground w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-lg">Enter your current PIN</h3>
            <p className="text-xs text-muted-foreground mt-1">{pending === "off" ? "To turn the app lock off," : "To change the app lock,"} confirm it&apos;s you first.</p>
            <input
              autoFocus type="password" inputMode="numeric" autoComplete="off" maxLength={6}
              value={curPin} disabled={wait > 0}
              onChange={(e) => { setCurPin(e.target.value.replace(/\D/g, "").slice(0, 6)); setCurErr(""); }}
              onKeyDown={(e) => e.key === "Enter" && void confirmCurrent()}
              placeholder="••••"
              className="mt-4 w-full text-center text-2xl tracking-[0.5em] font-bold py-3 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
            />
            <div className="mt-2 min-h-[18px] text-center text-xs text-destructive" aria-live="polite">
              {wait > 0 ? `Too many wrong tries. Try again in ${fmtWait(wait)}.` : curErr}
            </div>
            <div className="flex gap-2 mt-4 justify-end">
              <button onClick={() => setPending(null)} className="px-4 py-2 rounded-full text-sm font-semibold border border-border press">Cancel</button>
              <button onClick={() => void confirmCurrent()} disabled={verifying || wait > 0 || curPin.length < 4}
                className="px-5 py-2 rounded-full text-sm font-semibold text-primary-foreground shadow disabled:opacity-50 press"
                style={{ background: "var(--color-primary)" }}>{verifying ? "Checking…" : "Confirm"}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {pinPrompt && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40">
          <div className="bg-card w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 anim-slide-up">
            <h3 className="font-semibold text-lg">Set app lock PIN</h3>
            <input
              autoFocus
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••"
              className="mt-4 w-full text-center text-2xl tracking-[0.5em] font-bold py-3 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary"
            />
            <div className="flex gap-2 mt-5 justify-end">
              <button onClick={() => { setPinPrompt(false); setPin(""); }} className="px-4 py-2 rounded-full text-sm font-semibold border border-border press">Cancel</button>
              <button onClick={() => void savePin()} disabled={pin.length < 4}
                className="px-5 py-2 rounded-full text-sm font-semibold text-primary-foreground shadow disabled:opacity-50 press"
                style={{ background: "var(--color-primary)" }}>Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Choice({ label, sub, active, onClick }: { label: string; sub: string; active: boolean; onClick: () => void }) {
  return (
    <SettingsRow
      title={label}
      subtitle={sub}
      onClick={onClick}
      right={<span className={`w-5 h-5 rounded-full border-2 ${active ? "border-primary" : "border-border"} flex items-center justify-center`}>
        {active && <span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--color-primary)" }} />}
      </span>}
    />
  );
}
