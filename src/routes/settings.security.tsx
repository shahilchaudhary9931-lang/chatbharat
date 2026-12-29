import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { SettingsHeader, SettingsRow, Section } from "@/components/SettingsShell";
import { useSecurity } from "@/lib/privacy-store";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { E2eeSheet } from "@/components/E2eeSheet";
import { PushCheckSheet } from "@/components/PushCheckSheet";
import { useE2ee } from "@/lib/e2ee";

export const Route = createFileRoute("/settings/security")({
  head: () => ({
    meta: [
      { title: "Security Settings | kothrix" },
      { name: "description", content: "Manage kothrix account protection and session settings." },
      { property: "og:title", content: "Security Settings | kothrix" },
      { property: "og:description", content: "Manage kothrix account protection and session settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SecurityPage,
});

function SecurityPage() {
  const [s] = useSecurity();
  const navigate = useNavigate();
  const { signOut, user } = useAuth();
  const e2ee = useE2ee(user?.id);
  const [showE2ee, setShowE2ee] = useState(false);
  const [showPush, setShowPush] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const changePassword = async () => {
    if (pw.length < 8) return setMsg({ ok: false, text: "Password must be at least 8 characters." });
    if (pw !== pw2) return setMsg({ ok: false, text: "Passwords don't match." });
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: "Password changed." });
    setPw(""); setPw2(""); setShowPw(false);
  };

  const signOutOthers = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "others" });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Signed out from all other devices." });
  };

  return (
    <div className="min-h-screen bg-background pb-12">
      <SettingsHeader title="Security" back="/settings" />

      <div className="px-6 py-8 text-center bg-card border-b border-border">
        <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center text-3xl"
             style={{ background: "color-mix(in oklab, var(--color-primary) 15%, transparent)" }}>🛡️</div>
        <h2 className="mt-3 font-semibold text-lg">Your account security</h2>
        <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
          Keep your password private and sign out of devices you don&apos;t use.
        </p>
      </div>

      {msg && (
        <div className={`mx-4 mt-3 rounded-lg px-3 py-2 text-xs font-medium ${msg.ok ? "bg-primary/15 text-foreground" : "bg-destructive/10 text-destructive"}`}>
          {msg.text}
        </div>
      )}

      <Section title="Account protection">
        <SettingsRow
          icon="🔑"
          title="Change password"
          subtitle="Use a long password you don't use anywhere else"
          onClick={() => { setMsg(null); setShowPw(true); }}
          right={<span className="text-muted-foreground">›</span>}
        />
        <SettingsRow
          icon="🔒"
          title="App lock"
          subtitle={s.appLock === "pin" && s.appLockPin ? "On · PIN" : s.appLockCred ? "On · Fingerprint / Face" : "Off"}
          onClick={() => navigate({ to: "/settings/app-lock" })}
          right={<span className="text-muted-foreground">›</span>}
        />
      </Section>

      <Section title="Encryption">
        <SettingsRow
          icon="🔏"
          title="End-to-end encryption"
          subtitle={e2ee === "ready" ? "On · 1-to-1 text" : e2ee === "locked" ? "Locked · enter passphrase" : e2ee === "none" ? "Off · tap to turn on" : e2ee === "unsupported" ? "Not available" : "…"}
          onClick={() => setShowE2ee(true)}
          right={<span className="text-muted-foreground">›</span>}
        />
      </Section>
      {showE2ee && user && <E2eeSheet userId={user.id} onClose={() => setShowE2ee(false)} />}

      <Section title="Notifications">
        <SettingsRow icon="🔔" title="Notification check" subtitle="Find out why notifications don't arrive" onClick={() => setShowPush(true)} right={<span className="text-muted-foreground">›</span>} />
      </Section>
      {showPush && <PushCheckSheet onClose={() => setShowPush(false)} />}

      <Section title="Devices">
        <SettingsRow
          icon="🚪"
          title="Sign out from other devices"
          subtitle="Ends every login except this one"
          onClick={busy ? undefined : () => void signOutOthers()}
          right={<span className="text-xs font-semibold text-destructive">Sign out</span>}
        />
        <SettingsRow
          icon="↩️"
          title="Sign out from this device"
          onClick={() => void signOut().then(() => navigate({ to: "/login" }))}
          danger
        />
      </Section>

      <Section title="Safety">
        <Link to="/settings/blocked"><SettingsRow icon="🚫" title="Blocked users" right={<span className="text-muted-foreground">›</span>} /></Link>
        <Link to="/settings/safety"><SettingsRow icon="🛟" title="Safety center" subtitle="Report abuse and stay safe" right={<span className="text-muted-foreground">›</span>} /></Link>
      </Section>

      {showPw && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 anim-page">
          <div className="bg-card w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 anim-slide-up">
            <h3 className="font-semibold text-lg">Change password</h3>
            <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)}
              placeholder="New password (min 8 characters)"
              className="mt-4 w-full py-3 px-4 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary text-sm" />
            <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)}
              placeholder="Repeat new password"
              className="mt-3 w-full py-3 px-4 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary text-sm" />
            <div className="flex gap-2 mt-5 justify-end">
              <button onClick={() => { setShowPw(false); setPw(""); setPw2(""); }} className="px-4 py-2 rounded-full text-sm font-semibold border border-border press">Cancel</button>
              <button onClick={() => void changePassword()} disabled={busy || !pw}
                className="px-5 py-2 rounded-full text-sm font-semibold text-primary-foreground shadow disabled:opacity-50 press"
                style={{ background: "var(--color-primary)" }}>Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
