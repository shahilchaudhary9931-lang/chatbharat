import { createFileRoute, Link } from "@tanstack/react-router";
import { SettingsHeader, SettingsRow, Section } from "@/components/SettingsShell";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings | ChatBharat" },
      { name: "description", content: "Manage your ChatBharat profile, privacy, security, and linked devices." },
      { property: "og:title", content: "Settings | ChatBharat" },
      { property: "og:description", content: "Manage your ChatBharat profile, privacy, security, and linked devices." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsHub,
});

function SettingsHub() {
  const { lang } = useI18n();
  return (
    <div className="min-h-screen bg-background pb-10">
      <SettingsHeader title="Settings" back="/home" />
      <Section>
        <Link to="/profile"><SettingsRow icon="👤" title="Profile" subtitle="Name, photo, about" right={<Chev/>} /></Link>
        <Link to="/profile" hash="invite"><SettingsRow icon="📨" title={lang === "hi" ? "दोस्तों को आमंत्रित करें" : "Invite Friends"} subtitle={lang === "hi" ? "अपना लिंक और QR कोड साझा करें" : "Share your personal link and QR code"} right={<Chev/>} /></Link>
        <SettingsRow
          icon="📲"
          title={lang === "hi" ? "ऐप इंस्टॉल करें" : "Install app"}
          subtitle={lang === "hi" ? "होम स्क्रीन पर ChatBharat जोड़ें" : "Add ChatBharat to your home screen"}
          right={<Chev/>}
          onClick={() => window.dispatchEvent(new Event("chatbharat:install"))}
        />
        <Link to="/settings/privacy"><SettingsRow icon="🔒" title="Privacy" subtitle="Last seen, profile photo, blocked" right={<Chev/>} /></Link>
        <Link to="/settings/security"><SettingsRow icon="🛡️" title="Security" subtitle="Two-step verification, encryption" right={<Chev/>} /></Link>
        <Link to="/settings/app-lock"><SettingsRow icon="🔐" title="App lock" subtitle="Fingerprint, Face, PIN" right={<Chev/>} /></Link>
      </Section>
      <Section title="Account & devices">
        <Link to="/settings/devices"><SettingsRow icon="📱" title="Linked devices" subtitle="Manage where you are signed in" right={<Chev/>} /></Link>
        <Link to="/settings/sessions"><SettingsRow icon="🖥️" title="Active sessions" subtitle="Recent logins" right={<Chev/>} /></Link>
        <Link to="/settings/blocked"><SettingsRow icon="🚫" title="Blocked users" right={<Chev/>} /></Link>
      </Section>
      <Section title="Safety">
        <Link to="/settings/safety"><SettingsRow icon="🛟" title="Safety center" subtitle="Spam, abuse, reports" right={<Chev/>} /></Link>
      </Section>
    </div>
  );
}

function Chev() {
  return <span className="text-muted-foreground">›</span>;
}
