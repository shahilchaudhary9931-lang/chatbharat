import { createFileRoute } from "@tanstack/react-router";
import { GroupChat } from "@/components/GroupChat";

export const Route = createFileRoute("/group/$id")({
  head: () => ({
    meta: [
      { title: "Group | KOTHRIX" },
      { name: "description", content: "KOTHRIX group chat." },
    ],
  }),
  component: GroupRoute,
});

function GroupRoute() {
  const { id } = Route.useParams();
  return <GroupChat groupId={id} />;
}
