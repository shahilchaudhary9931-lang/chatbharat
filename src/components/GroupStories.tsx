import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "@/components/Avatar";
import { StatusViewer } from "@/components/StatusViewer";
import { StoryEditor } from "@/components/StoryEditor";
import { hueFor } from "@/lib/call-log";
import { fetchStoryHidden, setStoryHidden, type GroupMember } from "@/lib/group-db";
import {
  deleteStatus, fetchMyViewers, markStatusViewed, MAX_STATUS_BYTES, postStatus, signStatusUrls, timeAgo,
  type StatusGroup, type StatusRow, type StatusViewer as Viewer,
} from "@/lib/status-db";

/** Group story sheet: list of people who posted + "Add story". Opens the normal story viewer. */
export function GroupStories({ groupId, userId, groups, hi, isAdmin, members, onChanged, onClose }: {
  groupId: string;
  userId: string;
  groups: StatusGroup[];
  hi: boolean;
  isAdmin: boolean;
  members: GroupMember[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ file: File; src: string; kind: "image" | "video" } | null>(null);
  const [caption, setCaption] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState<StatusGroup | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [viewers, setViewers] = useState<Record<string, Viewer[]>>({});
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState<File | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isAdmin) return;
    void fetchStoryHidden(groupId).then((ids) => setHiddenIds(new Set(ids))).catch(() => {});
  }, [groupId, isAdmin]);

  const toggleHidden = async (uid: string) => {
    const nowHidden = !hiddenIds.has(uid);
    setHiddenIds((prev) => { const n = new Set(prev); if (nowHidden) n.add(uid); else n.delete(uid); return n; });
    const { error } = await setStoryHidden(groupId, uid, nowHidden);
    if (error) {
      setHiddenIds((prev) => { const n = new Set(prev); if (nowHidden) n.delete(uid); else n.add(uid); return n; });
      setMsg(hi ? "बदल नहीं सके" : "Couldn't change that");
    }
  };

  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.src); }, [pending]);

  const pick = (file: File | undefined) => {
    if (!file) return;
    const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : null;
    if (!kind) { setMsg(hi ? "सिर्फ़ फ़ोटो या वीडियो" : "Only photos or videos"); return; }
    if (file.size > MAX_STATUS_BYTES) { setMsg(hi ? "फ़ाइल बहुत बड़ी है" : "File is too large"); return; }
    setMsg("");
    setEditing(file); // edit first (cut, speed, volume, crop, text, draw, stickers), then caption + post
  };

  const edited = (file: File) => {
    setEditing(null);
    if (file.size > MAX_STATUS_BYTES) { setMsg(hi ? "फ़ाइल बहुत बड़ी है" : "File is too large"); return; }
    setPending({ file, src: URL.createObjectURL(file), kind: file.type.startsWith("video/") ? "video" : "image" });
  };

  const post = async () => {
    if (!pending) return;
    setSaving(true);
    const { error } = await postStatus(userId, pending.file, pending.kind, caption.trim(), groupId);
    setSaving(false);
    if (error) { setMsg((hi ? "पोस्ट नहीं हुआ: " : "Couldn't post: ") + error); return; }
    setPending(null);
    setCaption("");
    onChanged();
  };

  const view = async (g: StatusGroup) => {
    const paths = g.items.map((i) => i.media_path);
    setUrls(await signStatusUrls(paths));
    if (g.userId === userId) setViewers(await fetchMyViewers(g.items.map((i) => i.id)));
    setOpen(g);
  };

  if (editing) {
    return <StoryEditor file={editing} hi={hi} onCancel={() => setEditing(null)} onDone={edited} />;
  }

  if (open) {
    return (
      <StatusViewer
        name={open.name}
        avatar={open.avatar}
        items={open.items}
        urls={urls}
        hi={hi}
        viewers={open.userId === userId ? viewers : undefined}
        onViewed={open.userId === userId ? undefined : (r: StatusRow) => void markStatusViewed(r.id)}
        onDelete={open.userId === userId ? (r) => { void deleteStatus(r).then(() => { setOpen(null); onChanged(); }); } : undefined}
        onClose={() => { setOpen(null); onChanged(); }}
      />
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[75] flex items-end justify-center bg-black/50 anim-fade" onClick={onClose}>
      <div className="w-full max-w-md max-h-[85dvh] flex flex-col overflow-hidden rounded-t-2xl bg-card text-foreground shadow-2xl anim-slide-up" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 font-semibold border-b border-border flex items-center justify-between">
          <span>{hi ? "ग्रुप स्टोरी" : "Group stories"}</span>
          <button onClick={onClose} className="text-muted-foreground px-1" aria-label="close">✕</button>
        </div>

        {managing ? (
          <div className="overflow-y-auto">
            <div className="px-5 py-3 text-xs text-muted-foreground">
              {hi ? "जिन्हें चालू करोगे उन्हें ग्रुप की स्टोरी नहीं दिखेगी।" : "Members you switch on will not see this group's stories."}
            </div>
            {members.filter((m) => m.status === "active" && m.user_id !== userId).map((m) => (
              <button key={m.user_id} onClick={() => void toggleHidden(m.user_id)} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-muted/40 press text-left">
                <Avatar name={m.name} hue={hueFor(m.user_id)} size={40} src={m.avatar} />
                <span className="flex-1 min-w-0 truncate font-medium">{m.name}</span>
                <span className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${hiddenIds.has(m.user_id) ? "bg-destructive" : "bg-border"}`}>
                  <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${hiddenIds.has(m.user_id) ? "translate-x-5" : ""}`} />
                </span>
              </button>
            ))}
            <div className="p-4">
              <button onClick={() => setManaging(false)} className="w-full py-2.5 rounded-full text-sm border border-border press">{hi ? "वापस" : "Back"}</button>
            </div>
          </div>
        ) : pending ? (
          <div className="p-4 overflow-y-auto">
            <div className="rounded-xl overflow-hidden bg-black flex items-center justify-center max-h-[45dvh]">
              {pending.kind === "video"
                ? <video src={pending.src} controls playsInline className="max-h-[45dvh]" />
                : <img src={pending.src} alt="" className="max-h-[45dvh] object-contain" />}
            </div>
            <input
              value={caption}
              maxLength={300}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={hi ? "कैप्शन (वैकल्पिक)" : "Add a caption (optional)"}
              className="w-full mt-3 bg-muted rounded-full px-4 py-2.5 text-sm outline-none"
            />
            <div className="flex gap-2 mt-3">
              <button onClick={() => setEditing(pending.file)} className="flex-1 py-2.5 rounded-full text-sm border border-border press">✂️ {hi ? "एडिट" : "Edit"}</button>
              <button onClick={() => setPending(null)} className="flex-1 py-2.5 rounded-full text-sm border border-border press">{hi ? "रद्द करें" : "Cancel"}</button>
              <button
                onClick={() => void post()}
                disabled={saving}
                className="flex-1 py-2.5 rounded-full text-sm font-semibold text-primary-foreground press disabled:opacity-60"
                style={{ background: "var(--color-primary)" }}
              >
                {saving ? (hi ? "पोस्ट हो रहा है…" : "Posting…") : (hi ? "स्टोरी लगाएँ" : "Post story")}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-y-auto">
            {isAdmin ? (
              <>
                <button onClick={() => fileRef.current?.click()} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-muted/40 press text-left">
                  <span className="w-12 h-12 rounded-full flex items-center justify-center text-primary-foreground text-2xl" style={{ background: "var(--color-primary)" }}>+</span>
                  <span className="font-medium">{hi ? "ग्रुप में स्टोरी जोड़ें" : "Add to group story"}</span>
                </button>
                <button onClick={() => setManaging(true)} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-muted/40 press text-left">
                  <span className="w-12 h-12 rounded-full flex items-center justify-center bg-muted text-xl">🙈</span>
                  <span className="flex-1">
                    <span className="block font-medium">{hi ? "किससे छुपानी है" : "Hide story from…"}</span>
                    <span className="block text-xs text-muted-foreground">{hiddenIds.size ? (hi ? `${hiddenIds.size} सदस्यों से छुपी है` : `Hidden from ${hiddenIds.size} member${hiddenIds.size > 1 ? "s" : ""}`) : (hi ? "सबको दिखती है" : "Everyone can see it")}</span>
                  </span>
                </button>
              </>
            ) : (
              <p className="px-5 py-3 text-xs text-muted-foreground">{hi ? "सिर्फ़ ग्रुप एडमिन स्टोरी लगा सकते हैं।" : "Only group admins can post stories."}</p>
            )}
            <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            {groups.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-8 px-6">{hi ? "अभी कोई स्टोरी नहीं" : "No stories yet"}</p>
            )}
            {groups.map((g) => (
              <button key={g.userId} onClick={() => void view(g)} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-muted/40 press text-left">
                <span className="rounded-full p-[2.5px]" style={{ background: g.allViewed ? "var(--color-border)" : "var(--color-primary)" }}>
                  <span className="block rounded-full p-[2px] bg-card">
                    <Avatar name={g.name} hue={hueFor(g.userId)} size={44} src={g.avatar} />
                  </span>
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-medium truncate">{g.userId === userId ? (hi ? "आप" : "You") : g.name}</span>
                  <span className="block text-xs text-muted-foreground">{g.items.length} · {timeAgo(g.latestAt, hi)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {msg && <div className="text-center text-xs text-destructive pb-3 px-4">{msg}</div>}
      </div>
    </div>,
    document.body,
  );
}
