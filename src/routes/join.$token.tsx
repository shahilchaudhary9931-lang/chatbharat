import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { JOIN_TOKEN_RE, rememberJoinToken } from "@/lib/invites";
import { joinGroupByToken, previewGroupInvite, type InvitePreview } from "@/lib/group-db";

export const Route = createFileRoute("/join/$token")({
  head: () => ({
    meta: [
      { title: "Join group on KOTHRIX | KOTHRIX" },
      { name: "description", content: "Open this link to join a group on KOTHRIX." },
      { property: "og:title", content: "Join a group on KOTHRIX" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: JoinGroup,
});

function JoinGroup() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "invalid" | "full">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!JOIN_TOKEN_RE.test(token)) { setState("invalid"); return; }
    if (!user) {
      rememberJoinToken(token);
      navigate({ to: "/login" });
      return;
    }
    let alive = true;
    void previewGroupInvite(token).then((p) => {
      if (!alive) return;
      if (!p) setState("invalid");
      else { setPreview(p); setState("ready"); }
    });
    return () => { alive = false; };
  }, [loading, navigate, token, user]);

  const join = async () => {
    setBusy(true);
    const { groupId, error } = await joinGroupByToken(token);
    setBusy(false);
    if (groupId) navigate({ to: "/group/$id", params: { id: groupId } });
    else setState(error.includes("full") ? "full" : "invalid");
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background px-6 text-center">
      {state === "loading" && <div className="text-sm text-muted-foreground">{hi ? "ग्रुप का लिंक खुल रहा है…" : "Opening group link…"}</div>}
      {state === "ready" && preview && (
        <>
          <Avatar name={preview.name} hue={140} size={96} src={preview.avatar} />
          <div className="text-xl font-bold">{preview.name}</div>
          <div className="text-sm text-muted-foreground">{preview.members} {hi ? "सदस्य" : preview.members === 1 ? "member" : "members"}</div>
          <button onClick={() => void join()} disabled={busy} className="mt-2 w-full max-w-xs py-3 rounded-full font-semibold text-primary-foreground press disabled:opacity-60" style={{ background: "var(--color-primary)" }}>
            {busy ? "…" : (hi ? "ग्रुप जॉइन करें" : "Join group")}
          </button>
          <button onClick={() => navigate({ to: "/home" })} className="text-sm text-muted-foreground">{hi ? "अभी नहीं" : "Not now"}</button>
        </>
      )}
      {(state === "invalid" || state === "full") && (
        <>
          <div className="text-4xl">{state === "full" ? "👥" : "🔗"}</div>
          <div className="font-semibold">
            {state === "full" ? (hi ? "यह ग्रुप भर चुका है (50 सदस्य)" : "This group is full (50 members)") : (hi ? "यह लिंक बंद हो चुका है या सही नहीं है" : "This link is no longer valid")}
          </div>
          <button onClick={() => navigate({ to: "/home" })} className="mt-2 px-5 py-2 rounded-full text-primary-foreground press" style={{ background: "var(--color-primary)" }}>
            {hi ? "होम पर जाएँ" : "Go to home"}
          </button>
        </>
      )}
    </div>
  );
}
