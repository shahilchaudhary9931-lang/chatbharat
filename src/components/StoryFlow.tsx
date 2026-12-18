import { useEffect, useState } from "react";
import { StatusViewer } from "@/components/StatusViewer";
import {
  fetchMyViewers, markStatusViewed, signStatusUrls,
  type StatusGroup, type StatusViewer as Viewer,
} from "@/lib/status-db";

/** Plays one or more posters' stories one after another (used from the chat list). */
export function StoryFlow({ groups, myId, hi, onClose }: {
  groups: StatusGroup[];
  myId: string;
  hi: boolean;
  onClose: () => void;
}) {
  const [idx, setIdx] = useState(0);
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [viewers, setViewers] = useState<Record<string, Viewer[]>>({});

  useEffect(() => {
    let alive = true;
    void (async () => {
      const u = await signStatusUrls(groups.flatMap((g) => g.items.map((i) => i.media_path)));
      const mine = groups.filter((g) => g.userId === myId).flatMap((g) => g.items.map((i) => i.id));
      const v = mine.length ? await fetchMyViewers(mine) : {};
      if (alive) { setUrls(u); setViewers(v); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const g = groups[idx];
  if (!g || !urls) return null;
  const own = g.userId === myId;
  return (
    <StatusViewer
      key={g.userId}
      name={own ? (hi ? "आप" : "You") : g.name}
      avatar={g.avatar}
      items={g.items}
      urls={urls}
            hi={hi}
      viewers={own ? viewers : undefined}
      onViewed={own ? undefined : (r) => void markStatusViewed(r.id)}
      onClose={() => (idx < groups.length - 1 ? setIdx(idx + 1) : onClose())}
    />
  );
}
