import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Fingerprint, Lock, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import type { PinLock } from "@/lib/usePinLock";

/** Full-screen lock shown when the app is locked (PIN or fingerprint). Uses the theme colours and respects reduced motion. */
export function PinLockScreen({ lock }: { lock: PinLock }) {
  const [mounted, setMounted] = useState(false);
  const [forgot, setForgot] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const { mode, pin, setPin, error, busy, cooling, cooldownText, shake, canBiometric, e2eeStatus, bio } = lock;
  const e2eeOn = e2eeStatus === "ready";

  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-between bg-background px-6 pt-24 pb-8" role="dialog" aria-modal="true" aria-label="kothrix is locked">
      <style>{`
        @media (prefers-reduced-motion: no-preference) {
          @keyframes pinShake { 0%,100% { transform: translateX(0); } 20% { transform: translateX(-8px); } 40% { transform: translateX(7px); } 60% { transform: translateX(-5px); } 80% { transform: translateX(3px); } }
          .pin-shake { animation: pinShake 360ms ease; }
          .bio-fp { animation: bioFp 380ms ease-in both; }
          .bio-ring { animation: bioDraw 480ms ease-out 220ms both; }
          .bio-fill { animation: bioFade 320ms ease-out 640ms both; }
          .bio-mark { animation: bioDraw 320ms ease-out 700ms both; }
          .bio-fail-shake { animation: pinShake 420ms ease 700ms both; }
          @keyframes bioFp { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.8); } }
          @keyframes bioDraw { from { stroke-dashoffset: 1; opacity: 1; } to { stroke-dashoffset: 0; opacity: 1; } }
          @keyframes bioFade { from { opacity: 0; } to { opacity: 1; } }
        }
      `}</style>

      <div className="flex w-full flex-col items-center">
        {bio !== "idle" ? (
          <BioResult kind={bio} />
        ) : (
          <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full text-primary"
            style={{ background: "color-mix(in oklab, var(--color-primary) 14%, transparent)" }}>
            {mode === "pin" ? <Lock size={34} strokeWidth={2} /> : <Fingerprint size={36} strokeWidth={1.8} />}
          </div>
        )}
        <h1 className="text-xl font-semibold">kothrix is locked</h1>
        <p className="mt-1 text-sm text-muted-foreground">{mode === "pin" ? "Enter your PIN" : "Use your fingerprint, face or screen lock"}</p>

        {mode === "pin" ? (
          <div className="mt-6 w-full max-w-xs">
            <input
              key={shake}
              autoFocus
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              disabled={cooling}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void lock.submitPin()}
              placeholder="••••"
              aria-label="PIN"
              aria-invalid={!!error}
              className={`w-full rounded-lg bg-muted py-3 text-center text-2xl font-bold tracking-[0.5em] outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 ${shake ? "pin-shake" : ""}`}
            />
            <div className="mt-2 min-h-[18px] text-center text-xs text-destructive" aria-live="polite">{cooling ? cooldownText : error}</div>
            <button onClick={() => void lock.submitPin()} disabled={busy || cooling || pin.length < 4}
              className="press mt-3 w-full rounded-full py-3 font-semibold text-primary-foreground shadow disabled:opacity-60"
              style={{ background: "var(--color-primary)" }}>
              {busy ? "Checking…" : "Unlock"}
            </button>
          </div>
        ) : (
          <div className="mt-6 flex w-full max-w-xs flex-col items-center">
            <div className="mb-2 min-h-[18px] text-center text-xs text-destructive" aria-live="polite">{error}</div>
            <button onClick={() => void lock.unlockWithBiometric()} disabled={busy}
              className="press w-full rounded-full py-3 font-semibold text-primary-foreground shadow disabled:opacity-60"
              style={{ background: "var(--color-primary)" }}>
              {busy ? "Checking…" : "Unlock"}
            </button>
          </div>
        )}

        {mode === "pin" && canBiometric && (
          <button onClick={() => void lock.unlockWithBiometric()} disabled={busy || cooling}
            className="press mt-3 inline-flex items-center gap-2 rounded-full border border-border px-5 py-2 text-sm font-medium disabled:opacity-50">
            <Fingerprint size={18} /> Use fingerprint
          </button>
        )}

        <button onClick={() => setForgot(true)} className="mt-5 text-sm text-muted-foreground underline underline-offset-4">
          Forgot PIN?
        </button>
      </div>

      <div className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${e2eeOn ? "text-primary" : "text-muted-foreground"}`}
        style={{ background: e2eeOn ? "color-mix(in oklab, var(--color-primary) 12%, transparent)" : "var(--color-muted)" }}>
        {e2eeOn ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
        {e2eeOn ? "E2EE protected" : "E2EE not set up"}
      </div>

      {forgot && <ForgotPinDialog e2eeStatus={e2eeStatus} onClose={() => setForgot(false)} onConfirm={lock.forgotPin} />}
    </div>,
    document.body,
  );
}

function ForgotPinDialog({ e2eeStatus, onClose, onConfirm }: {
  e2eeStatus: PinLock["e2eeStatus"];
  onClose: () => void;
  onConfirm: (o: { wipeLocalKeys: boolean }) => Promise<string>;
}) {
  const [wipe, setWipe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const hasKeys = e2eeStatus === "ready";

  const go = async () => {
    setBusy(true); setErr("");
    const e = await onConfirm({ wipeLocalKeys: wipe });
    if (e) { setErr(e); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/55 sm:items-center" onClick={busy ? undefined : onClose}>
      <div className="max-h-[90vh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-card p-5 text-foreground sm:max-w-sm sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-lg font-semibold"><ShieldAlert size={22} className="text-primary" />Reset PIN?</div>
        <p className="mt-3 text-sm text-muted-foreground">
          A PIN can't be reset without proving it's you. You'll be <b className="text-foreground">signed out</b>, and after you sign in again with your account the PIN lock is removed. Then you can set a new PIN in Settings › Security.
        </p>

        {hasKeys && (
          <div className="mt-3 rounded-lg bg-muted p-3 text-xs leading-snug">
            <div className="font-semibold">About your encrypted chats</div>
            <p className="mt-1 text-muted-foreground">
              Your encryption key is separate from this PIN and stays on this phone, so normally nothing is lost. Keep your encryption passphrase safe: it is the only way to restore messages on a new phone.
            </p>
            <label className="mt-2 flex items-start gap-2">
              <input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} className="mt-0.5" />
              <span>Also remove the encryption key from this phone. Old encrypted messages stay unreadable until you enter your encryption passphrase again; without it they cannot be restored.</span>
            </label>
          </div>
        )}

        {err && <div className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{err}</div>}

        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} disabled={busy} className="press rounded-full border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">Cancel</button>
          <button onClick={() => void go()} disabled={busy} className="press rounded-full px-5 py-2 text-sm font-semibold text-primary-foreground shadow disabled:opacity-60" style={{ background: "var(--color-primary)" }}>
            {busy ? "Signing out…" : "Sign out & reset"}
          </button>
        </div>
      </div>
    </div>
  );
}

const OK_GREEN = "#1fd28a";
const BAD_RED = "#ef4444";

/** Fingerprint result: the print fades, a ring draws and fills, then a tick (match) or a cross (no match) appears. Reduced motion shows the final state straight away. */
function BioResult({ kind }: { kind: "success" | "fail" }) {
  const ok = kind === "success";
  const color = ok ? OK_GREEN : BAD_RED;
  return (
    <div className={`relative mb-4 h-20 w-20 ${ok ? "" : "bio-fail-shake"}`} role="img" aria-label={ok ? "Fingerprint matched" : "Fingerprint did not match"}>
      <div className="bio-fp absolute inset-0 flex items-center justify-center" style={{ color, opacity: 0 }}>
        <Fingerprint size={48} strokeWidth={1.8} />
      </div>
      <svg viewBox="0 0 80 80" className="absolute inset-0 h-full w-full" fill="none">
        <circle className="bio-fill" cx="40" cy="40" r="35" fill={color} />
        <circle className="bio-ring" cx="40" cy="40" r="35" stroke={color} strokeWidth="4" pathLength={1} strokeDasharray="1" strokeDashoffset="0" strokeLinecap="round" transform="rotate(-90 40 40)" />
        {ok ? (
          <path className="bio-mark" d="M25 41 L36 52 L56 29" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset="0" />
        ) : (
          <path className="bio-mark" d="M28 28 L52 52 M52 28 L28 52" stroke="#fff" strokeWidth="5" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="0" />
        )}
      </svg>
    </div>
  );
}
