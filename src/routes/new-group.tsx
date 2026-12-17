import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { MemberPicker, type PickProfile } from "@/components/MemberPicker";
import { createGroup, MAX_GROUP_MEMBERS } from "@/lib/group-db";
import { useAuth } from "@/lib/auth";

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
  const hi = lang === "hi";
  const navigate = useNavigate();
  const [barMounted, setBarMounted] = useState(false);
  useEffect(() => setBarMounted(true), []);
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Map<string, PickProfile>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggle = (p: PickProfile) => {
    if (!picked.has(p.id) && picked.size >= MAX_GROUP_MEMBERS - 1) {
      setError(hi ? `ग्रुप में अधिकतम ${MAX_GROUP_MEMBERS} सदस्य (आप सहित)` : `A group can have at most ${MAX_GROUP_MEMBERS} members (including you)`);
      return;
    }
    setError("");
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(p.id)) next.delete(p.id);
      else next.set(p.id, p);
      return next;
    });
  };

  const create = async () => {
    if (busy || !name.trim() || picked.size === 0) return;
    setBusy(true);
    setError("");
    const { id, error: err } = await createGroup(name, [...picked.keys()].filter((x) => x !== user?.id));
    setBusy(false);
    if (err && !id) {
      setError(err);
      return;
    }
    if (id) void navigate({ to: "/group/$id", params: { id } });
  };

  return (
    <div className="flex flex-col bg-background overflow-hidden" style={{ height: "100dvh" }}>
      <header
        className="px-3 py-3 flex items-center gap-3 shrink-0"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={() => navigate({ to: "/home" })} className="p-1.5 -ml-1 rounded-full hover:bg-foreground/10" aria-label="back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <div className="flex-1">
          <div className="font-semibold leading-tight">{t("newGroup")}</div>
          <div className="text-xs opacity-80">
            {picked.size > 0 ? `${picked.size} ${hi ? "चुने गए" : "selected"}` : (hi ? "सदस्य चुनें" : "Add members")}
          </div>
        </div>
      </header>

      <div className="px-4 pt-4 shrink-0">
        <input
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          placeholder={hi ? "ग्रुप का नाम" : "Group name"}
          className="w-full bg-muted rounded-full px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingBottom: "6rem" }}>
        <MemberPicker hi={hi} selected={picked} onToggle={toggle} excludeIds={user ? [user.id] : []} />
      </div>

      {barMounted && createPortal(
      <div className="fixed bottom-0 left-0 right-0 z-30 p-3 bg-background border-t border-border" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        {error && <div className="text-xs text-destructive mb-2 text-center">{error}</div>}
        <button
          onClick={() => void create()}
          disabled={busy || !name.trim() || picked.size === 0}
          className="w-full py-3 rounded-full font-semibold text-primary-foreground press disabled:opacity-50"
          style={{ background: "var(--color-primary)" }}
        >
          {busy ? (hi ? "बना रहे हैं…" : "Creating…") : (hi ? "ग्रुप बनाएँ" : "Create group")}
        </button>
      </div>,
        document.body,
      )}
    </div>
  );
}
