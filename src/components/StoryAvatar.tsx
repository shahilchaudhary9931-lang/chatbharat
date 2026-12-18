import { createPortal } from "react-dom";
import { Avatar } from "@/components/Avatar";
import type { StatusGroup } from "@/lib/status-db";

/** Profile photo with a story ring. Tap = open the stories, or just the photo when there are none. */
export function StoryAvatar({ name, hue, size, src, stories, onOpenStories, onOpenPhoto }: {
  name: string;
  hue: number;
  size: number;
  src?: string | null;
  stories?: StatusGroup[];
  onOpenStories: () => void;
  onOpenPhoto: () => void;
}) {
  const has = !!stories && stories.length > 0;
  const unseen = has && stories!.some((g) => !g.allViewed);
  const handle = (e: React.SyntheticEvent) => {
    e.preventDefault(); // we may be inside a <Link>
    e.stopPropagation();
    if (has) onOpenStories();
    else onOpenPhoto();
  };
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={has ? "View story" : "View photo"}
      onClick={handle}
      onKeyDown={(e) => e.key === "Enter" && handle(e)}
      onPointerDown={(e) => e.stopPropagation()}
      className="shrink-0 rounded-full press"
      style={has ? { padding: 2.5, background: unseen ? "conic-gradient(var(--color-primary), var(--color-accent), var(--color-primary))" : "var(--color-border)" } : undefined}
    >
      <span className={has ? "block rounded-full p-[2px] bg-background" : "block"}>
        <Avatar name={name} hue={hue} size={has ? size - 8 : size} src={src} />
      </span>
    </span>
  );
}

/** Full-screen view of someone's profile photo. */
export function PhotoViewer({ name, hue, src, onClose }: { name: string; hue: number; src?: string | null; onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-[90] bg-black/95 flex flex-col anim-fade" onClick={onClose}>
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <div className="font-semibold truncate">{name}</div>
        <button onClick={onClose} className="p-2 -mr-2" aria-label="close">✕</button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
        {src ? (
          <img src={src} alt={name} className="max-w-full max-h-full object-contain rounded-2xl" />
        ) : (
          <Avatar name={name} hue={hue} size={240} />
        )}
      </div>
    </div>,
    document.body,
  );
}
