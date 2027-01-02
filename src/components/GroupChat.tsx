import { MentionJump, PinnedStrip, SeenBy } from "@/components/chat-extras/GroupContext";
import { activeMentionQuery, applyMention, mentionsName } from "@/lib/mentions";
import { readPrivacy } from "@/lib/privacy-store";
import { NewMessagesChip, RetryPill } from "@/components/chat-extras/Reliability";
import { useOnline } from "@/lib/use-online";
import { useStickyBottom } from "@/lib/use-sticky-bottom";
import { ReactBurst } from "@/components/chat-extras/MessageExtras";
import { getDraftText, setDraftText } from "@/lib/drafts";
import { getQuickEmoji, useTapGesture } from "@/lib/use-tap-gesture";
import { Ic } from "@/components/AppIcon";
import { playSound } from "@/lib/ui-sound";
import { LockedBody, LockComposeSheet, type LockDraft } from "@/components/LockedMessage";
import { LOCK_PREFIX, isLockText, sendLockedMessage } from "@/lib/location-lock";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { stampOf } from "@/lib/stamp";
import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { Avatar } from "@/components/Avatar";
import { MemberPicker, type PickProfile } from "@/components/MemberPicker";
import { MediaGallery } from "@/components/MediaGallery";
import { VoicePlayer, VoiceRecorder } from "@/components/VoiceNote";
import { mergeThread } from "@/lib/chat-db";
import { MediaComposer } from "@/components/media/MediaComposer";
import { MediaViewer } from "@/components/media/MediaViewer";
import { compressChatImage } from "@/lib/image-compression";
import { groupAttachmentUrl, groupSealErrorText, openGroupMessage, sealGroupText, uploadGroupFile } from "@/lib/group-e2ee";
import { useE2ee } from "@/lib/e2ee";
import { GroupAboutEditor } from "@/components/GroupAboutEditor";
import { GroupStories } from "@/components/GroupStories";
import { ShareCardModal } from "@/components/ShareCard";
import { PhotoCropper } from "@/components/PhotoCropper";
import { uploadAvatar, removeOldAvatar } from "@/lib/avatar-upload";
import { fetchGroupStories, type StatusGroup } from "@/lib/status-db";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useChatWallpaper } from "@/lib/chat-wallpaper";
import { hueFor } from "@/lib/call-log";
import { GameLauncher } from "@/components/games/GameLauncher";
import { MessageCardModal } from "@/components/MessageCardModal";
import { SafeMessage, type SafetyContext } from "@/components/safety/SafeMessage";
import { addOutbox, isNetworkError, outboxFor, removeOutbox, sendingNow, setOutboxFailed, OUTBOX_FAILED, OUTBOX_SENT } from "@/lib/outbox";
import { readCache, writeCache } from "@/lib/offline-cache";
import { useContactIds } from "@/lib/contacts";
import { useSafetySettings } from "@/lib/safety-settings";
import { checkMessage } from "@/lib/safetyFilters";
import { SpoilerBlock } from "@/components/chat-extras/Spoiler";
import { isSpoilerOpen, isSpoilerText, stripSpoiler, withSpoiler } from "@/lib/spoiler";
import { BarChart3, Download, EyeOff, Paperclip, Pencil, X as XIcon } from "lucide-react";
import { AnswerBadge, PollBody, PollSheet, TurnIntoPollChip } from "@/components/chat-extras/Poll";
import { buildPollText, detectPollDraft, isPollText, pollPreview, useGroupAnswers, useGroupPollVotes, type PollData } from "@/lib/group-poll";
import { EditedBadge, EditHistoryModal } from "@/components/chat-extras/EditHistory";
import { canEditMessage, editErrorText, editMessage, useMessageEdits, type MsgEdit } from "@/lib/message-edits";
import { tick } from "@/lib/feedback";
import {
  addGroupMembers, attachmentLabel, MAX_GROUP_MEMBERS, deleteGroup, deleteGroupMessage, fetchGroup, fetchGroupThread, cachedGroup, cachedGroupThread, cacheGroupRow, markGroupRead,
  removeGroupMember, renameGroup, sendGroupMessage,
  fetchGroupReactions, setGroupReaction, removeGroupReaction, fetchHiddenIds, hideGroupMessage, updateGroupProfile, photoToDataUrl, setMemberRole, MAX_GROUP_ADMINS, getGroupInviteToken, resetGroupInviteToken,
  type GroupInfo, type GroupMessage, type GroupReaction, fetchGroupPins, fetchGroupReads, groupReadAt, pinGroupMessage, touchGroupRead, unpinGroupMessage, type GroupPin, type GroupRead,} from "@/lib/group-db";

// Overlays are portalled to <body>: pages animate with transform, which traps `fixed` children.
function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 anim-fade" onClick={onClose}>
      <div
        className="w-full max-w-md max-h-[85dvh] flex flex-col overflow-hidden rounded-t-2xl bg-card text-foreground shadow-2xl anim-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

function GroupAttachment({ m, hi, keys, longPressed }: { m: GroupMessage; hi: boolean; keys: string; longPressed: () => boolean }) {
  const path = m.attachment_path as string;
  const type = m.attachment_type ?? "";
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewer, setViewer] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    void groupAttachmentUrl(m.group_id, path).catch(() => null).then((u) => { if (!alive) return; setUrl(u); setFailed(!u); });
    return () => { alive = false; };
  }, [path, m.group_id, keys]);
  if (type.startsWith("audio/")) return <VoicePlayer src={url} />;
  if (failed) return <div className="text-xs italic text-muted-foreground mb-1">{hi ? "फ़ाइल नहीं खुली" : "Couldn't open this file"}</div>;
  const isImg = type.startsWith("image/");
  if (isImg || type.startsWith("video/")) {
    if (!url) return <div className="w-56 h-40 rounded-xl bg-muted animate-pulse mb-1" />;
    return (
      <>
        <button type="button" onClick={(e) => { e.stopPropagation(); if (!longPressed()) setViewer(true); }} className="relative block mb-1 w-full">
          {isImg ? (
            <img src={url} alt={m.attachment_name ?? "photo"} className="rounded-xl max-h-72 w-full object-cover" />
          ) : (
            <>
              <video src={url} preload="metadata" muted playsInline className="rounded-xl max-h-72 w-full object-cover bg-black" />
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="w-14 h-14 rounded-full bg-black/55 flex items-center justify-center text-white text-2xl pl-1">▶</span>
              </span>
            </>
          )}
        </button>
        {viewer && <MediaViewer kind={isImg ? "image" : "video"} src={url} name={m.attachment_name} hi={hi} onClose={() => setViewer(false)} />}
      </>
    );
  }
  return (
    <a href={url ?? undefined} target="_blank" rel="noreferrer" download={m.attachment_name ?? undefined} className="flex items-center gap-2 rounded-xl bg-muted/70 px-3 py-2 mb-1 min-w-48">
      <span className="text-2xl">{type === "application/pdf" ? "📕" : "📄"}</span>
      <span className="text-xs font-medium truncate flex-1">{m.attachment_name}</span>
      <Download size={16} strokeWidth={2} />
    </a>
  );
}

export function GroupChat({ groupId }: { groupId: string }) {
  const { user, loading, profile } = useAuth();
  const [gamesOpen, setGamesOpen] = useState(false);
  const { lang } = useI18n();
  const hi = lang === "hi";
  const navigate = useNavigate();
  const wallpaper = useChatWallpaper();

  const [group, setGroup] = useState<GroupInfo | null>(null);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const { settings: safetySettings } = useSafetySettings(user?.id);
  const contacts = useContactIds(user?.id);
  const safety: SafetyContext = { myId: user?.id ?? "", contacts, settings: safetySettings };
  const [ready, setReady] = useState(false);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState(() => getDraftText(`grp:${groupId}`));
  useEffect(() => { setDraftText(`grp:${groupId}`, draft); }, [draft, groupId]);
  const [burstId, setBurstId] = useState<string | null>(null);
  const [pins, setPins] = useState<GroupPin[]>([]);
  const [pinIdx, setPinIdx] = useState(0);
  const [reads, setReads] = useState<GroupRead[]>([]);
  const [seenMentions, setSeenMentions] = useState<Set<string>>(new Set());
  const [jumpDir, setJumpDir] = useState<"up" | "down">("down");
  const [hlId, setHlId] = useState<string | null>(null);
  const readBase = useRef(groupReadAt(groupId));
  const gPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gStart = useRef<{ x: number; y: number } | null>(null);
  const gLong = useRef(false);
  const gCancel = () => { if (gPress.current) clearTimeout(gPress.current); gPress.current = null; };
  const [toast, setToast] = useState("");
  const [lockOpen, setLockOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [editAbout, setEditAbout] = useState(false);
  const [showStories, setShowStories] = useState(false);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [bannerHidden, setBannerHidden] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [stories, setStories] = useState<StatusGroup[]>([]);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<Map<string, PickProfile>>(new Map());
  const [actionMsg, setActionMsg] = useState<GroupMessage | null>(null);
  const [cardMsg, setCardMsg] = useState<GroupMessage | null>(null);
  const [spoilerOn, setSpoilerOn] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState<GroupMessage | null>(null);
  const [editHist, setEditHist] = useState<MsgEdit[] | null>(null);
  const savedDraft = useRef("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingMedia, setPendingMedia] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollInit, setPollInit] = useState<PollData | null>(null);
  const { votes: pollVotes, castVote } = useGroupPollVotes(groupId, ready && !!user, user?.id);
  const { answers, mark: markAnswer, unmark: unmarkAnswer } = useGroupAnswers(groupId, ready && !!user);
  const { edits, refresh: refreshEdits } = useMessageEdits("group", groupId, messages.map((x) => x.id), ready && !!user);
  const [reactions, setReactions] = useState<GroupReaction[]>([]);
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [nameDraft, setNameDraft] = useState("");
  const [confirm, setConfirm] = useState<"leave" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [draft]);
  const toBottom = () => requestAnimationFrame(() => mainRef.current?.scrollTo({ top: mainRef.current.scrollHeight, behavior: "smooth" }));
  useOverscrollStretch(mainRef, { kids: true }); // same soft stretch as the settings pages
  const innerRef = useRef<HTMLDivElement>(null);


  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(""), 2600);
  };

  // Keep the chat pinned to the visible area so the header stays put when the keyboard opens.
  const [vvH, setVvH] = useState<number | null>(null);
  const stableH = useRef(0);
  useEffect(() => {
    const v = window.visualViewport;
    const update = () => {
      stableH.current = Math.max(stableH.current, window.innerHeight, v?.height ?? 0);
      if (v) setVvH(v.height);
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    update();
    v?.addEventListener("resize", update);
    v?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      v?.removeEventListener("resize", update);
      v?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // Lock the document so only the message list scrolls; the header can never be dragged away.
  useEffect(() => {
    const html = document.documentElement;
    const prev = { h: html.style.overflow, b: document.body.style.overflow, o: html.style.overscrollBehavior };
    html.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    window.scrollTo(0, 0);
    const reset = () => { if (window.scrollY !== 0) window.scrollTo(0, 0); html.scrollTop = 0; document.body.scrollTop = 0; };
    window.addEventListener("scroll", reset, { passive: true });
    return () => {
      window.removeEventListener("scroll", reset);
      html.style.overflow = prev.h;
      document.body.style.overflow = prev.b;
      html.style.overscrollBehavior = prev.o;
    };
  }, []);

  const reloadStories = useCallback(async () => {
    if (!user) return;
    setStories(await fetchGroupStories(groupId, user.id).catch(() => [] as StatusGroup[]));
  }, [groupId, user]);

  useEffect(() => {
    void reloadStories();
  }, [reloadStories]);

  const reloadGroup = useCallback(async () => {
    const g = await fetchGroup(groupId).catch(() => null);
    if (!g) {
      setMissing(true);
      return;
    }
    setGroup(g);
    setNameDraft(g.name);
  }, [groupId]);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      void navigate({ to: "/login" });
      return;
    }
    let active = true;
    const withQueued = (list: GroupMessage[]): GroupMessage[] => {
      const waiting: GroupMessage[] = outboxFor(user.id, "group", groupId)
        .filter((q) => !list.some((m) => m.id === q.id))
        .map((q) => ({ id: q.id, group_id: groupId, sender_id: user.id, message_text: q.text, created_at: q.createdAt, reply_to_id: q.replyTo, deliveryState: q.failed ? "failed" : "queued" }));
      return waiting.length ? [...list, ...waiting].sort((a, b) => a.created_at.localeCompare(b.created_at)) : list;
    };
    const mark = (state: "failed" | undefined) => (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail.id;
      setMessages((prev) => prev.map((x) => (x.id === id ? { ...x, deliveryState: state } : x)));
    };
    const onSent = mark(undefined);
    const onRefused = mark("failed");
    window.addEventListener(OUTBOX_SENT, onSent);
    window.addEventListener(OUTBOX_FAILED, onRefused);
    // saved copy first (works offline), the server's answer replaces it below
    const savedInfo = cachedGroup(groupId);
    if (savedInfo) {
      setGroup(savedInfo);
      setNameDraft(savedInfo.name);
      setHidden(new Set(readCache<string[]>(user.id, `ghidden:${groupId}`) ?? []));
      void cachedGroupThread(groupId).then((t) => {
        if (!active) return;
        setMessages((prev) => withQueued(prev.length ? prev : t));
        setReady(true);
      });
    }
    void (async () => {
      const [g, thread, rx, hid] = await Promise.all([
        fetchGroup(groupId).catch(() => null),
        fetchGroupThread(groupId).catch(() => [] as GroupMessage[]),
        fetchGroupReactions(groupId).catch(() => [] as GroupReaction[]),
        fetchHiddenIds(groupId, user.id).catch(() => [] as string[]),
      ]);
      if (!active) return;
      setReactions(rx);
      if (navigator.onLine) { setHidden(new Set(hid)); writeCache(user.id, `ghidden:${groupId}`, hid); }
      if (!g) {
        if (navigator.onLine) setMissing(true); // offline and never opened: not the same as deleted
      } else {
        setGroup(g);
        setNameDraft(g.name);
        setMessages((prev) => withQueued(mergeThread(prev, thread)));
        markGroupRead(groupId);
      }
      setReady(true);
    })();

    const channel = supabase
      .channel(`group-${groupId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "group_messages", filter: `group_id=eq.${groupId}` },
        (payload) => {
          const m = payload.new as GroupMessage;
          if (m.sender_id !== user?.id) playSound("received");
          cacheGroupRow(m);
          void openGroupMessage(m).then((om) => setMessages((prev) => (prev.some((x) => x.id === om.id) ? prev.map((x) => (x.id === om.id ? om : x)) : [...prev, om])));
          markGroupRead(groupId);
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "group_messages", filter: `group_id=eq.${groupId}` },
        (payload) => {
          const m = payload.new as GroupMessage;
          void openGroupMessage(m).then((om) => setMessages((prev) => prev.map((x) => (x.id === om.id ? { ...x, message_text: om.message_text } : x))));
        },
      )
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "group_messages" }, (payload) => {
        const old = payload.old as { id?: string };
        if (old?.id) setMessages((prev) => prev.filter((x) => x.id !== old.id));
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_message_reactions", filter: `group_id=eq.${groupId}` },
        (payload) => {
          if (payload.eventType === "DELETE") {
            const o = payload.old as Partial<GroupReaction>;
            if (o.message_id && o.user_id) {
              setReactions((prev) => prev.filter((r) => !(r.message_id === o.message_id && r.user_id === o.user_id)));
            }
          } else {
            const n = payload.new as GroupReaction;
            setReactions((prev) => [...prev.filter((r) => !(r.message_id === n.message_id && r.user_id === n.user_id)), n]);
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_members", filter: `group_id=eq.${groupId}` },
        () => void reloadGroup(),
      )
      .subscribe();

    // Safety net if realtime is slow: refresh when the app comes back to the foreground.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void fetchGroupThread(groupId, { strict: true }).then((t) => active && setMessages((prev) => mergeThread(prev, t as typeof prev))).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(OUTBOX_SENT, onSent);
      window.removeEventListener(OUTBOX_FAILED, onRefused);
      void supabase.removeChannel(channel);
    };
  }, [user, loading, groupId, navigate, reloadGroup]);

  // Stay at the bottom unless the user scrolled up to read; then show a "New messages" chip instead.
  const lastMine = messages.length > 0 && messages[messages.length - 1].sender_id === user?.id;
  const { newCount, jump: jumpToBottom } = useStickyBottom(mainRef, messages.length, lastMine, ready);

  useOnline(() => {
    void fetchGroupThread(groupId, { strict: true }).then((t) => setMessages((prev) => mergeThread(prev, t as typeof prev))).catch(() => {});
  });

  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    group?.members.forEach((m) => map.set(m.user_id, m.name));
    return (id: string) => map.get(id) || (hi ? "पूर्व सदस्य" : "Former member");
  }, [group, hi]);

  const visibleMessages = useMemo(() => messages.filter((m) => !hidden.has(m.id)), [messages, hidden]);

  // ---- pinned decision/plan strip, mentions, seen-by ----
  const myName = group?.members.find((x) => x.user_id === user?.id)?.name;
  const pinnedMsgs = useMemo(
    () => pins.map((p) => visibleMessages.find((m) => m.id === p.message_id)).filter((m): m is GroupMessage => !!m),
    [pins, visibleMessages],
  );
  const mentionMsgs = useMemo(
    () => visibleMessages.filter((m) => m.sender_id !== user?.id && !m.deliveryState && m.created_at > readBase.current && mentionsName(m.message_text, myName)),
    [visibleMessages, user?.id, myName],
  );
  const unseenMentions = useMemo(() => mentionMsgs.filter((m) => !seenMentions.has(m.id)), [mentionMsgs, seenMentions]);
  const lastOwnId = useMemo(() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) { const m = visibleMessages[i]; if (m.sender_id === user?.id && !m.deliveryState) return m.id; }
    return null;
  }, [visibleMessages, user?.id]);
  const receiptsOn = readPrivacy().readReceipts;

  const scrollToMsg = (id: string) => {
    const el = document.getElementById(`gmsg-${id}`), main = mainRef.current;
    if (!el || !main) return;
    const r = el.getBoundingClientRect(), mr = main.getBoundingClientRect();
    main.scrollTo({ top: main.scrollTop + (r.top - mr.top) - 70, behavior: "smooth" });
    setHlId(id);
    setTimeout(() => setHlId((h) => (h === id ? null : h)), 1800);
  };

  useEffect(() => {
    if (!user) return;
    let on = true;
    void fetchGroupPins(groupId).then((p) => on && setPins(p));
    void fetchGroupReads(groupId).then((r) => on && setReads(r));
    const ch = supabase
      .channel(`group-ctx-${groupId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_pins", filter: `group_id=eq.${groupId}` }, () => { void fetchGroupPins(groupId).then((p) => on && setPins(p)); })
      .on("postgres_changes", { event: "*", schema: "public", table: "group_reads", filter: `group_id=eq.${groupId}` }, (payload) => {
        const n = payload.new as GroupRead;
        if (n?.user_id) setReads((prev) => [...prev.filter((r) => r.user_id !== n.user_id), n]);
      })
      .subscribe();
    return () => { on = false; void supabase.removeChannel(ch); };
  }, [user, groupId]);

  // tell the group we've read up to now (only if our own read receipts are on)
  useEffect(() => {
    if (!user || !ready || !messages.length || !readPrivacy().readReceipts) return;
    const t = setTimeout(() => { if (document.visibilityState === "visible") void touchGroupRead(groupId, user.id); }, 1200);
    return () => clearTimeout(t);
  }, [user, ready, messages.length, groupId]);

  // an @mention counts as seen once ~60% of its bubble has been on screen
  useEffect(() => {
    const root = mainRef.current;
    if (!root || !mentionMsgs.length) return;
    const io = new IntersectionObserver((es) => {
      const ids = es.filter((e) => e.isIntersecting).map((e) => (e.target as HTMLElement).dataset.mid!).filter(Boolean);
      if (ids.length) setSeenMentions((prev) => { const n = new Set(prev); ids.forEach((i) => n.add(i)); return n; });
    }, { root, threshold: 0.6 });
    mentionMsgs.forEach((m) => { const el = document.getElementById(`gmsg-${m.id}`); if (el) { el.dataset.mid = m.id; io.observe(el); } });
    return () => io.disconnect();
  }, [mentionMsgs]);

  useEffect(() => {
    const main = mainRef.current;
    if (!main || !unseenMentions.length) return;
    const calc = () => {
      const el = document.getElementById(`gmsg-${unseenMentions[0].id}`);
      if (!el) return;
      setJumpDir(el.getBoundingClientRect().bottom < main.getBoundingClientRect().top ? "up" : "down");
    };
    calc();
    main.addEventListener("scroll", calc, { passive: true });
    return () => main.removeEventListener("scroll", calc);
  }, [unseenMentions]);

  const mq = activeMentionQuery(draft);
  const mentionCandidates = mq === null ? [] : (group?.members ?? [])
    .filter((x) => x.status === "active" && x.user_id !== user?.id && x.name.toLowerCase().includes(mq.toLowerCase()))
    .slice(0, 5);

  const togglePin = async (m: GroupMessage) => {
    const pinnedNow = pins.some((p) => p.message_id === m.id);
    if (!pinnedNow && pins.length >= 5) { flash(hi ? "ज़्यादा से ज़्यादा 5 पिन" : "Max 5 pinned messages"); return; }
    const err = pinnedNow ? await unpinGroupMessage(groupId, m.id) : await pinGroupMessage(groupId, m.id);
    if (err) { flash(hi ? "पिन नहीं हुआ (SQL 24 चलाएँ)" : "Couldn't pin (run SQL 24)"); return; }
    setPins(await fetchGroupPins(groupId));
  };
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const e2eeState = useE2ee(user?.id);
  useEffect(() => { // keys arrived (password entered): re-open locked messages
    if (e2eeState === "ready") void fetchGroupThread(groupId, { strict: true }).then((t) => setMessages((prev) => (prev.length ? t.concat(prev.filter((x) => x.deliveryState)) : prev))).catch(() => {});
  }, [e2eeState, groupId]);
  const me = group?.members.find((m) => m.user_id === user?.id);
  const isAdmin = me?.role === "admin";
  const activeCount = group?.members.filter((m) => m.status === "active").length ?? 0;

  const transmit = async (msg: GroupMessage) => {
    const mine = user?.id ?? "";
    sendingNow.add(msg.id);
    const { data, error } = await sendGroupMessage(groupId, msg.id, msg.message_text, msg.reply_to_id, msg.attachment_path ? { path: msg.attachment_path, name: msg.attachment_name ?? "voice.webm", type: msg.attachment_type ?? "audio/webm" } : null);
    sendingNow.delete(msg.id);
    if (error) {
      if (/duplicate key|23505/i.test(String(error))) {
        removeOutbox(mine, msg.id);
        setMessages((prev) => prev.map((x) => (x.id === msg.id ? { ...x, deliveryState: undefined } : x)));
        return;
      }
      if (!msg.attachment_path && isNetworkError(error)) {
        setMessages((prev) => prev.map((x) => (x.id === msg.id ? { ...x, deliveryState: "queued" } : x)));
        return;
      }
      setOutboxFailed(mine, msg.id, true);
      setMessages((prev) => prev.map((x) => (x.id === msg.id ? { ...x, deliveryState: "failed" } : x)));
      flash((hi ? "भेज नहीं सके: " : "Couldn't send: ") + groupSealErrorText(String(error), hi));
      return;
    }
    removeOutbox(mine, msg.id);
    if (data) setMessages((prev) => prev.map((x) => (x.id === msg.id ? data : x)));
  };

  /** Uploads the file (encrypted), then sends the message that points to it. */
  const sendFile = async (file: File, name: string, type: string, caption: string) => {
    if (!user) return;
    const path = await uploadGroupFile(user.id, groupId, file);
    const msg: GroupMessage = {
      id: crypto.randomUUID(),
      group_id: groupId,
      sender_id: user.id,
      message_text: caption,
      created_at: new Date().toISOString(),
      reply_to_id: replyTo?.id ?? null,
      attachment_path: path,
      attachment_name: name,
      attachment_type: type,
      deliveryState: "sending",
    };
    setReplyTo(null);
    setMessages((prev) => [...prev, msg]);
    playSound("sent");
    void transmit(msg);
    toBottom();
  };

  const sendVoice = async (file: File) => {
    try { await sendFile(file, file.name, file.type || "audio/webm", ""); }
    catch (err) {
      flash((hi ? "वॉइस अपलोड नहीं हुआ: " : "Voice upload failed: ") + ((err as { message?: string })?.message ?? ""));
      throw err;
    }
  };

  const sendMedia = async (file: File, caption: string) => {
    setUploading(true);
    try {
      const isImg = file.type.startsWith("image/");
      const isVid = file.type.startsWith("video/");
      const upload = isImg ? await compressChatImage(file) : file;
      if (upload.size > (isVid ? 40 : 20) * 1024 * 1024) { flash(hi ? "फ़ाइल बहुत बड़ी है (वीडियो 40MB, बाकी 20MB तक)" : "File is too big (video 40MB, others 20MB)"); return; }
      if (caption.length > 4000) { flash(hi ? "संदेश बहुत लंबा है" : "Message is too long"); return; }
      await sendFile(upload, isImg ? "photo" : isVid ? "video" : file.name, upload.type || file.type || "application/octet-stream", caption && spoilerOn ? withSpoiler(caption, true) : caption);
      if (caption) setSpoilerOn(false);
      setPendingMedia(null);
    } catch (err) {
      flash((hi ? "अपलोड नहीं हुआ: " : "Upload failed: ") + ((err as { message?: string })?.message ?? ""));
    } finally {
      setUploading(false);
    }
  };

  /** Photos and videos open the preview (caption, edit) first; other files go straight out. */
  const onPickFile = (file?: File) => {
    if (!file) return;
    if (file.type.startsWith("image/") || file.type.startsWith("video/")) setPendingMedia(file);
    else void sendMedia(file, "");
  };

  const startEdit = (m: GroupMessage) => {
    savedDraft.current = draft;
    setEditing(m);
    setSpoilerOn(false);
    setReplyTo(null);
    setDraft(stripSpoiler(m.message_text));
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  };
  const cancelEdit = () => {
    setEditing(null);
    setDraft(savedDraft.current);
  };
  const submitEdit = async () => {
    const target = editing;
    if (!target) return;
    const text = draft.trim();
    if (text.length > 4000) return flash(editErrorText("too_long", hi));
    if (!text) return flash(editErrorText("empty", hi));
    const newText = withSpoiler(text, isSpoilerText(target.message_text));
    if (newText === target.message_text) return flash(editErrorText("no_change", hi));
    const oldText = target.message_text;
    setMessages((prev) => prev.map((x) => (x.id === target.id ? { ...x, message_text: newText } : x)));
    setEditing(null);
    setDraft(savedDraft.current);
    const sealed = await sealGroupText(groupId, newText);
    const err = "wire" in sealed ? await editMessage("group", target.id, sealed.wire)
      : sealed.error === "no_sql" ? await editMessage("group", target.id, newText)
      : `error:${groupSealErrorText(sealed.error, hi)}`;
    if (err) {
      setMessages((prev) => prev.map((x) => (x.id === target.id ? { ...x, message_text: oldText } : x)));
      flash(editErrorText(err, hi));
    } else {
      refreshEdits(target.id);
    }
  };

  const send = () => {
    if (editing) { void submitEdit(); return; }
    const text = draft.trim();
    if (!text || !user) return;
    if (text.length > 4000) {
      flash(hi ? "संदेश बहुत लंबा है" : "Message is too long");
      return;
    }
    const msg: GroupMessage = {
      id: crypto.randomUUID(),
      group_id: groupId,
      sender_id: user.id,
      message_text: withSpoiler(text, spoilerOn),
      created_at: new Date().toISOString(),
      reply_to_id: replyTo?.id ?? null,
      deliveryState: navigator.onLine ? "sending" : "queued",
    };
    addOutbox({ id: msg.id, userId: user.id, kind: "group", chatId: groupId, text: msg.message_text, replyTo: msg.reply_to_id ?? null, createdAt: msg.created_at });
    setSpoilerOn(false);
    setReplyTo(null);
    setMessages((prev) => [...prev, msg]);
    playSound("sent");
    setDraft("");
    void transmit(msg);
  };

  const pollDraft = editing || spoilerOn ? null : detectPollDraft(draft);

  const openPoll = (init: PollData | null) => { setPollInit(init); setPollOpen(true); };

  const sendPoll = (q: string, o: string[]) => {
    if (!user) return;
    const msg: GroupMessage = {
      id: crypto.randomUUID(),
      group_id: groupId,
      sender_id: user.id,
      message_text: buildPollText(q, o),
      created_at: new Date().toISOString(),
      reply_to_id: null,
      deliveryState: "sending",
    };
    setPollOpen(false);
    if (pollInit) setDraft(""); // the typed options became the poll
    setMessages((prev) => [...prev, msg]);
    playSound("sent");
    void transmit(msg);
    toBottom();
  };

  const sendLock = async (d: LockDraft): Promise<string> => {
    if (!user) return "";
    const id = crypto.randomUUID();
    const msg: GroupMessage = {
      id, group_id: groupId, sender_id: user.id,
      message_text: LOCK_PREFIX + JSON.stringify({ l: d.label || null, r: d.radius }),
      created_at: new Date().toISOString(), reply_to_id: null, deliveryState: "sending",
    };
    setMessages((prev) => [...prev, msg]);
    const err = await sendLockedMessage({ kind: "group", to: groupId, id, body: d.body, lat: d.lat, lng: d.lng, radius: d.radius, label: d.label, nav: d.nav });
    if (err) { setMessages((prev) => prev.filter((x) => x.id !== id)); return (hi ? "भेज नहीं सके: " : "Couldn't send: ") + err; }
    setMessages((prev) => prev.map((x) => (x.id === id ? { ...x, deliveryState: undefined } : x)));
    playSound("sent");
    return "";
  };

  const retry = (m: GroupMessage) => {
    if (m.deliveryState !== "failed") return;
    setOutboxFailed(user?.id ?? "", m.id, false);
    if (isLockText(m.message_text)) return;
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, deliveryState: "sending" } : x)));
    void transmit(m);
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!user) return;
    const mine = reactions.find((r) => r.message_id === messageId && r.user_id === user.id);
    const others = reactions.filter((r) => !(r.message_id === messageId && r.user_id === user.id));
    if (mine?.emoji === emoji) {
      setReactions(others);
      const { error } = await removeGroupReaction(messageId, user.id);
      if (error) { setReactions((prev) => [...prev, mine]); flash(hi ? "रिएक्शन नहीं हटा" : "Couldn't remove reaction"); }
    } else {
      setReactions([...others, { message_id: messageId, user_id: user.id, emoji }]);
      const { error } = await setGroupReaction(groupId, messageId, user.id, emoji);
      if (error) { setReactions(mine ? [...others, mine] : others); flash(hi ? "रिएक्शन नहीं लगा" : "Couldn't react"); }
    }
  };

  const quickReact = (id: string) => {
    const msg = byId.get(id);
    if (!user || !msg || msg.deliveryState || isLockText(msg.message_text)) return;
    const e = getQuickEmoji();
    gCancel();
    if (reactions.find((r) => r.message_id === id && r.user_id === user.id)?.emoji !== e) void toggleReaction(id, e);
    playSound("tap");
    setBurstId(id);
    setTimeout(() => setBurstId((b) => (b === id ? null : b)), 800);
  };
  const tapMsg = useTapGesture(quickReact);

  const doDeleteForMe = async () => {
    if (!actionMsg || !user) return;
    const id = actionMsg.id;
    setActionMsg(null);
    setHidden((prev) => new Set(prev).add(id));
    const { error } = await hideGroupMessage(groupId, id, user.id);
    if (error) {
      setHidden((prev) => { const n = new Set(prev); n.delete(id); return n; });
      flash(hi ? "हटा नहीं सके" : "Couldn't delete");
    }
  };

  const doDelete = async () => {
    if (!actionMsg) return;
    const id = actionMsg.id;
    setActionMsg(null);
    setMessages((prev) => prev.filter((x) => x.id !== id));
    const { error } = await deleteGroupMessage(id);
    if (error) flash(hi ? "हटा नहीं सके" : "Couldn't delete");
  };

  const doAdd = async () => {
    if (picked.size === 0) return;
    setBusy(true);
    const { error } = await addGroupMembers(groupId, [...picked.keys()]);
    setBusy(false);
    if (error) {
      flash(error);
      return;
    }
    setPicked(new Map());
    setAdding(false);
    await reloadGroup();
    flash(hi ? "सदस्य जुड़ गए" : "Members added");
  };

  const doRemove = async (uid: string) => {
    const { error } = await removeGroupMember(groupId, uid);
    if (error) {
      flash(error);
      return;
    }
    await reloadGroup();
  };

  const pickPhoto = (file: File | undefined) => {
    if (file && file.type.startsWith("image/")) setCropFile(file);
  };

  const onCropped = async (blob: Blob) => {
    if (!user) return;
    const { url, error: upErr } = await uploadAvatar(user.id, blob);
    if (upErr || !url) throw new Error(upErr || "upload");
    const { error } = await updateGroupProfile(groupId, { avatar_url: url });
    if (error) {
      removeOldAvatar(url);
      throw new Error(error);
    }
    removeOldAvatar(group?.avatar_url);
    setCropFile(null);
    await reloadGroup();
  };

  const removePhoto = async () => {
    const old = group?.avatar_url;
    const { error } = await updateGroupProfile(groupId, { avatar_url: null });
    if (error) flash(hi ? "हटा नहीं सके" : "Couldn't remove photo");
    else { removeOldAvatar(old); await reloadGroup(); }
  };

  const saveAbout = async (about: string, days: number | null, show: boolean) => {
    setBusy(true);
    const until = about && days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
    const { error } = await updateGroupProfile(groupId, { about: about || null, about_until: until, about_show: show });
    setBusy(false);
    if (error) { flash(hi ? "सेव नहीं हुआ" : "Couldn't save about"); return; }
    setEditAbout(false);
    await reloadGroup();
  };

  const aboutText = group?.about && (!group.about_until || new Date(group.about_until) > new Date()) ? group.about : "";

  const adminCount = group?.members.filter((m) => m.role === "admin" && m.status === "active").length ?? 0;
  const isCreator = !!group && group.created_by === user?.id;

  const changeRole = async (userId: string, role: "admin" | "member") => {
    const { error } = await setMemberRole(groupId, userId, role);
    if (error) flash(error.includes("at most 3") ? (hi ? `ज़्यादा से ज़्यादा ${MAX_GROUP_ADMINS} एडमिन` : `Max ${MAX_GROUP_ADMINS} admins`) : (hi ? "बदल नहीं सके" : "Couldn't change role"));
    else await reloadGroup();
  };

  const openInvite = async () => {
    setShowInfo(false);
    setConfirmReset(false);
    const t = await getGroupInviteToken(groupId);
    if (!t) { flash(hi ? "लिंक नहीं मिला (08–15 SQL चलाई?)" : "Couldn't get the link (did you run the 15 SQL?)"); return; }
    setInviteToken(t);
    setShowInvite(true);
  };

  const resetInvite = async () => {
    if (!confirmReset) { setConfirmReset(true); window.setTimeout(() => setConfirmReset(false), 4000); return; }
    const t = await resetGroupInviteToken(groupId);
    setConfirmReset(false);
    if (t) { setInviteToken(t); flash(hi ? "पुराना लिंक बंद, नया लिंक बन गया" : "Old link closed, new link created"); }
    else flash(hi ? "रीसेट नहीं हुआ" : "Couldn't reset the link");
  };

  const doRename = async () => {
    const n = nameDraft.trim();
    if (!group || !n || n === group.name) return;
    const { error } = await renameGroup(groupId, n);
    if (error) {
      flash(error);
      return;
    }
    setGroup({ ...group, name: n });
    flash(hi ? "नाम बदल गया" : "Group renamed");
  };

  const doLeave = async () => {
    if (!user) return;
    setBusy(true);
    const { error } = await removeGroupMember(groupId, user.id);
    setBusy(false);
    if (error) {
      flash(error);
      return;
    }
    void navigate({ to: "/home" });
  };

  const doDeleteGroup = async () => {
    setBusy(true);
    const { error } = await deleteGroup(groupId);
    setBusy(false);
    if (error) {
      flash(error);
      return;
    }
    void navigate({ to: "/home" });
  };

  const title = group?.name || (hi ? "ग्रुप" : "Group");

  if (ready && missing) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-8 text-center bg-background">
        <div className="text-primary"><Ic e="👥" size={40} /></div>
        <p className="text-sm text-muted-foreground">
          {hi ? "ये ग्रुप नहीं मिला, या आप अब इसके सदस्य नहीं हैं।" : "This group wasn't found, or you're no longer a member."}
        </p>
        <button onClick={() => navigate({ to: "/home" })} className="px-5 py-2.5 rounded-full text-sm font-semibold text-primary-foreground press" style={{ background: "var(--color-primary)" }}>
          {hi ? "वापस जाएँ" : "Back to chats"}
        </button>
      </div>
    );
  }

  return (
    <div
      className="relative flex flex-col overflow-hidden isolate"
      style={{ height: vvH ?? "100dvh", overflow: "clip" }}
      onScroll={(e) => { if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0; }}
    >
      <div
        aria-hidden
        className="absolute left-0 top-0 w-full pointer-events-none"
        style={{ ...wallpaper.style, height: stableH.current || "100lvh", zIndex: -1 }}
      />

      <header
        className="px-2 py-2 flex items-center gap-2 z-20 shrink-0 sticky top-0"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={() => navigate({ to: "/home" })} className="p-1.5 rounded-full hover:bg-white/10 press" aria-label="back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <button onClick={() => setShowInfo(true)} className="flex items-center gap-2 flex-1 min-w-0 text-left">
          <span
            className="rounded-full"
            style={stories.length ? { padding: 2, background: stories.some((g) => !g.allViewed) ? "var(--color-primary)" : "rgba(255,255,255,0.5)" } : undefined}
          >
            <Avatar name={title} hue={140} size={stories.length ? 34 : 38} src={group?.avatar_url} />
          </span>
          <div className="flex-1 min-w-0">
            <div className="font-semibold leading-tight truncate">{title}</div>
            <div className="text-[11px] opacity-80 truncate">
              {group ? (aboutText && group.about_show ? `📢 ${aboutText}` : `${activeCount} ${hi ? "सदस्य" : activeCount === 1 ? "member" : "members"}`) : ""}
            </div>
          </div>
        </button>
        <button onClick={() => setGamesOpen(true)} className="p-2 rounded-full hover:bg-white/10 press text-lg leading-none" aria-label="games"><Ic e="🎮" size={22} /></button>
        <div className="relative">
          <button onClick={() => setMenuOpen((v) => !v)} className="p-2 rounded-full hover:bg-white/10 press" aria-label="menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-11 w-56 rounded-xl bg-card text-foreground border border-border shadow-xl overflow-hidden anim-pop z-30">
                {!editing && (
                  <button onClick={() => { setMenuOpen(false); setSpoilerOn((v) => !v); }} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60 flex items-center gap-2.5" aria-pressed={spoilerOn}>
                    <EyeOff size={18} strokeWidth={2} className="text-primary shrink-0" />{spoilerOn ? (hi ? "स्पॉइलर बंद करें" : "Turn off spoiler") : (hi ? "स्पॉइलर संदेश" : "Spoiler message")}
                  </button>
                )}
                <button onClick={() => { setMenuOpen(false); openPoll(pollDraft); }} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60 flex items-center gap-2.5">
                  <BarChart3 size={18} strokeWidth={2} className="text-primary shrink-0" />{hi ? "पोल बनाएँ" : "Create poll"}
                </button>
                <button onClick={() => { setMenuOpen(false); setLockOpen(true); }} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60 flex items-center gap-2.5">
                  <Ic e="📍" size={18} className="text-primary shrink-0" />{hi ? "लोकेशन-लॉक संदेश" : "Location-locked message"}
                </button>
                <button onClick={() => { setMenuOpen(false); setShowInfo(true); }} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60">{hi ? "ग्रुप की जानकारी" : "Group info"}</button>
              </div>
            </>
          )}
        </div>
      </header>

      {pinnedMsgs.length > 0 && (() => {
        const pm = pinnedMsgs[pinIdx % pinnedMsgs.length];
        return (
          <PinnedStrip
            hi={hi}
            index={pinIdx % pinnedMsgs.length}
            total={pinnedMsgs.length}
            text={pm.message_text && isPollText(pm.message_text) ? pollPreview(pm.message_text) : pm.message_text && !isLockText(pm.message_text) && !isSpoilerText(pm.message_text) ? pm.message_text.replace(/\s+/g, " ") : hi ? "संदेश" : "Message"}
            onTap={() => { scrollToMsg(pm.id); setPinIdx((i) => i + 1); }}
          />
        );
      })()}

      <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto overscroll-none px-3 py-3" style={{ WebkitOverflowScrolling: "touch" }}>
        <div ref={innerRef} className="reveal-list space-y-1.5">
        {group && aboutText && group.about_show && !bannerHidden && (
          <div className="mb-2 rounded-2xl border border-border bg-card/90 px-3 py-2 text-xs flex items-start gap-2 shadow-sm anim-pop">
            <Ic e="📢" size={16} />
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-primary mb-0.5">{hi ? "एडमिन की ओर से" : "From the admins"}</div>
              <div className="whitespace-pre-wrap break-words">{aboutText}</div>
            </div>
            <button onClick={() => setBannerHidden(true)} className="text-muted-foreground px-1" aria-label="hide">✕</button>
          </div>
        )}
        {ready && messages.length === 0 && (
          <div className="text-center text-xs text-muted-foreground py-10">
            {hi ? "अभी कोई संदेश नहीं। पहला संदेश भेजें!" : "No messages yet. Say hi!"}
          </div>
        )}
        {visibleMessages.map((m, i) => {
          const fromMe = m.sender_id === user?.id;
          const prev = visibleMessages[i - 1];
          const showName = !fromMe && prev?.sender_id !== m.sender_id;
          const rx = reactions.filter((r) => r.message_id === m.id);
          return (
            <div key={m.id} id={`gmsg-${m.id}`} className={`flex flex-col rounded-xl transition-colors duration-500 ${hlId === m.id ? "bg-primary/15" : ""} ${fromMe ? "items-end" : "items-start"}`}>
              <div
                className={`relative select-none [-webkit-touch-callout:none] ${!fromMe && mentionsName(m.message_text, myName) ? "ring-2 ring-primary/50" : ""} max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${fromMe ? "rounded-br-sm" : "rounded-bl-sm"} ${Date.now() - new Date(m.created_at).getTime() < 4000 ? (fromMe ? "msg-enter msg-enter-own" : "msg-enter msg-enter-peer") : ""}`}
                style={{
                  background: fromMe ? "var(--color-bubble-out)" : "var(--color-bubble-in)",
                  color: "var(--color-foreground)",
                }}
                onPointerDown={(e) => { gStart.current = { x: e.clientX, y: e.clientY }; gCancel(); if (!m.deliveryState && !isLockText(m.message_text)) gPress.current = setTimeout(() => { gLong.current = true; tick(); setActionMsg(m); }, 420); }}
                onPointerUp={gCancel}
                onPointerLeave={gCancel}
                onPointerCancel={gCancel}
                onPointerMove={(e) => { const s0 = gStart.current; if (s0 && Math.abs(e.clientX - s0.x) + Math.abs(e.clientY - s0.y) > 12) gCancel(); }}
                onContextMenu={(e) => { e.preventDefault(); if (!m.deliveryState && !isLockText(m.message_text)) { gCancel(); setActionMsg(m); } }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("a,button,input,audio,video")) return;
                  if (gLong.current) { gLong.current = false; return; }
                  if (m.deliveryState === "failed") retry(m);
                  else if (!m.deliveryState) tapMsg(m.id);
                }}
              >
                {showName && (
                  <div className="text-xs font-semibold mb-0.5" style={{ color: `hsl(${hueFor(m.sender_id)} 65% 55%)` }}>
                    {nameOf(m.sender_id)}
                  </div>
                )}
                {m.reply_to_id && (() => {
                  const q = byId.get(m.reply_to_id);
                  return (
                    <div className="mb-1 rounded-lg border-l-4 border-primary bg-black/5 px-2 py-1 text-xs">
                      <div className="font-semibold text-primary">{q ? (q.sender_id === user?.id ? (hi ? "आप" : "You") : nameOf(q.sender_id)) : ""}</div>
                      <div className="truncate text-muted-foreground">{q ? ((safety.settings.detect_abusive_behavior && checkMessage(q.message_text, { fromMe: q.sender_id === user?.id, unknownSender: false, reportSpamLinks: false, detectAbusive: true }).hide) ? (hi ? "छुपा हुआ संदेश" : "Hidden message") : isSpoilerText(q.message_text) ? "🫥 Spoiler message" : isPollText(q.message_text) ? pollPreview(q.message_text) : q.message_text || (q.attachment_path ? attachmentLabel(q.attachment_type) : "")) : (hi ? "संदेश उपलब्ध नहीं" : "Message unavailable")}</div>
                    </div>
                  );
                })()}
                {m.attachment_path && <GroupAttachment m={m} hi={hi} keys={e2eeState} longPressed={() => { const l = gLong.current; gLong.current = false; return l; }} />}
                {answers.has(m.id) && (
                  <AnswerBadge hi={hi} onTap={() => { const qid = answers.get(m.id); if (qid) scrollToMsg(qid); }} />
                )}
                {isPollText(m.message_text) ? (
                  <PollBody
                    text={m.message_text}
                    votes={pollVotes.get(m.id) ?? []}
                    me={user?.id}
                    hi={hi}
                    onVote={(i) => { if (m.deliveryState) return; void castVote(m.id, i).then((err) => { if (err) flash(hi ? "वोट नहीं हो सका (SQL 26 चलाई?)" : "Couldn't vote (SQL 26 run?)"); }); }}
                  />
                ) : isSpoilerText(m.message_text) ? (
                  <SpoilerBlock id={m.id} hide={!fromMe} hi={hi}>
                    {(open) => (
                      <>
                        <SafeMessage id={m.id} text={stripSpoiler(m.message_text)} senderId={m.sender_id} safety={safety} hi={hi} extras={open} />
                      </>
                    )}
                  </SpoilerBlock>
                ) : isLockText(m.message_text) ? (
                  <LockedBody kind="group" id={m.id} text={m.message_text} hi={hi} />
                ) : m.message_text && (
                  <SafeMessage id={m.id} text={m.message_text} senderId={m.sender_id} safety={safety} hi={hi} />
                )}
                {burstId === m.id && <ReactBurst emoji={getQuickEmoji()} />}
                <span className="ml-2 float-right text-[10px] text-muted-foreground mt-1.5">
                  {!!edits.get(m.id)?.length && <><EditedBadge hi={hi} onOpen={() => { if (isSpoilerText(m.message_text) && !fromMe && !isSpoilerOpen(m.id)) return; setEditHist(edits.get(m.id) ?? null); }} /> · </>}
                  {m.deliveryState === "sending" || m.deliveryState === "queued"
                    ? "🕓"
                    : m.deliveryState === "failed"
                      ? <RetryPill hi={hi} onRetry={() => retry(m)} />
                      : stampOf(m.created_at)}
                </span>
              </div>
              {rx.length > 0 && (
                <button
                  onClick={() => setActionMsg(m)}
                  className="-mt-1.5 mb-1 inline-flex items-center gap-0.5 rounded-full bg-card border border-border px-1.5 py-0.5 text-xs shadow-sm anim-pop"
                >
                  {[...new Set(rx.map((r) => r.emoji))].join("")}
                  {rx.length > 1 && <span className="text-[10px] text-muted-foreground ml-0.5">{rx.length}</span>}
                </button>
              )}
              {receiptsOn && lastOwnId === m.id && (() => {
                const people = reads
                  .filter((r) => r.user_id !== user?.id && r.last_read_at >= m.created_at)
                  .map((r) => group?.members.find((x) => x.user_id === r.user_id))
                  .filter((x): x is NonNullable<typeof x> => !!x && x.status === "active")
                  .map((x) => ({ id: x.user_id, name: x.name, avatar: x.avatar, hue: hueFor(x.user_id) }));
                return <SeenBy people={people} />;
              })()}
            </div>
          );
        })}
        <div ref={bottomRef} />
        </div>
        <NewMessagesChip count={newCount} onTap={jumpToBottom} hi={hi} />
        {unseenMentions.length > 0 && <MentionJump count={unseenMentions.length} dir={jumpDir} onTap={() => scrollToMsg(unseenMentions[0].id)} />}
      </main>
      {toast && (
        <div className="text-center text-xs text-destructive pb-1 px-3">{toast}</div>
      )}

      <PollSheet open={pollOpen} initial={pollInit} onClose={() => setPollOpen(false)} onSend={sendPoll} hi={hi} />
      <LockComposeSheet open={lockOpen} onClose={() => setLockOpen(false)} onSend={sendLock} hi={hi} />
      <div className="relative px-3 pt-1 shrink-0" style={{ paddingBottom: vvH != null && stableH.current - vvH > 120 ? 2 : 12 }}>
        {editing && (
          <div className="mb-1 flex items-center gap-2 rounded-xl bg-card border border-border px-3 py-2 anim-slide-up">
            <Pencil size={16} strokeWidth={2} className="text-primary shrink-0" />
            <div className="flex-1 min-w-0 border-l-4 border-primary pl-2">
              <div className="text-xs font-semibold text-primary">{hi ? "संदेश एडिट कर रहे हैं" : "Editing message"}</div>
              <div className="text-xs truncate text-muted-foreground">{stripSpoiler(editing.message_text)}</div>
            </div>
            <button onClick={cancelEdit} className="p-1 text-muted-foreground" aria-label="cancel"><XIcon size={16} strokeWidth={2} /></button>
          </div>
        )}
        {replyTo && !editing && (
          <div className="mb-1 flex items-center gap-2 rounded-xl bg-card border border-border px-3 py-2 anim-slide-up">
            <div className="flex-1 min-w-0 border-l-4 border-primary pl-2">
              <div className="text-xs font-semibold text-primary">{replyTo.sender_id === user?.id ? (hi ? "आप" : "You") : nameOf(replyTo.sender_id)}</div>
              <div className="text-xs truncate text-muted-foreground">{isSpoilerText(replyTo.message_text) ? "🫥 Spoiler message" : isPollText(replyTo.message_text) ? pollPreview(replyTo.message_text) : replyTo.message_text || (replyTo.attachment_path ? attachmentLabel(replyTo.attachment_type) : "")}</div>
            </div>
            <button onClick={() => setReplyTo(null)} className="p-1 text-muted-foreground" aria-label="cancel">✕</button>
          </div>
        )}
        {spoilerOn && !editing && (
          <button onPointerDown={(e) => e.preventDefault()} onClick={() => setSpoilerOn(false)} className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-card border border-border px-3 py-1.5 text-xs font-semibold text-primary press">
            <EyeOff size={14} strokeWidth={2.2} />{hi ? "स्पॉइलर चालू" : "Spoiler on"}<XIcon size={14} strokeWidth={2} />
          </button>
        )}
        {pollDraft && !pollOpen && <TurnIntoPollChip hi={hi} onTap={() => openPoll(pollDraft)} />}
        {mentionCandidates.length > 0 && (
          <div className="absolute left-3 right-3 bottom-full mb-1 rounded-2xl border border-border bg-card shadow-lg overflow-hidden anim-pop z-20">
            {mentionCandidates.map((c) => (
              <button
                key={c.user_id}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => { setDraft((d) => applyMention(d, c.name)); inputRef.current?.focus({ preventScroll: true }); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-muted/60 press"
              >
                <Avatar name={c.name} hue={hueFor(c.user_id)} size={28} src={c.avatar} />
                <span className="text-sm font-medium">@{c.name}</span>
              </button>
            ))}
          </div>
        )}
        <div className="relative flex items-end gap-2">
          <div className="flex-1 flex items-center bg-card rounded-full px-4 py-2.5 shadow-sm border border-border">
            <textarea
              ref={inputRef}
              rows={1}
              enterKeyHint="send"
              value={draft}
              onChange={(e) => { setDraft(e.target.value); e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight, 96)}px`; }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); toBottom(); } }}
              placeholder={spoilerOn ? (hi ? "स्पॉइलर संदेश…" : "Spoiler message…") : (hi ? "संदेश लिखें" : "Type a message")}
              className="flex-1 min-w-0 bg-transparent outline-none text-sm resize-none max-h-24 overflow-y-auto leading-5"
            />
            {!editing && (
              <button
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="ml-2 text-muted-foreground press disabled:opacity-50"
                aria-label={hi ? "फ़ाइल भेजें" : "Attach file"}
              >
                {uploading ? <span className="block w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" /> : <Paperclip size={20} strokeWidth={1.9} />}
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
              onChange={(e) => { onPickFile(e.target.files?.[0]); e.target.value = ""; }}
            />
          </div>
          {draft.trim() ? (
            <button
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { send(); inputRef.current?.focus({ preventScroll: true }); toBottom(); }}
              className="w-11 h-11 rounded-full flex items-center justify-center text-white shadow press"
              style={{ background: "var(--color-primary)" }}
              aria-label="send"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2 21l21-9L2 3v7l15 2-15 2v7Z" /></svg>
            </button>
          ) : (
            <VoiceRecorder hi={hi} onSend={sendVoice} onError={flash} />
          )}
        </div>
      </div>

      {pendingMedia && (
        <MediaComposer
          file={pendingMedia}
          initialCaption={draft.trim()}
          hi={hi}
          onCancel={() => setPendingMedia(null)}
          onSend={async (f, c) => { setDraft(""); await sendMedia(f, c); }}
        />
      )}

      <EditHistoryModal edits={editHist} hi={hi} onClose={() => setEditHist(null)} />

      <MessageCardModal
        open={!!cardMsg}
        onClose={() => setCardMsg(null)}
        text={stripSpoiler(cardMsg?.message_text)}
        sender={cardMsg ? (cardMsg.sender_id === user?.id ? (hi ? "आप" : "You") : nameOf(cardMsg.sender_id)) : ""}
        time={cardMsg ? new Date(cardMsg.created_at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}
        mine={cardMsg?.sender_id === user?.id}
        hi={hi}
      />

      {actionMsg && createPortal(
        <div
          className="fixed inset-0 z-[70] flex flex-col items-center justify-end gap-2 px-4 pb-8 bg-black/35 anim-fade"
          onClick={() => setActionMsg(null)}
        >
          <div className="liquid-glass flex items-center gap-0.5 px-2 py-1.5 rounded-full glass-in" onClick={(e) => e.stopPropagation()}>
            {REACTION_EMOJIS.map((e, i) => {
              const active = reactions.some((r) => r.message_id === actionMsg.id && r.user_id === user?.id && r.emoji === e);
              return (
                <button
                  key={e}
                  onClick={() => { void toggleReaction(actionMsg.id, e); setActionMsg(null); }}
                  className={`text-xl rounded-full w-9 h-9 press glass-emoji ${active ? "bg-white/70" : "hover:bg-white/40"}`}
                  style={{ animationDelay: `${90 + i * 40}ms` }}
                >
                  {e}
                </button>
              );
            })}
          </div>
          <div
            className="liquid-glass w-full max-w-[16rem] rounded-3xl overflow-hidden text-slate-800 glass-in"
            style={{ animationDelay: "70ms" }}
            onClick={(e) => e.stopPropagation()}
          >
            {isAdmin && !actionMsg.deliveryState && (
              <button
                onClick={() => { void togglePin(actionMsg); setActionMsg(null); }}
                className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press border-b border-slate-900/10"
              >
                {pins.some((p) => p.message_id === actionMsg.id) ? (hi ? "पिन हटाएँ" : "Unpin") : (hi ? "फ़ैसला/प्लान के रूप में पिन करें" : "Pin as decision / plan")}
              </button>
            )}
            <button
              onClick={() => { setReplyTo(actionMsg); setActionMsg(null); }}
              className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press"
            >
              ↩ {hi ? "जवाब दें" : "Reply"}
            </button>
            {actionMsg.reply_to_id && !actionMsg.deliveryState && (() => {
              const q = byId.get(actionMsg.reply_to_id as string);
              if (!q || !(q.sender_id === user?.id || isAdmin)) return null;
              const isAns = answers.has(actionMsg.id);
              return (
                <button
                  onClick={() => {
                    const id = actionMsg.id;
                    setActionMsg(null);
                    void (isAns ? unmarkAnswer(id) : markAnswer(id, q.id)).then((err) => { if (err) flash(hi ? "जवाब मार्क नहीं हो सका (SQL 26 चलाई?)" : "Couldn't mark answer (SQL 26 run?)"); });
                  }}
                  className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press border-t border-slate-900/10"
                >
                  ✓ {isAns ? (hi ? "जवाब का निशान हटाएँ" : "Remove Answer mark") : (hi ? "जवाब मार्क करें" : "Mark as Answer")}
                </button>
              );
            })()}
            {canEditMessage(actionMsg, user?.id) && (
              <button
                onClick={() => { startEdit(actionMsg); setActionMsg(null); }}
                className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press border-t border-slate-900/10"
              >
                ✏️ {hi ? "एडिट करें" : "Edit"}
              </button>
            )}
            {!actionMsg.attachment_path && actionMsg.message_text.trim() && !isLockText(actionMsg.message_text) && !isPollText(actionMsg.message_text) && (
              <button
                onClick={() => { setCardMsg(actionMsg); setActionMsg(null); }}
                className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press border-t border-slate-900/10"
              >
                🖼️ {hi ? "कार्ड के रूप में शेयर करें" : "Share as card"}
              </button>
            )}
            <button onClick={() => void doDeleteForMe()} className="w-full px-4 py-2.5 text-[13px] text-red-600 hover:bg-white/40 press border-t border-slate-900/10">
              {hi ? "मेरे लिए हटाएँ" : "Delete for me"}
            </button>
            {actionMsg.sender_id === user?.id && (
              <button onClick={() => void doDelete()} className="w-full px-4 py-2.5 text-[13px] font-semibold text-red-600 hover:bg-white/40 press border-t border-slate-900/10">
                {hi ? "सबके लिए हटाएँ" : "Delete for everyone"}
              </button>
            )}
            <button
              onClick={() => setActionMsg(null)}
              className="w-full px-4 py-2.5 text-[13px] hover:bg-white/40 press border-t border-slate-900/10"
            >
              {hi ? "रद्द करें" : "Cancel"}
            </button>
          </div>
        </div>,
        document.body,
      )}

      {cropFile && <PhotoCropper file={cropFile} hi={hi} onCancel={() => setCropFile(null)} onDone={onCropped} />}

      {showInvite && inviteToken && group && (
        <ShareCardModal
          onClose={() => setShowInvite(false)}
          title={group.name}
          handle={hi ? `ग्रुप · ${activeCount} सदस्य` : `Group · ${activeCount} members`}
          url={`${window.location.origin}/join/${inviteToken}`}
          avatar={group.avatar_url}
          footer={hi ? "ग्रुप जॉइन करने के लिए स्कैन करें" : "Scan to join this group on kothrix"}
          hi={hi}
          fileName={`kothrix-group-${group.name.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 24)}`}
        >
          <button
            onClick={() => void resetInvite()}
            className={`w-full mt-1 py-3 rounded-2xl text-sm font-semibold press ${confirmReset ? "bg-red-500 text-white" : "bg-white/15 text-white"}`}
          >
            {confirmReset ? (hi ? "पक्का? दोबारा दबाएँ" : "Sure? Tap again to reset") : `♻️ ${hi ? "लिंक रीसेट करें" : "Reset link"}`}
          </button>
          <p className="mt-2 text-center text-[11px] text-white/70">
            {hi ? "रीसेट करने पर पुराना लिंक और पुराना QR बंद हो जाएगा। जो पहले से मेंबर हैं वे ग्रुप में रहेंगे।" : "Resetting closes the old link and old QR. People already in the group stay."}
          </p>
        </ShareCardModal>
      )}

      {showStories && user && (
        <GroupStories
          groupId={groupId}
          userId={user.id}
          groups={stories}
          hi={hi}
          isAdmin={isAdmin}
          members={group?.members ?? []}
          onChanged={() => void reloadStories()}
          onClose={() => setShowStories(false)}
        />
      )}

      {editAbout && group && (
        <GroupAboutEditor initial={aboutText} initialShow={group.about_show} hi={hi} busy={busy} onSave={(a, d, sh) => void saveAbout(a, d, sh)} onClose={() => setEditAbout(false)} />
      )}

      {user && <GameLauncher roomKey={`grp-${groupId}`} myId={user.id} myName={profile?.username ?? "Player"} open={gamesOpen} onOpenChange={setGamesOpen} hi={hi} />}

      {showGallery && group && <MediaGallery groupId={groupId} title={group.name} messages={visibleMessages} hi={hi} onClose={() => setShowGallery(false)} />}

      {showInfo && group && !adding && !confirm && (
        <Sheet onClose={() => setShowInfo(false)}>
          <div className="overflow-y-auto">
            <div className="flex flex-col items-center px-5 pt-5">
              <div className="relative">
                <Avatar name={group.name} hue={140} size={88} src={group.avatar_url} />
                {isAdmin && (
                  <label
                    className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full flex items-center justify-center text-primary-foreground shadow press cursor-pointer"
                    style={{ background: "var(--color-primary)" }}
                    aria-label="change group photo"
                  >
                    📷
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                )}
              </div>
              {isAdmin && group.avatar_url && (
                <button onClick={() => void removePhoto()} className="mt-2 text-xs text-destructive hover:underline">
                  {hi ? "फ़ोटो हटाएँ" : "Remove photo"}
                </button>
              )}
              {isAdmin ? (
                <div className="mt-3 w-full flex gap-2">
                  <input
                    value={nameDraft}
                    maxLength={60}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="flex-1 bg-muted rounded-full px-4 py-2 text-sm outline-none text-center font-semibold"
                  />
                  {nameDraft.trim() && nameDraft.trim() !== group.name && (
                    <button onClick={() => void doRename()} className="px-4 rounded-full text-sm font-semibold text-primary-foreground press" style={{ background: "var(--color-primary)" }}>
                      {hi ? "सेव" : "Save"}
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-3 text-lg font-semibold">{group.name}</div>
              )}
              <div className="text-xs text-muted-foreground mt-1">
                {activeCount} {hi ? "सदस्य" : activeCount === 1 ? "member" : "members"} · {hi ? "एडमिन" : "Admins"} {adminCount}/{MAX_GROUP_ADMINS}
              </div>
            </div>

            {(aboutText || isAdmin) && (
              <div className="px-5 pt-4">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{hi ? "ग्रुप के बारे में" : "About"}</div>
                  {isAdmin && (
                    <button onClick={() => setEditAbout(true)} className="text-xs font-semibold text-primary press">
                      {aboutText ? (hi ? "बदलें" : "Edit") : (hi ? "जोड़ें" : "Add")}
                    </button>
                  )}
                </div>
                <div className="text-sm mt-1 whitespace-pre-wrap break-words">
                  {aboutText || <span className="text-muted-foreground">{hi ? "अभी कुछ नहीं लिखा" : "Nothing added yet"}</span>}
                </div>
              </div>
            )}

            {isAdmin && (
              <button onClick={() => setAdding(true)} className="w-full flex items-center gap-3 px-5 py-3 mt-3 hover:bg-muted/40 press text-left">
                <span className="w-10 h-10 rounded-full flex items-center justify-center text-primary-foreground text-xl" style={{ background: "var(--color-primary)" }}>+</span>
                <span className="font-medium">{hi ? "सदस्य जोड़ें" : "Add members"}</span>
              </button>
            )}

            <div className="px-5 pt-3">
              {isAdmin && (
                <button
                  onClick={() => void openInvite()}
                  className="w-full flex items-center justify-between rounded-xl bg-muted px-4 py-3 text-sm font-medium press mb-2"
                >
                  <span className="inline-flex items-center gap-2"><Ic e="🔗" /> {hi ? "इन्वाइट लिंक और QR कार्ड" : "Invite link & QR card"}</span>
                  <span className="text-muted-foreground">›</span>
                </button>
              )}
              <button
                onClick={() => { setShowInfo(false); setShowStories(true); }}
                className="w-full flex items-center justify-between rounded-xl bg-muted px-4 py-3 text-sm font-medium press mb-2"
              >
                <span>⭕ {hi ? "ग्रुप स्टोरी" : "Group story"}{stories.length ? ` (${stories.reduce((n, g) => n + g.items.length, 0)})` : ""}</span>
                <span className="text-muted-foreground">›</span>
              </button>
              <button
                onClick={() => { setShowInfo(false); setShowGallery(true); }}
                className="w-full flex items-center justify-between rounded-xl bg-muted px-4 py-3 text-sm font-medium press"
              >
                <span className="inline-flex items-center gap-2"><Ic e="🖼️" /> {hi ? "मीडिया, लिंक" : "Media & links"}</span>
                <span className="text-muted-foreground">›</span>
              </button>
            </div>

            <div className="mt-1">
              {group.members.map((m) => (
                <div key={m.user_id} className="flex items-center gap-3 px-5 py-2.5">
                  <button
                    type="button"
                    disabled={m.user_id === user?.id || m.status !== "active"}
                    onClick={() => { setShowInfo(false); void navigate({ to: "/chat/$id", params: { id: m.user_id } }); }}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left press"
                  >
                  <Avatar name={m.name} hue={hueFor(m.user_id)} size={40} src={m.avatar} />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{m.user_id === user?.id ? (hi ? "आप" : "You") : m.name}</div>
                    {m.role === "admin" && (
                      <div className="text-[11px] text-primary font-semibold">
                        {m.user_id === group.created_by ? (hi ? "एडमिन · ग्रुप बनाने वाले" : "Admin · Creator") : (hi ? "एडमिन" : "Admin")}
                      </div>
                    )}
                    {m.status === "invited" && <div className="text-[11px] text-muted-foreground">{hi ? "निमंत्रण भेजा, जवाब का इंतज़ार" : "Invite sent, waiting to accept"}</div>}
                  </div>
                  </button>
                  {isAdmin && m.status === "active" && m.user_id !== user?.id && m.role === "member" && adminCount < MAX_GROUP_ADMINS && (
                    <button onClick={() => void changeRole(m.user_id, "admin")} className="text-xs px-3 py-1.5 rounded-full border border-primary text-primary press mr-1.5">
                      {hi ? "एडमिन बनाएँ" : "Make admin"}
                    </button>
                  )}
                  {isCreator && m.role === "admin" && m.user_id !== group.created_by && (
                    <button onClick={() => void changeRole(m.user_id, "member")} className="text-xs px-3 py-1.5 rounded-full border border-border press mr-1.5">
                      {hi ? "एडमिन हटाएँ" : "Remove admin"}
                    </button>
                  )}
                  {isAdmin && m.user_id !== user?.id && m.user_id !== group.created_by && (
                    <button onClick={() => void doRemove(m.user_id)} className="text-xs px-3 py-1.5 rounded-full border border-destructive text-destructive press">
                      {m.status === "invited" ? (hi ? "रद्द करें" : "Cancel") : (hi ? "हटाएँ" : "Remove")}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-border mt-2">
              <button onClick={() => setConfirm("leave")} className="w-full px-5 py-4 text-sm text-destructive hover:bg-muted/40 text-left">
                {hi ? "ग्रुप छोड़ें" : "Leave group"}
              </button>
              {isAdmin && (
                <button onClick={() => setConfirm("delete")} className="w-full px-5 py-4 text-sm text-destructive hover:bg-muted/40 text-left border-t border-border">
                  {hi ? "ग्रुप डिलीट करें (सबके लिए)" : "Delete group (for everyone)"}
                </button>
              )}
            </div>
          </div>
        </Sheet>
      )}

      {showInfo && adding && (
        <Sheet onClose={() => { setAdding(false); setPicked(new Map()); }}>
          <div className="px-4 py-3 font-semibold border-b border-border">{hi ? "सदस्य जोड़ें" : "Add members"}</div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <MemberPicker
              hi={hi}
              selected={picked}
              excludeIds={group?.members.map((m) => m.user_id) ?? []}
              onToggle={(p) => {
                if (!picked.has(p.id) && (group?.members.length ?? 0) + picked.size >= MAX_GROUP_MEMBERS) {
                  flash(hi ? `ग्रुप में अधिकतम ${MAX_GROUP_MEMBERS} सदस्य` : `Max ${MAX_GROUP_MEMBERS} members per group`);
                  return;
                }
                setPicked((prev) => {
                  const next = new Map(prev);
                  if (next.has(p.id)) next.delete(p.id);
                  else next.set(p.id, p);
                  return next;
                });
              }}
            />
          </div>
          <div className="p-3 border-t border-border flex gap-2">
            <button onClick={() => { setAdding(false); setPicked(new Map()); }} className="flex-1 py-2.5 rounded-full text-sm border border-border press">
              {hi ? "रद्द करें" : "Cancel"}
            </button>
            <button
              onClick={() => void doAdd()}
              disabled={busy || picked.size === 0}
              className="flex-1 py-2.5 rounded-full text-sm font-semibold text-primary-foreground press disabled:opacity-50"
              style={{ background: "var(--color-primary)" }}
            >
              {hi ? "जोड़ें" : "Add"} {picked.size > 0 ? `(${picked.size})` : ""}
            </button>
          </div>
        </Sheet>
      )}

      {showInfo && confirm && (
        <Sheet onClose={() => setConfirm(null)}>
          <div className="px-5 py-5 text-sm">
            {confirm === "leave"
              ? (hi ? "क्या आप इस ग्रुप को छोड़ना चाहते हैं?" : "Leave this group? You won't see its messages anymore.")
              : (hi ? "ग्रुप सबके लिए डिलीट हो जाएगा। पक्का?" : "This deletes the group and all its messages for everyone. Sure?")}
          </div>
          <div className="p-3 border-t border-border flex gap-2">
            <button onClick={() => setConfirm(null)} className="flex-1 py-2.5 rounded-full text-sm border border-border press">
              {hi ? "रद्द करें" : "Cancel"}
            </button>
            <button
              disabled={busy}
              onClick={() => void (confirm === "leave" ? doLeave() : doDeleteGroup())}
              className="flex-1 py-2.5 rounded-full text-sm font-semibold bg-destructive text-destructive-foreground press disabled:opacity-60"
            >
              {confirm === "leave" ? (hi ? "छोड़ें" : "Leave") : (hi ? "डिलीट करें" : "Delete")}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
