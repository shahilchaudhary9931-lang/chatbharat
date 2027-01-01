import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { StatusViewer } from "@/components/StatusViewer";
import { StoryEditor } from "@/components/StoryEditor";
import {
  fetchStatusFeed, signStatusUrls, postStatus, deleteStatus, purgeMyExpired, fetchMyViewers,
  MAX_STATUS_BYTES, type StatusRow, type StatusViewer as Viewer,
} from "@/lib/status-db";
import { isSealedStatus, openStatusMedia } from "@/lib/status-e2ee";

export const Route = createFileRoute("/status")({
  head: () => ({
    meta: [
      { title: "Your Status | kothrix" },
      { name: "description", content: "Post and manage your kothrix status updates." },
      { property: "og:title", content: "Your Status | kothrix" },
      { property: "og:description", content: "Post and manage your kothrix status updates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StatusPage,
});

function StatusPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true }); // bounce at the top/bottom of the page
  const { lang } = useI18n();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const { user, profile } = useAuth();
  const [stories, setStories] = useState<StatusRow[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [viewers, setViewers] = useState<Record<string, Viewer[]>>({});
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const [pending, setPending] = useState<{ file: File; src: string; kind: "image" | "video" } | null>(null);
  const [caption, setCaption] = useState("");
  const [editing, setEditing] = useState<File | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2600);
  };

  const reload = async () => {
    if (!user) return;
    const { mine, error } = await fetchStatusFeed(user.id);
    if (error) {
      flash(lang === "hi" ? "स्टेटस लोड नहीं हुए: " + error : "Couldn't load status: " + error);
      return;
    }
    const mineNewestFirst = [...mine].reverse();
    setStories(mineNewestFirst);
    const [signed, v] = await Promise.all([
      signStatusUrls(mineNewestFirst.map((m) => m.media_path)),
      fetchMyViewers(mineNewestFirst.map((m) => m.id)),
    ]);
    setUrls(signed);
    for (const m of mineNewestFirst.filter((x) => isSealedStatus(x.media_path))) {
      void openStatusMedia(m).then((u) => { if (u) setUrls((prev) => ({ ...prev, [m.media_path]: u })); });
    }
    setViewers(v);
  };

  useEffect(() => {
    if (!user) return;
    void purgeMyExpired(user.id).catch(() => {});
    void reload();
    // Auto-open picker on first mount
    const t = setTimeout(() => fileRef.current?.click(), 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.src); }, [pending]);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_STATUS_BYTES) {
      flash(lang === "hi" ? "फ़ाइल बहुत बड़ी है (60 MB तक)" : "File is too large (max 60 MB)");
      return;
    }
    setEditing(file); // edit first, then caption + post
  };

  const onEdited = (file: File) => {
    setEditing(null);
    if (file.size > MAX_STATUS_BYTES) {
      flash(lang === "hi" ? "फ़ाइल बहुत बड़ी है (60 MB तक)" : "File is too large (max 60 MB)");
      return;
    }
    setPending({ file, src: URL.createObjectURL(file), kind: file.type.startsWith("video") ? "video" : "image" });
  };

  const publish = async () => {
    if (!pending || saving || !user) return;
    setSaving(true);
    const { error } = await postStatus(user.id, pending.file, pending.kind, caption.trim());
    setSaving(false);
    if (error) {
      flash((lang === "hi" ? "स्टेटस नहीं लगा: " : "Couldn't post: ") + error);
      return;
    }
    setPending(null);
    setCaption("");
    flash(lang === "hi" ? "स्टेटस लग गया" : "Status posted");
    void reload();
  };

  const remove = async (row: StatusRow) => {
    const { error } = await deleteStatus(row);
    if (error) {
      flash(lang === "hi" ? "हटा नहीं सका" : "Couldn't delete");
      return;
    }
    setOpenIdx(null);
    setStories((prev) => prev.filter((x) => x.id !== row.id));
  };

  const L = {
    title: lang === "hi" ? "मेरा स्टेटस" : "My status",
    pick: lang === "hi" ? "गैलरी से चुनें" : "Pick from gallery",
    addNew: lang === "hi" ? "नया स्टेटस जोड़ें" : "Add new status",
    captionPh: lang === "hi" ? "कैप्शन जोड़ें…" : "Add a caption…",
    post: lang === "hi" ? "पोस्ट करें" : "Post",
    cancel: lang === "hi" ? "रद्द करें" : "Cancel",
    empty: lang === "hi" ? "अभी कोई स्टेटस नहीं।" : "No status updates yet.",
    recent: lang === "hi" ? "हाल के अपडेट" : "Recent updates",
    delete: lang === "hi" ? "हटाएँ" : "Delete",
  };

  return (
    <div ref={pageRef} className="min-h-screen bg-background pb-20">
      <header
        className="px-3 py-3 flex items-center gap-3 sticky top-0 z-20"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={() => navigate({ to: "/home" })} className="p-1.5 -ml-1 rounded-full hover:bg-white/10 press" aria-label="back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <div className="font-semibold text-lg flex-1">{L.title}</div>
      </header>

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full text-xs font-semibold text-primary-foreground shadow-lg anim-pop"
          style={{ background: "var(--color-primary)" }}>
          ✓ {toast}
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={onPick}
      />

      <div className="px-4 py-5">
        <button
          onClick={() => fileRef.current?.click()}
          className="w-full flex items-center gap-3 p-4 rounded-2xl text-primary-foreground shadow-lg press hover-lift"
          style={{ background: "var(--color-primary)" }}
        >
          <span className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center text-2xl">📷</span>
          <div className="text-left">
            <div className="font-semibold">{L.addNew}</div>
            <div className="text-xs opacity-90">{L.pick}</div>
          </div>
        </button>
      </div>

      {stories.length === 0 && !pending && (
        <div className="px-6 py-10 text-center text-sm text-muted-foreground">{L.empty}</div>
      )}

      {stories.length > 0 && (
        <>
          <div className="px-4 pt-2 pb-1 text-[11px] uppercase tracking-wider font-semibold text-muted-foreground">{L.recent}</div>
          <ul className="grid grid-cols-3 gap-1.5 px-1.5">
            {stories.map((s, i) => (
              <li key={s.id} className="relative aspect-[3/4] rounded-xl overflow-hidden bg-muted anim-pop">
                <button className="absolute inset-0 w-full h-full" onClick={() => setOpenIdx(i)} aria-label="open">
                  {urls[s.media_path] && (s.kind === "image" ? (
                    <img src={urls[s.media_path]} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <video src={urls[s.media_path]} className="w-full h-full object-cover" muted playsInline />
                  ))}
                </button>
                {s.caption && (
                  <div className="absolute bottom-0 inset-x-0 p-1.5 pr-10 text-[11px] text-white bg-gradient-to-t from-black/70 to-transparent truncate pointer-events-none">
                    {s.caption}
                  </div>
                )}
                <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/60 text-white text-[10px] pointer-events-none">
                  👁 {(viewers[s.id] ?? []).length}
                </div>
                <button
                  onClick={() => void remove(s)}
                  className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center text-xs press"
                  aria-label={L.delete}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {openIdx !== null && stories.length > 0 && (
        <StatusViewer
          name={profile?.username || (lang === "hi" ? "मेरा स्टेटस" : "My status")}
          avatar={profile?.avatar_url ?? null}
          items={[...stories].reverse()}
          urls={urls}
          startIndex={stories.length - 1 - openIdx}
          hi={lang === "hi"}
          viewers={viewers}
          onDelete={(row) => void remove(row)}
          onClose={() => setOpenIdx(null)}
        />
      )}

      {editing && <StoryEditor file={editing} hi={lang === "hi"} onCancel={() => setEditing(null)} onDone={onEdited} />}

      {pending && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col anim-page">
          <div className="flex items-center justify-between px-4 py-3 text-white">
            <button onClick={() => { setPending(null); setCaption(""); }} className="p-2 rounded-full hover:bg-white/10 press" aria-label="close">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setEditing(pending.file)}
                className="text-sm font-semibold press px-3 py-1.5 rounded-full bg-white/10"
              >
                ✂️ {lang === "hi" ? "एडिट" : "Edit"}
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="text-sm font-semibold press px-3 py-1.5 rounded-full bg-white/10"
              >
                {L.pick}
              </button>
            </div>
          </div>
          <div className="flex-1 flex items-center justify-center px-4">
            {pending.kind === "image" ? (
              <img src={pending.src} alt="" className="max-h-full max-w-full object-contain rounded-lg" />
            ) : (
              <video src={pending.src} controls autoPlay className="max-h-full max-w-full rounded-lg" />
            )}
          </div>
          <div className="p-3 flex items-center gap-2 bg-black/80">
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={L.captionPh}
              className="flex-1 bg-white/10 text-white placeholder:text-white/60 rounded-full px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              onClick={() => void publish()}
              className="w-12 h-12 rounded-full flex items-center justify-center text-primary-foreground shadow-lg press disabled:opacity-60"
              style={{ background: "var(--color-primary)" }}
              disabled={saving}
              aria-label={L.post}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M2 21l21-9L2 3v7l15 2-15 2v7z"/></svg>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
