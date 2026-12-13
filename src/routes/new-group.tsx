import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/new-group")({
  head: () => ({
    meta: [
      { title: "New Group | KOTHRIX" },
      { name: "description", content: "Choose contacts and start a KOTHRIX group conversation." },
      { property: "og:title", content: "New Group | KOTHRIX" },
      { property: "og:description", content: "Choose contacts and start a KOTHRIX group conversation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewGroup,
});

function NewGroup() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header
        className="px-3 py-3 flex items-center gap-3"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={() => navigate({ to: "/home" })} className="p-1.5 -ml-1 rounded-full hover:bg-foreground/10" aria-label="back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <div className="font-semibold">{t("newGroup")}</div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center gap-3 px-8 text-center text-muted-foreground">
        <div className="w-20 h-20 rounded-full flex items-center justify-center text-3xl" style={{ background: "var(--color-muted)" }}>
          👥
        </div>
        <p className="text-sm">
          {lang === "hi" ? "ग्रुप चैट जल्द आ रही है।" : "Group chats are coming soon."}
        </p>
      </div>
    </div>
  );
}
