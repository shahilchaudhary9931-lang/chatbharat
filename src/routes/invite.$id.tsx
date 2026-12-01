import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { rememberInvitePeer, UUID_RE } from "@/lib/invites";

export const Route = createFileRoute("/invite/$id")({
  head: () => ({
    meta: [
      { title: "Join ChatBharat | ChatBharat" },
      { name: "description", content: "Open a personal ChatBharat invitation and start a private chat." },
      { property: "og:title", content: "Join ChatBharat | ChatBharat" },
      { property: "og:description", content: "Open a personal ChatBharat invitation and start a private chat." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ params }) => {
    if (!UUID_RE.test(params.id)) throw notFound();
    return null;
  },
  component: Invite,
});

function Invite() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (user) {
      navigate({ to: "/chat/$id", params: { id } });
      return;
    }
    rememberInvitePeer(id);
    navigate({ to: "/login" });
  }, [id, loading, navigate, user]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-sm text-muted-foreground" aria-live="polite">
      Opening your ChatBharat invitation…
    </div>
  );
}