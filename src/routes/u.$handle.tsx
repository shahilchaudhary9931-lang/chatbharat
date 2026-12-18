import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { rememberInvitePeer } from "@/lib/invites";
import { resolveUsername } from "@/lib/invite.functions";

export const Route = createFileRoute("/u/$handle")({
  head: () => ({
    meta: [
      { title: "Chat on KOTHRIX | KOTHRIX" },
      { name: "description", content: "Open this KOTHRIX profile link to start a private chat." },
      { property: "og:title", content: "Chat on KOTHRIX" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: ProfileLink,
});

function ProfileLink() {
  const { handle } = Route.useParams();
  const username = decodeURIComponent(handle).replace(/^@/, "").toLowerCase();
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { lang } = useI18n();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (loading) return;
    let alive = true;
    void (async () => {
      try {
        const { id } = await resolveUsername({ data: { username } });
        if (!alive) return;
        if (!id) { setMissing(true); return; }
        if (user) {
          if (id === user.id) navigate({ to: "/profile" });
          else navigate({ to: "/chat/$id", params: { id } });
        } else {
          rememberInvitePeer(id);
          navigate({ to: "/login" });
        }
      } catch {
        if (alive) setMissing(true);
      }
    })();
    return () => { alive = false; };
  }, [loading, navigate, user, username]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background px-6 text-center" aria-live="polite">
      {missing ? (
        <>
          <div className="text-4xl">🔍</div>
          <div className="font-semibold">{lang === "hi" ? "यह यूज़र नहीं मिला" : "We couldn't find that user"}</div>
          <button onClick={() => navigate({ to: "/" })} className="mt-2 px-5 py-2 rounded-full text-primary-foreground press" style={{ background: "var(--color-primary)" }}>
            {lang === "hi" ? "KOTHRIX खोलें" : "Open KOTHRIX"}
          </button>
        </>
      ) : (
        <div className="text-sm text-muted-foreground">{lang === "hi" ? "KOTHRIX प्रोफ़ाइल खुल रही है…" : "Opening KOTHRIX profile…"}</div>
      )}
    </div>
  );
}
