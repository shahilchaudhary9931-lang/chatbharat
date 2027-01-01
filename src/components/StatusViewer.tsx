import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "@/components/Avatar";
import { useAuth } from "@/lib/auth";
import { sendDbMessage } from "@/lib/chat-db";
import { encryptDm } from "@/lib/e2ee";
import { isSealedStatus, openStatusMedia } from "@/lib/status-e2ee";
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
  const { user } = useAuth();
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [burst, setBurst] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cur = items[idx];
  const sealed = !!cur && isSealedStatus(cur.media_path);
  const [opened, setOpened] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!cur || !sealed) return;
    let alive = true;
    void openStatusMedia(cur).then((u) => { if (alive) setOpened({ id: cur.id, url: u }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id]);
  const mine = cur && opened?.id === cur.id ? opened : null;
  const url = !cur ? undefined : sealed ? (mine?.url ?? undefined) : urls[cur.media_path];
  const cantOpen = !!mine && !mine.url;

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
    if (!cur || cur.kind !== "image" || !url || paused || showViewers || focused) return;
    timer.current = setTimeout(next, IMAGE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id, url, paused, showViewers, focused]);

  if (!cur) return null;
  const canReply = !viewers && !!user && cur.user_id !== user.id;
  const sendReply = async (text: string, isEmoji: boolean) => {
    if (!user || !text.trim()) return;
    if (isEmoji) { setBurst(text); setTimeout(() => setBurst(null), 1100); }
    const label = hi ? "स्टेटस पर" : "On your status";
    const wire = await encryptDm(cur.user_id, `↩️ ${label}${cur.caption ? ` “${cur.caption.slice(0, 40)}”` : ""}: ${text.trim()}`).catch(() => null);
    const { error } = wire ? await sendDbMessage(user.id, cur.user_id, wire) : { error: new Error("not encrypted") };
    setNote(error ? (hi ? "भेज नहीं पाए" : "Couldn't send") : (hi ? "भेज दिया ✓" : "Sent ✓"));
    setTimeout(() => setNote(null), 1600);
    if (!error && !isEmoji) setDraft("");
  };
  const QUICK = ["❤️", "😂", "😮", "😢", "🙏", "👍", "🔥"];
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
          <div className="text-white/70 text-sm">{cantOpen ? (hi ? "ये स्टेटस नहीं खुल सका" : "Couldn't open this status") : hi ? "लोड हो रहा है…" : "Loading…"}</div>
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

      {canReply && (
        <div className="px-3 pb-3 pt-1 text-white relative">
          {burst && <div className="absolute left-1/2 -translate-x-1/2 -top-24 text-6xl pointer-events-none anim-fade">{burst}</div>}
          {note && <div className="text-center text-xs mb-1 opacity-90">{note}</div>}
          <div className="flex justify-center gap-1.5 mb-2">
            {QUICK.map((e) => (
              <button key={e} onClick={() => void sendReply(e, true)} className="text-2xl w-10 h-10 rounded-full bg-white/10 press">{e}</button>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void sendReply(draft, false); }} className="flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              maxLength={500}
              placeholder={hi ? "जवाब लिखो…" : "Reply…"}
              className="flex-1 rounded-full bg-white/15 border border-white/25 px-4 py-2.5 text-sm outline-none placeholder:text-white/60"
            />
            <button type="submit" disabled={!draft.trim()} className="px-4 rounded-full bg-white text-black text-sm font-semibold press disabled:opacity-40">{hi ? "भेजें" : "Send"}</button>
          </form>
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
