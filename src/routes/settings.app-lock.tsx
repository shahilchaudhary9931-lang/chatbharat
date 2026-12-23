import { Ic } from "@/components/AppIcon";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SettingsHeader, Section, SettingsRow } from "@/components/SettingsShell";
import { useSecurity } from "@/lib/privacy-store";
import { biometricAvailable, hashPin, registerBiometric } from "@/lib/app-lock";

export const Route = createFileRoute("/settings/app-lock")({
  head: () => ({
    meta: [
      { title: "App Lock | KOTHRIX" },
      { name: "description", content: "Manage the KOTHRIX app lock preference." },
      { property: "og:title", content: "App Lock | KOTHRIX" },
      { property: "og:description", content: "Manage the KOTHRIX app lock preference." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AppLockPage,
});

function AppLockPage() {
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

  const turnOff = () => { setMsg(null); update({ appLock: "off", appLockPin: null, appLockCred: null }); };

  const enableBiometric = async () => {
    setMsg(null);
    if (!bioOk) {
      setMsg("This browser or phone can't use fingerprint/face here. Open KOTHRIX from chatbharat.lovable.app in Chrome, and make sure a screen lock is set on your phone.");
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
    <div className="min-h-screen bg-background pb-12">
      <SettingsHeader title="App lock" back="/settings" />
      <div className="px-6 py-6 text-center">
        <div className="w-14 h-14 rounded-full mx-auto flex items-center justify-center text-2xl"
          style={{ background: "color-mix(in oklab, var(--color-primary) 15%, transparent)" }}><Ic e="🔐" size={26} className="text-primary" /></div>
        <p className="text-xs text-muted-foreground mt-3 max-w-xs mx-auto">
          Ask for a PIN or your phone&apos;s fingerprint / face lock when KOTHRIX opens or comes back from the background. It protects the app on this phone only.
        </p>
      </div>

      {msg && <div className="mx-4 mb-3 rounded-lg bg-muted px-3 py-2 text-xs">{msg}</div>}

      <Section>
        <Choice label="Off" sub="App lock disabled" active={active === "off"} onClick={turnOff} />
        <Choice label="PIN" sub="4 to 6 digit code" active={active === "pin"} onClick={() => { setMsg(null); setPinPrompt(true); }} />
        <Choice
          label="Fingerprint / Face"
          sub={bioOk === false ? "Not available on this browser" : busy ? "Waiting for your phone…" : "Uses your phone's own lock"}
          active={active === "biometric"}
          onClick={() => void enableBiometric()}
        />
      </Section>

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
