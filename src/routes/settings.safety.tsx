import { createFileRoute } from "@tanstack/react-router";
import { SafetyCenter } from "@/components/safety/SafetyCenter";

export const Route = createFileRoute("/settings/safety")({
  head: () => ({
    meta: [
      { title: "Safety Center | kothrix" },
      { name: "description", content: "Explore safety and reporting resources for kothrix." },
      { property: "og:title", content: "Safety Center | kothrix" },
      { property: "og:description", content: "Explore safety and reporting resources for kothrix." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SafetyCenter,
});
