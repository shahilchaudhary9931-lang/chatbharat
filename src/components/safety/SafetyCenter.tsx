import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  AlertTriangle, Ban, BookOpen, ChevronLeft, ChevronRight, Flag, Frown, LifeBuoy,
  Link2, Loader2, ShieldAlert,
} from "lucide-react";
import { Section } from "@/components/SettingsShell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useSafetySettings, type SafetyKey } from "@/lib/safety-settings";
import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { BlockedUsersSheet } from "./BlockedUsersSheet";
import { ReportProblemSheet } from "./ReportProblemSheet";
import { SafetyGuideSheet } from "./SafetyGuideSheet";
import { Sheet } from "./Sheet";

type Open = null | SafetyKey | "blocked" | "report" | "guide";

const PROTECTIONS: { key: SafetyKey; icon: typeof Link2; title: string; sub: string; info: string[] }[] = [
  {
    key: "report_spam_links", icon: Link2, title: "Report spam links", sub: "Link caution for unknown senders",
    info: [
      "When on: if someone who is not in your contacts, and whom you haven't replied to, sends a link, the card at the top of the chat warns you.",
      "The check happens on your phone. Links are not scanned for viruses, and nothing is reported automatically. Use Report in that chat to report the person.",
    ],
  },
  {
    key: "detect_abuse", icon: Frown, title: "Detect abusive behavior", sub: "No automatic filter yet",
    info: [
      "Phone filter: not available yet. Server filter: not possible for encrypted chats, because the server cannot read them.",
      "This switch only saves your preference. It does not block or hide any message today.",
      "If someone abuses you, open the chat and use Report or Block.",
    ],
  },
  {
    key: "report_suspicious", icon: ShieldAlert, title: "Report suspicious activity", sub: "Check your sign-in activity",
    info: [
      "This switch saves your preference. Nothing is sent to anyone automatically.",
    ],
  },
  {
    key: "warn_spam_accounts", icon: AlertTriangle, title: "Warnings for spam accounts", sub: "Reported or very new accounts",
    info: [
      "When on, the card for an unknown sender shows a warning if 3 or more different people have reported them, or the account is less than 3 days old.",
      "A warning is not proof, and no warning does not mean the person is safe.",
    ],
  },
];

const rowClass = "flex-1 min-w-0 flex items-center gap-4 py-3.5 pl-4 text-left press active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60";

function RowBody({ icon: Icon, title, sub }: { icon: typeof Link2; title: string; sub?: string }) {
  return (
    <>
      <span className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--color-primary) 15%, transparent)" }}>
        <Icon size={20} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-medium truncate">{title}</span>
        {sub && <span className="block text-xs text-muted-foreground mt-0.5 truncate">{sub}</span>}
      </span>
    </>
  );
}

function ActionRow({ icon, title, sub, onClick }: { icon: typeof Link2; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${rowClass} w-full pr-4 border-b border-border/60`}>
      <RowBody icon={icon} title={title} sub={sub} />
      <ChevronRight size={18} className="shrink-0 text-muted-foreground" />
    </button>
  );
}

function SessionAudit({ notify }: { notify: (text: string) => void }) {
  const { user } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const when = (v?: string) => (v ? new Date(v).toLocaleString() : "Not available");
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const device = `${/Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone/iPad" : /Windows/i.test(ua) ? "Windows" : /Mac/i.test(ua) ? "Mac" : "Unknown device"} · ${/Edg\//.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser"}`;

  const signOutOthers = async () => {
    setBusy(true);
    let ok = false;
    try { ok = !(await supabase.auth.signOut({ scope: "others" })).error; } catch { ok = false; }
    setBusy(false); setConfirm(false);
    notify(ok ? "Other devices signed out" : "Couldn't sign out other devices. Try again.");
  };

  const facts: [string, ReactNode][] = [
    ["This device", device],
    ["Last sign-in", when(user?.last_sign_in_at)],
    ["Sign-in method", user?.app_metadata?.provider ?? "Not available"],
    ["Account created", when(user?.created_at)],
  ];

  return (
    <div className="mt-3">
      <div className="rounded-xl bg-muted px-3 py-1">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-1.5 text-xs">
            <span className="text-muted-foreground">{k}</span><span className="font-semibold text-right">{v}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">A list of your other devices and their locations is not available. If you don't recognise the last sign-in, sign out other devices and change your password.</p>
      <button type="button" disabled={busy} onClick={() => (confirm ? void signOutOthers() : setConfirm(true))} className="mt-3 w-full py-2.5 rounded-full border border-destructive text-destructive text-sm font-semibold press active:scale-[0.99] disabled:opacity-50">
        {busy ? "Signing out…" : confirm ? "Tap again to confirm" : "Sign out other devices"}
      </button>
    </div>
  );
}

export function SafetyCenter() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true });
  const router = useRouter();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings, status, saving, save, reload } = useSafetySettings(user?.id);
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const back = () => {
    if (router.history.canGoBack()) router.history.back();
    else void navigate({ to: "/settings" });
  };

  const toggle = async (key: SafetyKey) => {
    if (status !== "ready") return setToast(status === "loading" ? "Still loading…" : "Settings not loaded. Tap Retry.");
    const next = !settings[key];
    const ok = await save(key, next);
    setToast(ok ? `Saved: ${next ? "On" : "Off"}` : "Not saved. Check your internet and try again.");
  };

  const detail = PROTECTIONS.find((p) => p.key === open);

  const switchButton = (key: SafetyKey, title: string) => (
    <button
      type="button" role="switch" aria-checked={settings[key]} aria-label={title}
      disabled={saving[key] || status === "loading"}
      onClick={() => void toggle(key)}
      className="shrink-0 self-stretch flex items-center px-4 press disabled:opacity-50"
    >
      <span className="relative block w-12 h-6 rounded-full transition-colors" style={{ background: settings[key] ? "var(--color-primary)" : "var(--color-border)" }}>
        <span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform" style={{ transform: settings[key] ? "translateX(24px)" : "translateX(0)" }} />
      </span>
    </button>
  );

  return (
    <>
      {/* sheets and the toast stay outside pageRef: its stretch transform would break position: fixed */}
      <div ref={pageRef} className="min-h-screen bg-background pb-12">
        <header className="px-3 py-3 flex items-center gap-3 sticky top-0 z-20" style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}>
          <button type="button" aria-label="Back" onClick={back} className="p-1.5 -ml-1 rounded-full hover:bg-white/10 press">
            <ChevronLeft size={22} />
          </button>
          <h1 className="font-semibold text-lg flex-1 truncate">Safety center</h1>
          {status === "loading" && <Loader2 size={18} className="animate-spin" aria-label="Loading" />}
        </header>

        <div className="px-6 py-6 text-center bg-card border-b border-border">
          <LifeBuoy size={40} className="mx-auto" />
          <h2 className="mt-3 font-semibold text-lg">Stay safe on kothrix</h2>
          <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">Tools to identify, avoid and report unwanted contact and harmful content.</p>
        </div>

        {status === "error" && (
          <div role="alert" className="mx-3 mt-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold px-3 py-2.5 flex items-center gap-3">
            <span className="flex-1">Couldn't load your safety settings.</span>
            <button type="button" onClick={() => void reload()} className="underline press">Retry</button>
          </div>
        )}

        <Section title="Protections">
          {PROTECTIONS.map((p) => (
            <div key={p.key} className="flex items-stretch border-b border-border/60">
              <button type="button" aria-haspopup="dialog" onClick={() => setOpen(p.key)} className={rowClass}>
                <RowBody icon={p.icon} title={p.title} sub={p.sub} />
              </button>
              {switchButton(p.key, p.title)}
            </div>
          ))}
        </Section>

        <Section title="Take action">
          <ActionRow icon={Ban} title="Blocked users" sub="See and unblock" onClick={() => setOpen("blocked")} />
          <ActionRow icon={Flag} title="Report a problem" sub="Send a report to the kothrix team" onClick={() => user ? setOpen("report") : setToast("Please sign in first.")} />
          <ActionRow icon={BookOpen} title="Safety guide" sub="Spot scams and stay private" onClick={() => setOpen("guide")} />
        </Section>

        <div className="px-6 py-6 text-center text-[11px] text-muted-foreground">kothrix never asks for your PIN, OTP or backup key.</div>
      </div>

      {detail && (
        <Sheet title={detail.title} onClose={() => setOpen(null)}>
          <div className="space-y-2 text-sm">{detail.info.map((t) => <p key={t}>{t}</p>)}</div>
          <div className="mt-3 flex items-center rounded-xl border border-border">
            <span className="flex-1 pl-4 py-3 text-sm font-semibold">{settings[detail.key] ? "On" : "Off"}</span>
            {switchButton(detail.key, detail.title)}
          </div>
          {detail.key === "report_suspicious" && <SessionAudit notify={setToast} />}
        </Sheet>
      )}
      {open === "blocked" && <BlockedUsersSheet onClose={() => setOpen(null)} notify={setToast} />}
      {open === "report" && user && <ReportProblemSheet userId={user.id} onClose={() => setOpen(null)} notify={setToast} />}
      {open === "guide" && <SafetyGuideSheet onClose={() => setOpen(null)} />}

      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-[60] flex justify-center px-4 pointer-events-none">
          <div className="rounded-full bg-foreground text-background text-xs font-semibold px-4 py-2.5 shadow-lg anim-pop">{toast}</div>
        </div>
      )}
    </>
  );
}
