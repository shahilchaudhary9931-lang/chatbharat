import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SettingsHeader, SettingsRow, Section, Toggle, Pill } from "@/components/SettingsShell";
import { usePrivacy, type Audience } from "@/lib/privacy-store";

export const Route = createFileRoute("/settings/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Settings | KOTHRIX" },
      { name: "description", content: "Review personal information visibility and messaging preferences." },
      { property: "og:title", content: "Privacy Settings | KOTHRIX" },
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
  const [p, update] = usePrivacy();
  const [saved, setSaved] = useState(false);
  const patch = (x: Parameters<typeof update>[0]) => {
    update(x);
    setSaved(true);
  };
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1400);
    return () => clearTimeout(t);
  }, [saved]);

  const soon = <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-semibold">Soon</span>;

  return (
    <div className="min-h-screen bg-background pb-12">
      <SettingsHeader title="Privacy" back="/settings" />

      {saved && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full text-xs font-semibold text-primary-foreground shadow-lg anim-pop"
          style={{ background: "var(--color-primary)" }}>
          ✓ Saved · applies after you reopen the app
        </div>
      )}

      <Section title="Who can see my personal info">
        <div className="px-4 py-3 border-b border-border/60">
          <div className="text-[15px] font-medium mb-0.5">Last seen &amp; online</div>
          <div className="text-xs text-muted-foreground mb-2">If you hide yours, you won&apos;t see anyone else&apos;s either.</div>
          <div className="flex gap-2 flex-wrap">
            <Pill active={p.lastSeen !== "nobody"} onClick={() => patch({ lastSeen: "everyone" })}>Everyone</Pill>
            <Pill active={p.lastSeen === "nobody"} onClick={() => patch({ lastSeen: "nobody" })}>Nobody</Pill>
          </div>
        </div>
        <SettingsRow icon="🖼️" title="Profile picture" subtitle="Everyone" right={soon} />
        <SettingsRow icon="ℹ️" title="About" subtitle="Everyone" right={soon} />
        <SettingsRow icon="⭕" title="Status" subtitle="Everyone" right={soon} />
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
        <SettingsRow icon="👥" title="Groups" subtitle="Who can add me to groups" right={soon} />
        <SettingsRow icon="⏳" title="Default message timer" subtitle="Disappearing messages" right={soon} />
      </Section>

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
