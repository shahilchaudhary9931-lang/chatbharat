import { useState } from "react";
import { ChevronDown, KeyRound, Link2, Lock, SearchCheck, ShieldCheck } from "lucide-react";
import { Sheet } from "./Sheet";

const SIGNS = [
  "They ask for an OTP, PIN, password or backup code",
  "They ask for money, a UPI payment or a QR scan",
  "They sent a link or an app file (APK) to open",
  "They say it is urgent, or threaten you",
  "They offer a prize, job or very high returns",
  "They claim to be family, a bank or police from a new number",
];

const E2EE = [
  "New 1-to-1 and group messages, photos, videos, files and new statuses are end-to-end encrypted.",
  "Not encrypted: location-locked messages, Kothrix AI chat, older messages, group names, reactions, profile and group photos.",
  "The server can still see who messaged whom, when, file type, size and document file names.",
  "Use a strong chat password that you don't use anywhere else.",
];

const LINKS = [
  "Read the part just before the first single “/”. In sbi.co.in.verify-kyc.top the real site is verify-kyc.top.",
  "Short links (bit.ly, tinyurl) hide where they go.",
  "A bank will not ask for your PIN or OTP through a link.",
  "Don't install APK files sent in chat.",
];

const BACKUP = [
  "Your chat password protects the encrypted key backup. Keep it somewhere safe and never share it.",
  "Without it, old messages can't be opened on a new phone.",
  "Screenshots and forwarded copies are not protected by kothrix.",
  "Turn on App lock, and sign out devices you no longer use.",
];

const RECOVERY = [
  ["App lock PIN", "On the lock screen tap “Forgot PIN?”. You are signed out, and the PIN is cleared after you sign in again."],
  ["Chat password", "It cannot be recovered. You can create a new one, but old messages and old locker items will not open."],
  ["Secret Locker PIN", "Open the locker, tap “Forgot PIN?” and set a new one using your chat password."],
];

export function SafetyGuideSheet({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState<string>("scam");
  const [ticked, setTicked] = useState<boolean[]>(() => SIGNS.map(() => false));
  const count = ticked.filter(Boolean).length;

  const panel = (id: string, title: string, Icon: typeof Lock, body: React.ReactNode) => (
    <div className="border-b border-border/60">
      <button type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? "" : id)} className="w-full flex items-center gap-3 py-3 text-left press active:scale-[0.99]">
        <Icon size={20} className="shrink-0" />
        <span className="flex-1 font-medium text-[15px]">{title}</span>
        <ChevronDown size={18} className={`transition-transform ${open === id ? "rotate-180" : ""}`} />
      </button>
      {open === id && <div className="pb-4 text-sm">{body}</div>}
    </div>
  );

  return (
    <Sheet title="Safety guide" onClose={onClose}>
      {panel("scam", "Scam check", SearchCheck, (
        <>
          <p className="text-xs text-muted-foreground mb-2">Tick everything that is true about the message.</p>
          {SIGNS.map((s, i) => (
            <label key={s} className="flex items-start gap-2.5 py-1.5">
              <input type="checkbox" className="mt-1" checked={ticked[i]} onChange={() => setTicked((t) => t.map((v, j) => (j === i ? !v : v)))} />
              <span>{s}</span>
            </label>
          ))}
          <div role="status" className={`mt-2 rounded-lg px-3 py-2 text-xs font-semibold ${count ? "bg-destructive/10 text-destructive" : "bg-muted"}`}>
            {count === 0 ? "Nothing ticked. This does not prove it is safe."
              : count === 1 ? "Be careful: confirm with the person by a call on a number you already know."
              : "Likely a scam: don't pay, don't share codes, don't open links. Block and report."}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Lost money to online fraud in India? Call 1930 or visit cybercrime.gov.in.</p>
        </>
      ))}
      {panel("links", "Spot fake links", Link2, <ul className="list-disc pl-5 space-y-1.5">{LINKS.map((t) => <li key={t}>{t}</li>)}</ul>)}
      {panel("backup", "Secure your chat backup", ShieldCheck, <ul className="list-disc pl-5 space-y-1.5">{BACKUP.map((t) => <li key={t}>{t}</li>)}</ul>)}
      {panel("e2ee", "Encryption tips", Lock, (
        <ul className="list-disc pl-5 space-y-1.5">{E2EE.map((t) => <li key={t}>{t}</li>)}</ul>
      ))}
      {panel("pin", "PIN and password recovery", KeyRound, (
        <div className="space-y-2.5">
          {RECOVERY.map(([h, t]) => <div key={h}><div className="font-semibold">{h}</div><div className="text-muted-foreground text-xs">{t}</div></div>)}
        </div>
      ))}
    </Sheet>
  );
}
