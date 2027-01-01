import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { SettingsHeader, SettingsRow, Section, Toggle, Pill } from "@/components/SettingsShell";
import { usePrivacy, type Audience, type PrivacySettings } from "@/lib/privacy-store";
import { Ic } from "@/components/AppIcon";
import { syncPrivacyToServer } from "@/lib/privacy-sync";
import { SecretLocker } from "@/components/SecretLocker";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/settings/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Settings | kothrix" },
      { name: "description", content: "Review personal information visibility and messaging preferences." },
      { property: "og:title", content: "Privacy Settings | kothrix" },
      { property: "og:description", content: "Review personal information visibility and messaging preferences." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PrivacyPage,
});

const audiences: { v: Audience; label: string }[] = [
  { v: "everyone", label: "Everyone" },
  { v: "contacts", label: "My contacts" },
  { v: "nobody", label: "Nobody" },
];

function PrivacyPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true }); // soft bounce at the top/bottom
  const [p, update] = usePrivacy();
  const [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const [lockerOpen, setLockerOpen] = useState(false);
  const patch = (x: Parameters<typeof update>[0]) => {
    update(x);
    setSaved(true);
    void syncPrivacyToServer({ ...p, ...x } as PrivacySettings);
  };
  useEffect(() => {
    void syncPrivacyToServer(p);
    // push the saved choices once when the page opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const audienceRow = (icon: string, title: string, key: "profilePhoto" | "about" | "status" | "groups", sub?: string) => (
    <div className="px-4 py-3 border-b border-border/60">
      <div className="text-[15px] font-medium mb-0.5 flex items-center gap-2"><Ic e={icon} size={18} className="text-primary shrink-0" />{title}</div>
      {sub && <div className="text-xs text-muted-foreground mb-2">{sub}</div>}
      <div className="flex gap-2 flex-wrap mt-1">
        {audiences.map((a) => (
          <Pill key={a.v} active={p[key] === a.v} onClick={() => patch({ [key]: a.v } as Partial<PrivacySettings>)}>{a.label}</Pill>
        ))}
      </div>
    </div>
  );
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1400);
    return () => clearTimeout(t);
  }, [saved]);


  return (
    <div ref={pageRef} className="min-h-screen bg-background pb-12">
      <SettingsHeader title="Privacy" back="/settings" />

      {saved && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full text-xs font-semibold text-primary-foreground shadow-lg anim-pop"
          style={{ background: "var(--color-primary)" }}>
          ✓ Saved · applies after you reopen the app
        </div>
      )}

      <Section title="Who can see my personal info">
        <div className="px-4 py-3 border-b border-border/60">
          <div className="text-[15px] font-medium mb-0.5 flex items-center gap-2"><Ic e="🕒" size={18} className="text-primary shrink-0" />Last seen &amp; online</div>
          <div className="text-xs text-muted-foreground mb-2">If you hide yours, you won&apos;t see anyone else&apos;s either.</div>
          <div className="flex gap-2 flex-wrap">
            {audiences.map((a) => (
              <Pill key={a.v} active={p.lastSeen === a.v} onClick={() => patch({ lastSeen: a.v })}>{a.label}</Pill>
            ))}
          </div>
        </div>
        {audienceRow("🖼️", "Profile picture", "profilePhoto")}
        {audienceRow("ℹ️", "About", "about")}
        {audienceRow("⭕", "Status", "status", "Who can see my status updates")}
      </Section>

      <Section title="Messaging">
        <SettingsRow
          icon="✓✓"
          title="Read receipts"
          subtitle="If turned off, you won't see blue ticks on your messages"
          right={<Toggle checked={p.readReceipts} onChange={(v) => patch({ readReceipts: v })} />}
        />
        <SettingsRow
          icon="⌨️"
          title="Typing indicator"
          subtitle="If turned off, you won't show or see 'typing…'"
          right={<Toggle checked={p.typingIndicator} onChange={(v) => patch({ typingIndicator: v })} />}
        />
        <SettingsRow
          icon="📡"
          title="Echo / Sync check"
          subtitle="Show 'Both of you are here right now' when you and a friend open the same chat within 30 seconds. If off, you won't take part. Also off while your last seen is hidden from everyone"
          right={<Toggle checked={p.echo} onChange={(v) => patch({ echo: v })} />}
        />
        {audienceRow("👥", "Groups", "groups", "Who can add me to groups")}
        <div className="px-4 py-3 border-b border-border/60">
          <div className="text-[15px] font-medium mb-0.5 flex items-center gap-2"><Ic e="⏳" size={18} className="text-primary shrink-0" />Default message timer</div>
          <div className="text-xs text-muted-foreground mb-2">New messages you send disappear after this time</div>
          <div className="flex gap-2 flex-wrap mt-1">
            {([["off", "Off"], ["24h", "24 hours"], ["7d", "7 days"], ["90d", "90 days"]] as const).map(([v, l]) => (
              <Pill key={v} active={p.disappearingDefault === v} onClick={() => patch({ disappearingDefault: v })}>{l}</Pill>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Secret Locker">
        <SettingsRow icon="🔒" title="Secret Locker" subtitle="Hide photos and videos behind a separate PIN" onClick={() => setLockerOpen(true)} right={<span className="text-muted-foreground">›</span>} />
      </Section>
      {lockerOpen && user && <SecretLocker userId={user.id} onClose={() => setLockerOpen(false)} />}
      <Section title="App lock">
        <Link to="/settings/app-lock"><SettingsRow icon="🔐" title="App lock" subtitle="Fingerprint, Face, PIN" right={<span className="text-muted-foreground">›</span>} /></Link>
      </Section>

      <Section title="Blocked">
        <Link to="/settings/blocked"><SettingsRow icon="🚫" title="Blocked contacts" subtitle="People who can't message you" right={<span className="text-muted-foreground">›</span>} /></Link>
      </Section>

      <p className="px-4 pt-4 text-[11px] text-muted-foreground">
        These choices are saved on this device. Items marked Soon need server support and aren&apos;t active yet.
      </p>
    </div>
  );
}

function RowChoice({ label, value, onChange }: { label: string; value: Audience; onChange: (v: Audience) => void }) {
  return (
    <div className="px-4 py-3 border-b border-border/60">
      <div className="text-[15px] font-medium mb-2">{label}</div>
      <div className="flex gap-2 flex-wrap">
        {audiences.map((a) => (
          <Pill key={a.v} active={value === a.v} onClick={() => onChange(a.v)}>{a.label}</Pill>
        ))}
      </div>
    </div>
  );
}
