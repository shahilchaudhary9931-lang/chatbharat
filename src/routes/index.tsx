import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { takePendingInvitePeer, takePendingJoinToken } from "@/lib/invites";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "KOTHRIX — Private Messaging" },
      { name: "description", content: "KOTHRIX brings your conversations, friends, and status updates together." },
      { property: "og:title", content: "KOTHRIX — Private Messaging" },
      { property: "og:description", content: "KOTHRIX brings your conversations, friends, and status updates together." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Splash,
});

/** No splash screen any more: just decide where to go (the phone shows its own launch screen while the app starts). */
function Splash() {
  const navigate = useNavigate();
  const { session, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (session) {
      const peerId = takePendingInvitePeer();
      const joinToken = takePendingJoinToken();
      if (peerId) window.location.replace(`/chat/${peerId}`);
      else if (joinToken) window.location.replace(`/join/${joinToken}`);
      else navigate({ to: "/home", replace: true });
    } else {
      navigate({ to: "/login", replace: true });
    }
  }, [navigate, session, loading]);

  return <div className="min-h-screen bg-background" />;
}
