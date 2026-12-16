import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "@/components/Avatar";
import { timeAgo, type StatusRow, type StatusViewer as Viewer } from "@/lib/status-db";

const IMAGE_MS = 5000;

interface Props {
  name: string;
  avatar: string | null;
  items: StatusRow[];
  urls: Record<string, string>; // media_path -> signed url
  startIndex?: number;
  hi?: boolean;
  /** Only for my own statuses */
  viewers?: Record<string, Viewer[]>;
  onDelete?: (row: StatusRow) => void;
  onViewed?: (row: StatusRow) => void;
  onClose: () => void;
}

export function StatusViewer({ name, avatar, items, urls, startIndex = 0, hi, viewers, onDelete, onViewed, onClose }: Props) {
  const [idx, setIdx] = useState(Math.min(startIndex, Math.max(0, items.length - 1)));
  const [showViewers, setShowViewers] = useState(false);
  const [paused, setPaused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cur = items[idx];
  const url = cur ? urls[cur.media_path] : undefined;

  const next = () => {
    if (idx < items.length - 1) setIdx(idx + 1);
    else onClose();
  };
  const prev = () => setIdx((i) => Math.max(0, i - 1));

  useEffect(() => {
    if (cur) onViewed?.(cur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id]);

  // Auto-advance images
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!cur || cur.kind !== "image" || !url || paused || showViewers) return;
    timer.current = setTimeout(next, IMAGE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id, url, paused, showViewers]);

  if (!cur) return null;
  const list = viewers?.[cur.id] ?? [];

  // Portal to <body>: parent pages animate with transform, which would trap a fixed overlay.
  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black flex flex-col select-none anim-fade">
      {/* progress bars */}
      <div className="flex gap-1 px-2 pt-2">
        {items.map((it, i) => (
          <div key={it.id} className="h-[3px] flex-1 rounded-full bg-white/30 overflow-hidden">
            <div
              key={i === idx ? `${it.id}-${paused}` : it.id}
              className="h-full bg-white"
              style={
                i < idx
                  ? { width: "100%" }
                  : i > idx
                    ? { width: "0%" }
                    : it.kind === "image"
                      ? { width: "100%", animation: `status-fill ${IMAGE_MS}ms linear`, animationPlayState: paused || showViewers ? "paused" : "running" }
                      : { width: "100%" }
              }
            />
          </div>
        ))}
      </div>

      {/* header */}
      <div className="flex items-center gap-3 px-3 py-2 text-white">
        <Avatar name={name} hue={200} size={38} src={avatar} />
        <div className="flex-1 min-w-0">
          <div className="font-semibold leading-tight truncate">{name}</div>
          <div className="text-[11px] opacity-80">{timeAgo(cur.created_at, hi)}</div>
        </div>
        {onDelete && (
          <button
            onClick={() => onDelete(cur)}
            className="px-3 py-1.5 rounded-full text-xs bg-white/10 press"
          >
            {hi ? "हटाएँ" : "Delete"}
          </button>
        )}
        <button onClick={onClose} className="p-2 rounded-full hover:bg-white/10 press" aria-label="close">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>

      {/* media */}
      <div
        className="relative flex-1 flex items-center justify-center overflow-hidden"
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerCancel={() => setPaused(false)}
      >
        {!url ? (
          <div className="text-white/70 text-sm">{hi ? "लोड हो रहा है…" : "Loading…"}</div>
        ) : cur.kind === "image" ? (
          <img src={url} alt="" className="max-h-full max-w-full object-contain" />
        ) : (
          <video
            key={cur.id}
            src={url}
            autoPlay
            playsInline
            onEnded={next}
            className="max-h-full max-w-full"
            ref={(el) => {
              if (!el) return;
              if (paused || showViewers) el.pause();
              else void el.play().catch(() => {});
            }}
          />
        )}
        {/* tap zones */}
        <button aria-label="previous" className="absolute left-0 top-0 h-full w-1/3" onClick={prev} />
        <button aria-label="next" className="absolute right-0 top-0 h-full w-1/3" onClick={next} />
      </div>

      {cur.caption && (
        <div className="px-4 py-3 text-center text-white text-sm bg-gradient-to-t from-black/80 to-transparent">
          {cur.caption}
        </div>
      )}

      {viewers && (
        <button
          onClick={() => setShowViewers(true)}
          className="mx-auto mb-3 px-4 py-2 rounded-full bg-white/10 text-white text-sm press"
        >
          👁 {list.length} {hi ? "ने देखा" : list.length === 1 ? "view" : "views"}
        </button>
      )}

      {showViewers && (
        <div className="absolute inset-0 z-10 bg-black/60 flex items-end" onClick={() => setShowViewers(false)}>
          <div
            className="w-full max-h-[60%] overflow-y-auto rounded-t-2xl bg-card text-foreground p-4 anim-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="font-semibold mb-2">{hi ? "किसने देखा" : "Viewed by"} ({list.length})</div>
            {list.length === 0 && (
              <div className="text-sm text-muted-foreground py-4">{hi ? "अभी किसी ने नहीं देखा।" : "No one has viewed this yet."}</div>
            )}
            {list.map((v) => (
              <div key={v.viewer_id} className="flex items-center gap-3 py-2">
                <Avatar name={v.name} hue={170} size={40} src={v.avatar} />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{v.name}</div>
                  <div className="text-xs text-muted-foreground">{timeAgo(v.viewed_at, hi)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
