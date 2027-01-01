import { useEffect, useMemo, useState } from "react";
import { isSpoilerText } from "@/lib/spoiler";
import { createPortal } from "react-dom";
import { attachmentUrl } from "@/lib/chat-db";
import { groupAttachmentUrl } from "@/lib/group-e2ee";
import { extractLinks } from "@/components/Linkify";

export interface GalleryMessage {
  id: string;
  message_text: string;
  created_at: string;
  attachment_path?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  deleted_for_everyone?: boolean;
}

interface MediaItem { id: string; path: string; type: string; name: string; at: string; peer?: string }
interface LinkItem { id: string; raw: string; href: string; at: string }

const monthLabel = (iso: string, hi: boolean) =>
  new Date(iso).toLocaleDateString(hi ? "hi-IN" : "en-IN", { month: "long", year: "numeric" });

function groupByMonth<T extends { at: string }>(items: T[], hi: boolean): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const it of items) {
    const k = monthLabel(it.at, hi);
    const l = map.get(k);
    if (l) l.push(it);
    else map.set(k, [it]);
  }
  return [...map.entries()];
}

const urlFor = (item: MediaItem, peer?: string, groupId?: string) =>
  groupId ? groupAttachmentUrl(groupId, item.path) : attachmentUrl(item.path, peer);

function Thumb({ item, peer, groupId, onOpen }: { item: MediaItem; onOpen: () => void; peer?: string; groupId?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const isVideo = item.type.startsWith("video/");
  useEffect(() => {
    let alive = true;
    void urlFor(item, peer, groupId).then((u) => alive && setUrl(u));
    return () => { alive = false; };
  }, [item.path, peer, groupId]);
  return (
    <button onClick={onOpen} className="relative aspect-square overflow-hidden bg-muted press">
      {url && (isVideo
        ? <video src={url} preload="metadata" muted playsInline className="w-full h-full object-cover" />
        : <img src={url} alt={item.name} loading="lazy" className="w-full h-full object-cover" />)}
      {isVideo && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center text-xs">▶</span>
        </span>
      )}
    </button>
  );
}

function Viewer({ item, peer, groupId, onClose }: { item: MediaItem; peer?: string; groupId?: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void urlFor(item, peer, groupId).then((u) => alive && setUrl(u));
    return () => { alive = false; };
  }, [item.path, peer, groupId]);
  return createPortal(
    <div className="fixed inset-0 z-[90] bg-black flex flex-col anim-fade" onClick={onClose}>
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <div className="text-sm truncate">{item.name}</div>
        <button onClick={onClose} className="p-2 -mr-2" aria-label="close">✕</button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {url && (item.type.startsWith("video/")
          ? <video src={url} controls autoPlay playsInline className="max-w-full max-h-full" />
          : <img src={url} alt={item.name} className="max-w-full max-h-full object-contain" />)}
      </div>
    </div>,
    document.body,
  );
}

/** Full-screen "Media and links" gallery: photos/videos grid and a list of shared links, newest first. */
export function MediaGallery({ title, messages, hi, onClose, peerId, groupId }: {
  title: string;
  peerId?: string;
  groupId?: string;
  messages: GalleryMessage[];
  hi: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"media" | "links">("media");
  const [open, setOpen] = useState<MediaItem | null>(null);

  const { media, links } = useMemo(() => {
    const media: MediaItem[] = [];
    const links: LinkItem[] = [];
    for (const m of messages) {
      if (m.deleted_for_everyone || isSpoilerText(m.message_text)) continue; // spoilers stay out of the gallery
      const t = m.attachment_type ?? "";
      if (m.attachment_path && (t.startsWith("image/") || t.startsWith("video/"))) {
        media.push({ id: m.id, path: m.attachment_path, type: t, name: m.attachment_name || (t.startsWith("video/") ? "Video" : "Photo"), at: m.created_at });
      }
      if (m.message_text) {
        extractLinks(m.message_text).forEach((l, i) => links.push({ id: `${m.id}-${i}`, raw: l.raw, href: l.href, at: m.created_at }));
      }
    }
    const byNew = (a: { at: string }, b: { at: string }) => b.at.localeCompare(a.at);
    return { media: media.sort(byNew), links: links.sort(byNew) };
  }, [messages]);

  const tabs: { k: "media" | "links"; label: string; n: number }[] = [
    { k: "media", label: hi ? "फ़ोटो और वीडियो" : "Photos & videos", n: media.length },
    { k: "links", label: hi ? "लिंक" : "Links", n: links.length },
  ];

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-background flex flex-col anim-page">
      <header className="px-3 py-3 flex items-center gap-3 shrink-0" style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}>
        <button onClick={onClose} className="p-1.5 -ml-1 rounded-full hover:bg-white/10 press" aria-label="back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="min-w-0">
          <div className="font-semibold leading-tight">{hi ? "मीडिया और लिंक" : "Media & links"}</div>
          <div className="text-xs opacity-80 truncate">{title}</div>
        </div>
      </header>
      <div className="grid grid-cols-2 border-b border-border shrink-0">
        {tabs.map((t) => (
          <button
            key={t.k}
            onClick={() => setTab(t.k)}
            className={`py-3 text-sm font-semibold press border-b-2 ${tab === t.k ? "text-primary border-primary" : "text-muted-foreground border-transparent"}`}
          >
            {t.label} ({t.n})
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain" style={{ scrollBehavior: "smooth" }}>
        {tab === "media" && (media.length === 0
          ? <p className="text-center text-sm text-muted-foreground py-16 px-6">{hi ? "अभी कोई फ़ोटो या वीडियो नहीं" : "No photos or videos yet"}</p>
          : groupByMonth(media, hi).map(([month, list]) => (
            <section key={month}>
              <div className="px-4 pt-4 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">{month}</div>
              <div className="grid grid-cols-3 gap-0.5">
                {list.map((it) => <Thumb key={it.id} item={it} peer={peerId} groupId={groupId} onOpen={() => setOpen(it)} />)}
              </div>
            </section>
          )))}
        {tab === "links" && (links.length === 0
          ? <p className="text-center text-sm text-muted-foreground py-16 px-6">{hi ? "अभी कोई लिंक नहीं" : "No links yet"}</p>
          : groupByMonth(links, hi).map(([month, list]) => (
            <section key={month}>
              <div className="px-4 pt-4 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">{month}</div>
              {list.map((it) => (
                <a
                  key={it.id}
                  href={it.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="flex items-center gap-3 px-4 py-3 border-b border-border/60 hover:bg-muted/50 press"
                >
                  <span className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center text-lg shrink-0">🔗</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-tick-seen truncate">{it.raw}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {new Date(it.at).toLocaleDateString(hi ? "hi-IN" : "en-IN", { day: "numeric", month: "short" })}
                    </span>
                  </span>
                </a>
              ))}
            </section>
          )))}
      </div>
      {open && <Viewer item={open} peer={peerId} groupId={groupId} onClose={() => setOpen(null)} />}
    </div>,
    document.body,
  );
}
