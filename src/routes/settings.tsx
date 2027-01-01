import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { SettingsHeader, SettingsRow, Section } from "@/components/SettingsShell";
import { useState, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { ThemePicker } from "@/components/ThemePicker";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings | kothrix" },
      { name: "description", content: "Manage your kothrix profile, privacy, security, and linked devices." },
      { property: "og:title", content: "Settings | kothrix" },
      { property: "og:description", content: "Manage your kothrix profile, privacy, security, and linked devices." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsHub,
});

function SettingsHub() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true }); // bounce at the top/bottom of the page
  const { lang } = useI18n();
  const [showThemes, setShowThemes] = useState(false);
  const pathname = useLocation({ select: (l) => l.pathname });
  // /settings is a layout route: show the child page (privacy, security, ...) when one is open.
  if (pathname.replace(/\/+$/, "") !== "/settings") return <Outlet />;
  return (
    <div ref={pageRef} className="min-h-screen bg-background pb-10">
      <SettingsHeader title="Settings" back="/home" />
      <Section>
        <Link to="/profile"><SettingsRow icon="👤" title="Profile" subtitle="Name, photo, about" right={<Chev/>} /></Link>
        <Link to="/settings/advanced"><SettingsRow icon="⚙️" title={lang === "hi" ? "एडवांस सेटिंग्स" : "Advanced settings"} subtitle={lang === "hi" ? "आवाज़ें और बटन पॉप" : "Sounds and button pop"} right={<Chev/>} /></Link>
        <SettingsRow icon="🎨" title={lang === "hi" ? "थीम" : "Themes"} subtitle={lang === "hi" ? "थीम गैलरी और क्लासिक थीम" : "Theme gallery and classic themes"} right={<Chev/>} onClick={() => setShowThemes(true)} />
        <Link to="/settings/privacy"><SettingsRow icon="🔒" title="Privacy" subtitle="Last seen, profile photo, blocked" right={<Chev/>} /></Link>
        <Link to="/settings/security"><SettingsRow icon="🛡️" title="Security" subtitle="Two-step verification, encryption" right={<Chev/>} /></Link>
      </Section>
      <Section title="Account & devices">
        <Link to="/settings/blocked"><SettingsRow icon="🚫" title="Blocked users" right={<Chev/>} /></Link>
      </Section>
      {showThemes && <ThemePicker onClose={() => setShowThemes(false)} />}
      <Section title="Safety">
        <Link to="/settings/safety"><SettingsRow icon="🛟" title="Safety center" subtitle="Spam, abuse, reports" right={<Chev/>} /></Link>
      </Section>
      <p className="px-4 pt-6 text-center text-[11px] text-muted-foreground/70">kothrix · build 1 Jan · 12</p>
    </div>
  );
}

function Chev() {
  return <span className="text-muted-foreground">›</span>;
}
