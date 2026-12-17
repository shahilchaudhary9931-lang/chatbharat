import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { SettingsHeader, SettingsRow, Section } from "@/components/SettingsShell";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { ThemePicker } from "@/components/ThemePicker";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings | KOTHRIX" },
      { name: "description", content: "Manage your KOTHRIX profile, privacy, security, and linked devices." },
      { property: "og:title", content: "Settings | KOTHRIX" },
      { property: "og:description", content: "Manage your KOTHRIX profile, privacy, security, and linked devices." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsHub,
});

function SettingsHub() {
  const { lang } = useI18n();
  const [showThemes, setShowThemes] = useState(false);
  const pathname = useLocation({ select: (l) => l.pathname });
  // /settings is a layout route: show the child page (privacy, security, ...) when one is open.
  if (pathname.replace(/\/+$/, "") !== "/settings") return <Outlet />;
  return (
    <div className="min-h-screen bg-background pb-10">
      <SettingsHeader title="Settings" back="/home" />
      <Section>
        <Link to="/profile"><SettingsRow icon="👤" title="Profile" subtitle="Name, photo, about" right={<Chev/>} /></Link>
        <Link to="/profile" hash="invite"><SettingsRow icon="📨" title={lang === "hi" ? "दोस्तों को आमंत्रित करें" : "Invite Friends"} subtitle={lang === "hi" ? "अपना लिंक और QR कोड साझा करें" : "Share your personal link and QR code"} right={<Chev/>} /></Link>
        <SettingsRow
          icon="📲"
          title={lang === "hi" ? "ऐप इंस्टॉल करें" : "Install app"}
          subtitle={lang === "hi" ? "होम स्क्रीन पर KOTHRIX जोड़ें" : "Add KOTHRIX to your home screen"}
          right={<Chev/>}
          onClick={() => window.dispatchEvent(new Event("chatbharat:install"))}
        />
        <Link to="/settings/advanced"><SettingsRow icon="⚙️" title={lang === "hi" ? "एडवांस सेटिंग्स" : "Advanced settings"} subtitle={lang === "hi" ? "आवाज़ें और बटन पॉप" : "Sounds and button pop"} right={<Chev/>} /></Link>
        <SettingsRow icon="🎨" title={lang === "hi" ? "थीम" : "Themes"} subtitle={lang === "hi" ? "थीम गैलरी और क्लासिक थीम" : "Theme gallery and classic themes"} right={<Chev/>} onClick={() => setShowThemes(true)} />
        <Link to="/settings/privacy"><SettingsRow icon="🔒" title="Privacy" subtitle="Last seen, profile photo, blocked" right={<Chev/>} /></Link>
        <Link to="/settings/security"><SettingsRow icon="🛡️" title="Security" subtitle="Two-step verification, encryption" right={<Chev/>} /></Link>
        <Link to="/settings/app-lock"><SettingsRow icon="🔐" title="App lock" subtitle="Fingerprint, Face, PIN" right={<Chev/>} /></Link>
      </Section>
      <Section title="Account & devices">
        <Link to="/settings/blocked"><SettingsRow icon="🚫" title="Blocked users" right={<Chev/>} /></Link>
      </Section>
      {showThemes && <ThemePicker onClose={() => setShowThemes(false)} />}
      <Section title="Safety">
        <Link to="/settings/safety"><SettingsRow icon="🛟" title="Safety center" subtitle="Spam, abuse, reports" right={<Chev/>} /></Link>
      </Section>
    </div>
  );
}

function Chev() {
  return <span className="text-muted-foreground">›</span>;
}
