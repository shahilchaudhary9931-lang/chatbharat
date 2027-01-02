import { NewMessagesChip, RetryPill } from "@/components/chat-extras/Reliability";
import { SafeMessage, type SafetyContext } from "@/components/safety/SafeMessage";
import { Clock } from "lucide-react";
import { addOutbox, isNetworkError, outboxFor, removeOutbox, sendingNow, setOutboxFailed, OUTBOX_FAILED, OUTBOX_SENT } from "@/lib/outbox";
import { useContactIds } from "@/lib/contacts";
import { useFlaggedAccount } from "@/lib/flagged";
import { useSafetySettings } from "@/lib/safety-settings";
import { checkMessage } from "@/lib/safetyFilters";
import { ContextCard } from "@/components/ContextCard";
import { useOnline } from "@/lib/use-online";
import { useStickyBottom } from "@/lib/use-sticky-bottom";
import { ReactBurst } from "@/components/chat-extras/MessageExtras";
import { getDraftText, setDraftText } from "@/lib/drafts";
import { getQuickEmoji, useTapGesture } from "@/lib/use-tap-gesture";
import { Ic } from "@/components/AppIcon";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { playSound } from "@/lib/ui-sound";
import { LockedBody, LockComposeSheet, type LockDraft } from "@/components/LockedMessage";
import { LOCK_PREFIX, isLockText, sendLockedMessage } from "@/lib/location-lock";
import { useAuth } from "@/lib/auth";
import { Avatar } from "@/components/Avatar";
import { Ticks } from "@/components/Ticks";
import {
  fetchThread,
  fetchProfilesByIds,
  sendDbMessage,
  uploadAttachment,
  attachmentUrl,
  markThreadRead,
  hideMessageForMe,
  clearChatForMe,
  deleteForEveryone,
  isBlockedByMe,
  blockUser,
  unblockUser,
  reportUser,
  previewOf,
  type DbMessage,
} from "@/lib/chat-db";
import { mergeThread, cachedThread, cacheRows, cachedConversations } from "@/lib/chat-db";
import { readCache, writeCache } from "@/lib/offline-cache";
import { fetchReactions, setReaction, removeReaction, type Reaction, fetchPins, pinMessage, unpinMessage, type Pin } from "@/lib/chat-db";
const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
import { useI18n } from "@/lib/i18n";
import { MediaGallery } from "@/components/MediaGallery";
import { purgeExpiredMessages } from "@/lib/privacy-sync";
import { GameLauncher } from "@/components/games/GameLauncher";
import { getChatProfile } from "@/lib/profile-lookup.functions";
import { useContactNames } from "@/lib/contact-names";
import { notifyNewMessage } from "@/lib/push.functions";
import { useIsOnline } from "@/lib/presence";
import { readPrivacy } from "@/lib/privacy-store";
import { useChatWallpaper } from "@/lib/chat-wallpaper";
import { WallpaperPicker } from "@/components/WallpaperPicker";
import { useCall } from "@/lib/call";
import { stampOf } from "@/lib/stamp";
import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { VoicePlayer, VoiceRecorder } from "@/components/VoiceNote";
import { Button } from "@/components/ui/button";
import { MessageCardModal } from "@/components/MessageCardModal";
import { SpoilerBlock } from "@/components/chat-extras/Spoiler";
import { isSpoilerOpen, isSpoilerText, stripSpoiler, withSpoiler } from "@/lib/spoiler";
import { EyeOff, Pencil, X as XIcon } from "lucide-react";
import { EchoPill } from "@/components/chat-extras/EchoPill";
import { useEchoPresence } from "@/lib/use-echo-presence";
import { OnceBody, OnceIcon } from "@/components/ViewOnce";
import { MediaComposer } from "@/components/media/MediaComposer";
import { MediaViewer } from "@/components/media/MediaViewer";
import { isOnceText, ONCE_PREFIX, sendViewOnce, type OnceType } from "@/lib/view-once";
import { EditedBadge, EditHistoryModal } from "@/components/chat-extras/EditHistory";
import { canEditMessage, editErrorText, editMessage, useMessageEdits, type MsgEdit } from "@/lib/message-edits";
import { tick } from "@/lib/feedback";
import { canEncryptTo, getE2eeStatus, decryptMessage, encryptDm, isE2eePath, E2EE_MAX_PLAIN, peerKeyChanged, acceptPeerKey, useE2ee } from "@/lib/e2ee";
import { compressChatImage } from "@/lib/image-compression";

type ChatMessage = DbMessage & { deliveryState?: "sending" | "queued" | "failed" };

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function lastSeenText(iso: string | null, hi: boolean) {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  const t = timeOf(iso);
  if (hi) return today ? `आखिरी बार आज ${t} बजे देखा` : `आखिरी बार ${d.toLocaleDateString()} ${t} देखा`;
  return today ? `last seen today at ${t}` : `last seen ${d.toLocaleDateString()} at ${t}`;
}

function Attachment({ m }: { m: DbMessage }) {
  const [url, setUrl] = useState<string | null>(null);
  const [viewer, setViewer] = useState(false);
  const { lang } = useI18n();
  const { user: me } = useAuth();
  const e2eeSt = useE2ee(me?.id);
  const peer = m.sender_id === me?.id ? m.receiver_id : m.sender_id;
  useEffect(() => {
    if (m.attachment_path) void attachmentUrl(m.attachment_path, peer).then(setUrl);
  }, [m.attachment_path, peer, e2eeSt]);
  if (!m.attachment_path) return null;
  if (m.attachment_type?.startsWith("audio/")) return <VoicePlayer src={url} />;
  if (m.attachment_type?.startsWith("image/")) {
    return url ? (
      <>
        <button type="button" onClick={(e) => { e.stopPropagation(); setViewer(true); }} className="block mb-1 w-full">
          <img src={url} alt={m.attachment_name ?? "photo"} className="rounded-xl max-h-72 w-full object-cover" />
        </button>
        {viewer && <MediaViewer kind="image" src={url} name={m.attachment_name} hi={lang === "hi"} onClose={() => setViewer(false)} />}
      </>
    ) : (
      <div className="w-56 h-40 rounded-xl bg-muted animate-pulse mb-1" />
    );
  }
  if (m.attachment_type?.startsWith("video/")) {
    return url ? (
      <>
        <button type="button" onClick={(e) => { e.stopPropagation(); setViewer(true); }} className="relative block mb-1 w-full">
          <video src={url} preload="metadata" muted playsInline className="rounded-xl max-h-72 w-full object-cover bg-black" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="w-14 h-14 rounded-full bg-black/55 flex items-center justify-center text-white text-2xl pl-1">▶</span>
          </span>
        </button>
        {viewer && <MediaViewer kind="video" src={url} name={m.attachment_name} hi={lang === "hi"} onClose={() => setViewer(false)} />}
      </>
    ) : (
      <div className="w-56 h-40 rounded-xl bg-muted animate-pulse mb-1" />
    );
  }
  return (
    <a
      href={url ?? undefined}
      target="_blank"
      rel="noreferrer"
      download={m.attachment_name ?? undefined}
      className="flex items-center gap-2 rounded-xl bg-muted/70 px-3 py-2 mb-1 min-w-48"
    >
      <span className="text-2xl">{m.attachment_type === "application/pdf" ? "📕" : "📄"}</span>
      <span className="text-xs font-medium truncate flex-1">{m.attachment_name}</span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14" /></svg>
    </a>
  );
}

type RowProps = {
  m: ChatMessage;
  fromMe: boolean;
  quoted?: DbMessage;
  quotedMine: boolean;
  shownName: string;
  highlighted: boolean;
  pinned: boolean;
  rxEmoji: string;
  rxCount: number;
  receipts: boolean;
  animate: boolean;
  L: Record<string, string>;
  onPress: (m: DbMessage) => void;
  onCancel: () => void;
  onActions: (m: DbMessage) => void;
  onRetry: (m: ChatMessage) => void;
  onTap: (m: DbMessage) => void;
  burst: string | null;
  edits?: MsgEdit[];
  onShowEdits: (e: MsgEdit[]) => void;
  hi: boolean;
  safety: SafetyContext;
};

// One chat bubble. Memoised so typing in the composer doesn't re-render every message.
const MessageRow = memo(function MessageRow({
  m, fromMe, quoted, quotedMine, shownName, highlighted, pinned, rxEmoji, rxCount, receipts, animate, L,
  onPress, onCancel, onActions, onRetry, onTap, burst, edits, onShowEdits, hi, safety,
}: RowProps) {
  return (
    <div id={`msg-${m.id}`} className={`flex rounded-xl transition-colors duration-500 ${highlighted ? "bg-primary/15" : ""} ${fromMe ? "justify-end" : "justify-start"}`}>
      <div
        className={`relative max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-sm ${animate ? (fromMe ? "msg-enter msg-enter-own" : "msg-enter msg-enter-peer") : ""} select-none ${fromMe ? "rounded-br-sm" : "rounded-bl-sm"}`}
        style={{
          background: fromMe ? "var(--color-bubble-out)" : "var(--color-bubble-in)",
          color: "var(--color-foreground)",
        }}
        onPointerDown={() => !m.deleted_for_everyone && onPress(m)}
        onPointerUp={onCancel}
        onPointerLeave={onCancel}
        onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,audio,video") && !m.deleted_for_everyone) onTap(m); }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!m.deleted_for_everyone) onActions(m);
        }}
      >
        {m.deleted_for_everyone ? (
          <span className="italic text-muted-foreground">{L.deleted}</span>
        ) : (
          <>
            {quoted && (
              <div className="mb-1 rounded-lg bg-black/5 border-l-4 border-primary px-2 py-1 text-xs">
                <div className="font-semibold text-primary">{quotedMine ? L.you : shownName}</div>
                <div className="truncate text-muted-foreground">{(safety.settings.detect_abusive_behavior && checkMessage(quoted.message_text, { fromMe: quotedMine, unknownSender: false, reportSpamLinks: false, detectAbusive: true }).hide) ? (hi ? "छुपा हुआ संदेश" : "Hidden message") : previewOf(quoted)}</div>
              </div>
            )}
            {isOnceText(m.message_text) ? (
              <OnceBody id={m.id} text={m.message_text} fromMe={fromMe} hi={hi} senderId={m.sender_id} />
            ) : isSpoilerText(m.message_text) ? (
              <SpoilerBlock id={m.id} hide={!fromMe} hi={hi}>
                {(open) => (
                  <>
                    <Attachment m={m} />
                    {stripSpoiler(m.message_text) && (
                      <>
                        <SafeMessage id={m.id} text={stripSpoiler(m.message_text)} senderId={m.sender_id} safety={safety} hi={hi} extras={open} />
                      </>
                    )}
                  </>
                )}
              </SpoilerBlock>
            ) : (
              <>
                <Attachment m={m} />
                {isLockText(m.message_text)
                  ? <LockedBody kind="dm" id={m.id} text={m.message_text} hi={hi} />
                  : m.message_text && <SafeMessage id={m.id} text={m.message_text} senderId={m.sender_id} safety={safety} hi={hi} />}
              </>
            )}
          </>
        )}
        <span className="ml-2 inline-flex items-center gap-1 align-bottom text-[10px] text-muted-foreground">
          {pinned && !m.deleted_for_everyone && <span aria-label="pinned"><Ic e="📌" size={12} /></span>}
          {!!edits?.length && !m.deleted_for_everyone && <><EditedBadge hi={hi} onOpen={() => { if (isSpoilerText(m.message_text) && !fromMe && !isSpoilerOpen(m.id)) return; onShowEdits(edits); }} /><span aria-hidden>·</span></>}
          {stampOf(m.created_at)}
        {fromMe && !m.deleted_for_everyone && (m.deliveryState === "sending" || m.deliveryState === "queued"
          ? <Clock size={12} aria-label={hi ? "भेजना बाकी" : "Pending"} />
          : m.deliveryState !== "failed" && <Ticks status={m.read_at && receipts ? "seen" : "delivered"} />)}
        {m.deliveryState === "failed" && (
          <span className="ml-1 inline-flex items-center gap-1 align-bottom">
            <span className="text-[10px] text-destructive">{L.failed}</span>
            <RetryPill hi={hi} onRetry={() => onRetry(m)} />
          </span>
        )}
        </span>
        {burst === m.id && <ReactBurst emoji={getQuickEmoji()} />}
        {!m.deleted_for_everyone && rxCount > 0 && (
          <div className={`-mb-4 mt-1 flex ${fromMe ? "justify-end" : "justify-start"}`}>
            <button
              onClick={() => onActions(m)}
              className="inline-flex items-center gap-0.5 rounded-full bg-card border border-border px-1.5 py-0.5 text-xs shadow-sm anim-pop"
            >
              {rxEmoji}
              {rxCount > 1 && <span className="text-[10px] text-muted-foreground ml-0.5">{rxCount}</span>}
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

export function RealChat({ peerId }: { peerId: string }) {
  const { user, loading, profile } = useAuth();
  const [gamesOpen, setGamesOpen] = useState(false);
  const { lang } = useI18n();
  const hi = lang === "hi";
  const navigate = useNavigate();
  const fetchChatProfile = useServerFn(getChatProfile);
  const pushNewMessage = useServerFn(notifyNewMessage);
  const e2eeState = useE2ee(user?.id);
  useEffect(() => { if (e2eeState === "ready") refetchRef.current(); }, [e2eeState]); // keys arrived: re-open locked messages
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const { settings: safetySettings } = useSafetySettings(user?.id);
  const contacts = useContactIds(user?.id);
  // stable callbacks for the memoised message rows; filled in below, where the handlers exist
  const safetyActions = useRef({ report: () => {}, block: () => {} });
  const safety = useMemo<SafetyContext>(() => ({
    myId: user?.id ?? "", contacts, settings: safetySettings,
    onReport: () => safetyActions.current.report(), onBlock: () => safetyActions.current.block(),
  }), [user?.id, contacts, safetySettings]);
  const flagged = useFlaggedAccount(peerId);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [showGallery, setShowGallery] = useState(false);
  const [pins, setPins] = useState<Pin[]>([]);
  const [pinsOpen, setPinsOpen] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [peerName, setPeerName] = useState("Chat");
  const [peerAvatar, setPeerAvatar] = useState<string | null>(null);
  const [peerAbout, setPeerAbout] = useState<string | null>(null);
  const [peerLastSeen, setPeerLastSeen] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => getDraftText(`dm:${peerId}`));
  useEffect(() => { setDraftText(`dm:${peerId}`, draft); }, [draft, peerId]);
  const [burstId, setBurstId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [actionMsg, setActionMsg] = useState<DbMessage | null>(null);
  const [cardMsg, setCardMsg] = useState<DbMessage | null>(null);
  const [onceOn, setOnceOn] = useState(false);
  const [pendingMedia, setPendingMedia] = useState<File | null>(null);
  const [editing, setEditing] = useState<DbMessage | null>(null);
  const [editHist, setEditHist] = useState<MsgEdit[] | null>(null);
  const savedDraft = useRef("");
  const { edits, refresh: refreshEdits } = useMessageEdits("dm", peerId, messages.map((x) => x.id), ready && !!user);
  const [replyTo, setReplyTo] = useState<DbMessage | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const echo = useEchoPresence({ me: user?.id, peerId, enabled: ready && !blocked, activityKey: messages[messages.length - 1]?.id });
  const [menuOpen, setMenuOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [askBlock, setAskBlock] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  // Keep the chat pinned to the visible area so the header never scrolls away when the keyboard opens.
  const [vv, setVv] = useState<{ h: number; top: number } | null>(null);
  const stableH = useRef(0);
  useEffect(() => {
    const v = window.visualViewport;
    const update = () => {
      stableH.current = Math.max(stableH.current, window.innerHeight, v?.height ?? 0);
      if (v) setVv({ h: v.height, top: v.offsetTop });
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
  const { displayName, setContactName: saveContactName } = useContactNames();
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const scrollerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { // the message box is a textarea (no password / card / address bar above the keyboard); it grows with the text
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [draft]);
  useOverscrollStretch(scrollerRef, { kids: true }); // same soft stretch as the settings pages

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
  const fileRef = useRef<HTMLInputElement>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingChannel = useRef<RealtimeChannel | null>(null);
  const typingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);
  const online = useIsOnline(peerId);
  const [presenceHidden, setPresenceHidden] = useState(false);
  useEffect(() => { setPresenceHidden(false); }, [peerId]);

  const L = useMemo(
    () => ({
      placeholder: hi ? "संदेश लिखें" : "Type a message",
      empty: hi ? "अभी कोई संदेश नहीं" : "No messages yet — say hello 👋",
      online: hi ? "ऑनलाइन" : "online",
      typing: hi ? "टाइप कर रहे हैं…" : "typing…",
      reply: hi ? "जवाब दें" : "Reply",
      delMe: hi ? "मेरे लिए हटाएँ" : "Delete for me",
      delAll: hi ? "सबके लिए हटाएँ" : "Delete for everyone",
      deleted: hi ? "🚫 यह संदेश हटा दिया गया" : "🚫 This message was deleted",
      cancel: hi ? "रद्द करें" : "Cancel",
      rename: hi ? "नाम बदलें" : "Edit contact name",
      renameHint: hi ? "यह नाम सिर्फ़ आपको दिखेगा" : "This name is only visible to you",
      save: hi ? "सहेजें" : "Save",
      you: hi ? "आप" : "You",
      block: hi ? "ब्लॉक करें" : "Block",
      unblock: hi ? "अनब्लॉक करें" : "Unblock",
      report: hi ? "रिपोर्ट करें" : "Report",
      info: hi ? "संपर्क जानकारी" : "Contact info",
      about: hi ? "अबाउट" : "About",
      blockedBar: hi ? "आपने इस संपर्क को ब्लॉक किया है" : "You blocked this contact",
      reportTitle: hi ? "रिपोर्ट का कारण चुनें" : "Why are you reporting?",
      reported: hi ? "रिपोर्ट भेज दी गई" : "Report sent",
      cantSend: hi ? "संदेश नहीं भेजा जा सका" : "Message couldn't be sent",
      tooBig: hi ? "फ़ाइल 20MB से छोटी होनी चाहिए" : "File must be under 20MB",
      attach: hi ? "फ़ाइल भेजें" : "Attach file",
      failed: hi ? "भेजा नहीं जा सका" : "Not sent",
      retry: hi ? "फिर से भेजें" : "Retry",
    }),
    [hi],
  );

  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 2200);
  };

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate({ to: "/login" });
      return;
    }
    let active = true;
    // show the last known messages immediately (also works offline); fresh ones replace them below
    // messages still waiting in the outbox stay visible after closing and reopening
    const withQueued = (list: ChatMessage[]): ChatMessage[] => {
      const waiting: ChatMessage[] = outboxFor(user.id, "dm", peerId)
        .filter((q) => !list.some((m) => m.id === q.id))
        .map((q) => ({
          id: q.id, sender_id: user.id, receiver_id: peerId, message_text: q.text, created_at: q.createdAt, reply_to_id: q.replyTo,
          attachment_path: null, attachment_name: null, attachment_type: null, read_at: null, deleted_for_everyone: false,
          deliveryState: q.failed ? "failed" : "queued",
        }));
      return waiting.length ? [...list, ...waiting].sort((a, b) => a.created_at.localeCompare(b.created_at)) : list;
    };
    void cachedThread(user.id, peerId).then((t) => {
      if (!active || (!t.length && !withQueued([]).length)) return;
      setMessages((prev) => withQueued(prev.length ? prev : t));
      setReady(true);
    });
    const known = cachedConversations(user.id)?.find((c) => c.peerId === peerId);
    if (known) { setPeerName(known.peerName); setPeerAvatar(known.peerAvatar); }
    const mark = (state: "failed" | undefined) => (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail.id;
      setMessages((prev) => prev.map((x) => (x.id === id ? { ...x, deliveryState: state } : x)));
    };
    const onSent = mark(undefined);
    const onRefused = mark("failed");
    window.addEventListener(OUTBOX_SENT, onSent);
    window.addEventListener(OUTBOX_FAILED, onRefused);
    (async () => {
      const [prof, thread, isBlocked] = await Promise.all([
        fetchChatProfile({ data: { profileId: peerId } }).catch(async () => {
          const p = (await fetchProfilesByIds([peerId])).get(peerId);
          return p ? { ...p, about: null, last_seen: null } : null;
        }),
        fetchThread(user.id, peerId).catch(() => [] as DbMessage[]),
        isBlockedByMe(peerId).catch(() => false),
      ]);
      if (!active) return;
      if (prof) writeCache(user.id, `prof:${peerId}`, prof);
      const shownProf = prof ?? readCache<{ username?: string | null; avatar_url?: string | null; about?: string | null; last_seen?: string | null }>(user.id, `prof:${peerId}`);
      setPeerName(shownProf?.username || known?.peerName || "Chat");
      setPeerAvatar(shownProf?.avatar_url ?? known?.peerAvatar ?? null);
      setPeerAbout(shownProf?.about ?? null);
      setPeerLastSeen(shownProf?.last_seen ?? null);
      setPresenceHidden(!!(prof as { presenceHidden?: boolean } | null)?.presenceHidden);
      setBlocked(isBlocked);
      setMessages((prev) => withQueued(mergeThread(prev, thread as ChatMessage[])));
      fetchReactions(thread.map((m) => m.id)).then((r) => active && setReactions(r));
      fetchPins(thread.map((m) => m.id)).then((p) => active && setPins(p));
      setReady(true);
      void markThreadRead(user.id, peerId);
    })();

    const refetch = () => {
      void fetchThread(user.id, peerId, { strict: true })
        .then((t) => { if (active) setMessages((prev) => mergeThread(prev, t as ChatMessage[])); })
        .catch(() => {});
    };
    refetchRef.current = refetch;

    const inThread = (m: DbMessage) =>
      (m.sender_id === user.id && m.receiver_id === peerId) || (m.sender_id === peerId && m.receiver_id === user.id);

    let subscribedOnce = false;
    const channel = supabase
      .channel(`messages-${peerId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
        const raw = payload.new as DbMessage;
        if (!inThread(raw)) return;
        cacheRows(user.id, peerId, [raw]);
        const m = raw;
        void decryptMessage(user.id, raw).then((dm) => {
          if (!active) return;
          setMessages((prev) => (prev.some((x) => x.id === dm.id) ? prev.map((x) => x.id === dm.id ? { ...dm, deliveryState: x.deliveryState === "sending" ? x.deliveryState : undefined } as ChatMessage : x) : [...prev, dm]));
        });
        if (m.sender_id === peerId) {
          playSound("received");
          setPeerTyping(false);
          if (document.visibilityState === "visible") void markThreadRead(user.id, peerId);
        }
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, (payload) => {
        const raw = payload.new as DbMessage;
        if (!inThread(raw)) return;
        void decryptMessage(user.id, raw).then((m) => {
          if (!active) return;
          setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
        });
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, (payload) => {
        const old = payload.old as { id?: string };
        if (old?.id) setMessages((prev) => prev.filter((x) => x.id !== old.id));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_pins" }, (payload) => {
        const samePin = (p: Pin, id?: string, by?: string) => p.message_id === id && p.pinned_by === by;
        if (payload.eventType === "DELETE") {
          const o = payload.old as Partial<Pin>;
          setPins((prev) => prev.filter((p) => !samePin(p, o.message_id, o.pinned_by)));
        } else {
          const n = payload.new as Pin;
          setPins((prev) => (prev.some((p) => samePin(p, n.message_id, n.pinned_by)) ? prev : [...prev, n]));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, (payload) => {
        const n = payload.new as Partial<Reaction>;
        const o = payload.old as Partial<Reaction>;
        setReactions((prev) => {
          let next = prev;
          if (o?.message_id && o.user_id) next = next.filter((r) => !(r.message_id === o.message_id && r.user_id === o.user_id));
          if (payload.eventType !== "DELETE" && n?.message_id && n.user_id && n.emoji) {
            next = next.filter((r) => !(r.message_id === n.message_id && r.user_id === n.user_id));
            next = [...next, n as Reaction];
          }
          return next;
        });
      })
      .subscribe((status) => {
        // a re-subscribe after a dropped connection: whatever arrived in the gap is fetched now
        if (status === "SUBSCRIBED") { if (subscribedOnce) refetch(); subscribedOnce = true; }
      });

    // Typing indicator over a broadcast channel shared by both participants.
    const room = [user.id, peerId].sort().join("_");
    const tc = supabase
      .channel(`typing-${room}`)
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.from !== peerId) return;
        if (!readPrivacy().typingIndicator) return;
        setPeerTyping(true);
        if (typingTimeout.current) clearTimeout(typingTimeout.current);
        typingTimeout.current = setTimeout(() => setPeerTyping(false), 3000);
      })
      .subscribe();
    typingChannel.current = tc;

    void purgeExpiredMessages();
    const purgeIv = setInterval(() => { void purgeExpiredMessages(); }, 60000);

    const onVis = () => {
      if (document.visibilityState === "visible") { refetch(); void markThreadRead(user.id, peerId); }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      active = false;
      clearInterval(purgeIv);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener(OUTBOX_SENT, onSent);
      window.removeEventListener(OUTBOX_FAILED, onRefused);
      void supabase.removeChannel(channel);
      void supabase.removeChannel(tc);
      typingChannel.current = null;
    };
  }, [user, loading, peerId, navigate, fetchChatProfile]);

  const lastMine = messages.length > 0 && messages[messages.length - 1].sender_id === user?.id;
  const { newCount, jump: jumpToBottom } = useStickyBottom(scrollerRef, messages.length, lastMine, ready, peerTyping);

  const refetchRef = useRef<() => void>(() => {}); // pull anything missed while offline / asleep
  useOnline(() => refetchRef.current());

  const onDraftChange = (v: string) => {
    setDraft(v);
    const now = Date.now();
    if (user && v && readPrivacy().typingIndicator && now - lastTypingSent.current > 1500) {
      lastTypingSent.current = now;
      void typingChannel.current?.send({ type: "broadcast", event: "typing", payload: { from: user.id } });
    }
  };

  const afterSend = async (data: unknown, pushText: string) => {
    if (data) {
      const m = data as DbMessage;
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev.map((x) => x.id === m.id ? m : x) : [...prev, m]));
    }
    try {
      await pushNewMessage({ data: { receiverId: peerId, text: pushText } });
    } catch (err) {
      console.error("Push notification failed", err);
    }
  };

  const cantSeal = (text: string): string => {
    if (text.length > E2EE_MAX_PLAIN) return hi ? `संदेश बहुत लंबा है (${E2EE_MAX_PLAIN} अक्षर तक)` : `Message is too long (max ${E2EE_MAX_PLAIN} characters)`;
    if (getE2eeStatus() !== "ready") return hi ? "Encryption तैयार नहीं, internet देखें या chat password डालें" : "Encryption not ready: check internet or enter your chat password";
    return hi ? "सामने वाले ने अभी नया ऐप नहीं खोला, इसलिए नहीं भेजा" : "Not sent: they haven't opened the new app yet";
  };

  const transmitText = async (message: ChatMessage) => {
    if (!user) return;
    const queueable = !message.attachment_path;
    const setState = (deliveryState: ChatMessage["deliveryState"]) =>
      setMessages((prev) => prev.map((item) => (item.id === message.id ? { ...item, deliveryState } : item)));
    sendingNow.add(message.id);
    try {
      // A request stuck on a weak connection must not leave "sending" spinning forever: after 20 s it becomes
      // "Not sent" with a Retry button. Same id, so if it did go through, the retry can't make a duplicate.
      const stalled = new Promise<{ data: null; error: { message: string } }>((r) => setTimeout(() => r({ data: null, error: { message: "timeout" } }), 20000));
      // Text only leaves the phone encrypted. If that isn't possible it is not sent.
      let wire = message.message_text;
      let sealed = false;
      if (!message.attachment_path) {
        const c = await encryptDm(peerId, message.message_text).catch(() => null);
        if (!c) {
          if (!navigator.onLine) return setState("queued");
          setOutboxFailed(user.id, message.id, true);
          setState("failed");
          flash(cantSeal(message.message_text));
          return;
        }
        wire = c; sealed = true;
      }
      const { data: sentRow, error } = await Promise.race([
        sendDbMessage(user.id, peerId, wire, { id: message.id, reply_to_id: message.reply_to_id }),
        stalled,
      ]);
      // the screen keeps the readable text, the server only ever got the ciphertext
      const data = sentRow && sealed ? ({ ...(sentRow as DbMessage), message_text: message.message_text, e2ee: true } as DbMessage) : sentRow;
      if (error) {
        const dup = (error as { code?: string }).code === "23505" || /duplicate key/i.test(String((error as { message?: string }).message ?? ""));
        if (dup) {
          removeOutbox(user.id, message.id);
          setMessages((prev) => prev.map((item) => (item.id === message.id ? { ...item, deliveryState: undefined } : item)));
          return;
        }
        if (queueable && isNetworkError(error)) return setState("queued"); // goes out by itself later
        setOutboxFailed(user.id, message.id, true);
        setState("failed");
        setSendError(L.cantSend);
        setTimeout(() => setSendError(null), 2500);
        return;
      }
      if (data) {
        removeOutbox(user.id, message.id);
        if (sentRow) cacheRows(user.id, peerId, [sentRow as DbMessage]);
        setMessages((prev) => prev.map((item) => item.id === message.id ? data as DbMessage : item));
        setSendError(null);
        void afterSend(data, sealed ? "🔒 New message" : isSpoilerText(message.message_text) ? "🫥 Spoiler message" : message.message_text);
      }
    } finally {
      sendingNow.delete(message.id);
    }
  };

  const startEdit = (m: DbMessage) => {
    savedDraft.current = draft;
    setEditing(m);
    setOnceOn(false);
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
    if (!text && !target.attachment_path) return flash(editErrorText("empty", hi));
    const newText = withSpoiler(text, isSpoilerText(target.message_text));
    if (newText === target.message_text) return flash(editErrorText("no_change", hi));
    const oldText = target.message_text;
    setMessages((prev) => prev.map((x) => (x.id === target.id ? { ...x, message_text: newText } : x)));
    setEditing(null);
    setDraft(savedDraft.current);
    let wireText = newText;
    if (newText) {
      const c = await encryptDm(peerId, newText).catch(() => null);
      if (!c) {
        setMessages((prev) => prev.map((x) => (x.id === target.id ? { ...x, message_text: oldText } : x)));
        return flash(cantSeal(newText));
      }
      wireText = c;
    }
    const err = await editMessage("dm", target.id, wireText);
    if (err) {
      setMessages((prev) => prev.map((x) => (x.id === target.id ? { ...x, message_text: oldText } : x)));
      flash(editErrorText(err, hi));
    } else {
      refreshEdits(target.id);
    }
  };

  /** View-once send: the chat row is only a placeholder; the real text / file stays on the server until opened once. */
  const dispatchOnce = async (type: OnceType, a: { body?: string; path?: string; mime?: string }): Promise<boolean> => {
    if (!user || blocked) return false;
    // the text / caption is encrypted before it leaves the phone
    if (a.body) {
      const sealedBody = await encryptDm(peerId, a.body).catch(() => null);
      if (!sealedBody) { flash(cantSeal(a.body)); return false; }
      a = { ...a, body: sealedBody };
    }
    const id = crypto.randomUUID();
    const reply = replyTo;
    const placeholder: ChatMessage = {
      id, sender_id: user.id, receiver_id: peerId,
      message_text: ONCE_PREFIX + JSON.stringify({ t: type }),
      created_at: new Date().toISOString(), reply_to_id: reply?.id ?? null,
      attachment_path: null, attachment_name: null, attachment_type: null,
      read_at: null, deleted_for_everyone: false, deliveryState: "sending",
    };
    setMessages((prev) => [...prev, placeholder]);
    setReplyTo(null);
    const err = await sendViewOnce({ id, to: peerId, type, ...a, replyTo: reply?.id ?? null });
    if (err) {
      setMessages((prev) => prev.filter((x) => x.id !== id));
      flash(`${L.cantSend}: ${/function|schema cache/i.test(err) ? "SQL 28 not run" : /bad body/i.test(err) ? "run SQL 37" : err.slice(0, 80)}`);
      return false;
    }
    setMessages((prev) => prev.map((x) => (x.id === id ? { ...x, deliveryState: undefined } : x)));
    playSound("sent");
    try { await pushNewMessage({ data: { receiverId: peerId, text: "🔒 View once message" } }); } catch { /* push is best-effort */ }
    return true;
  };

  const send = () => {
    if (editing) { void submitEdit(); return; }
    const text = draft.trim();
    if (text.length > 4000) {
      setSendError(hi ? "संदेश बहुत लंबा है (4000 अक्षर तक)" : "Message is too long (max 4000 characters)");
      return;
    }
    if (!text || !user || blocked) return;
    if (onceOn) {
      setDraft("");
      setOnceOn(false);
      void dispatchOnce("text", { body: text }).then((ok) => { if (!ok) { setDraft(text); setOnceOn(true); } });
      return;
    }
    const reply = replyTo;
    const optimistic: ChatMessage = {
      id: crypto.randomUUID(),
      sender_id: user.id,
      receiver_id: peerId,
      message_text: text,
      created_at: new Date().toISOString(),
      reply_to_id: reply?.id ?? null,
      attachment_path: null,
      attachment_name: null,
      attachment_type: null,
      read_at: null,
      deleted_for_everyone: false,
      deliveryState: "sending",
    };
    addOutbox({ id: optimistic.id, userId: user.id, kind: "dm", chatId: peerId, text, replyTo: optimistic.reply_to_id, createdAt: optimistic.created_at });
    if (!navigator.onLine) optimistic.deliveryState = "queued";
    setMessages((prev) => [...prev, optimistic]);
    playSound("sent");
    setDraft("");
    setOnceOn(false);
    setReplyTo(null);
    if (optimistic.deliveryState === "sending") void transmitText(optimistic);
  };

  const sendLock = async (d: LockDraft): Promise<string> => {
    if (!user || blocked) return hi ? "भेज नहीं सके" : "Can't send";
    const id = crypto.randomUUID();
    const placeholder: ChatMessage = {
      id, sender_id: user.id, receiver_id: peerId,
      message_text: LOCK_PREFIX + JSON.stringify({ l: d.label || null, r: d.radius }),
      created_at: new Date().toISOString(), reply_to_id: null,
      attachment_path: null, attachment_name: null, attachment_type: null, read_at: null, deleted_for_everyone: false,
      deliveryState: "sending",
    };
    setMessages((prev) => [...prev, placeholder]);
    const err = await sendLockedMessage({ kind: "dm", to: peerId, id, body: d.body, lat: d.lat, lng: d.lng, radius: d.radius, label: d.label, nav: d.nav });
    if (err) { setMessages((prev) => prev.filter((x) => x.id !== id)); return (hi ? "भेज नहीं सके: " : "Couldn't send: ") + err; }
    setMessages((prev) => prev.map((x) => (x.id === id ? { ...x, deliveryState: undefined } : x)));
    playSound("sent");
    return "";
  };

  const retryText = (message: ChatMessage) => {
    if (isLockText(message.message_text)) return;
    if (!user || message.deliveryState !== "failed" || blocked) return;
    // same id => if the first attempt actually reached the server, the retry can't create a duplicate
    const retry: ChatMessage = { ...message, deliveryState: "sending" };
    setOutboxFailed(user.id, message.id, false);
    setMessages((prev) => prev.map((item) => (item.id === message.id ? retry : item)));
    void transmitText(retry);
  };

  /** Photos/videos open the full-screen composer first (caption + edit); documents go straight out. */
  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user || blocked) return;
    const isImg = file.type.startsWith("image/");
    const isVid = file.type.startsWith("video/");
    if (onceOn && !isImg) return flash(hi ? "व्यू-वन्स सिर्फ़ फ़ोटो, वॉइस और टेक्स्ट के लिए है" : "View once works for photos, voice and text only");
    if (isImg || isVid) { setPendingMedia(file); return; }
    await sendMedia(file, "");
  };

  const sendMedia = async (file: File, captionText: string): Promise<void> => {
    if (!user || blocked) return;
    setUploading(true);
    try {
      const isImg = file.type.startsWith("image/");
      const uploadFile = isImg ? await compressChatImage(file) : file;
      if (uploadFile.size > (file.type.startsWith("video/") ? 40 : 20) * 1024 * 1024) { flash(L.tooBig); return; }
      // photos / videos / files only go out encrypted (view once too)
      if ((!(await canEncryptTo(peerId)) || captionText.length > E2EE_MAX_PLAIN)) { flash(cantSeal(captionText)); return; }
      const path = await uploadAttachment(user.id, uploadFile, peerId);
      if (!isE2eePath(path)) { flash(cantSeal("")); return; }
      if (onceOn && isImg) {
        setOnceOn(false);
        await dispatchOnce("image", { path, mime: uploadFile.type || file.type, body: captionText });
        setPendingMedia(null);
        return;
      }
      const reply = replyTo;
      setReplyTo(null);
      const sealedFile = isE2eePath(path);
      let wireCaption = captionText;
      if (sealedFile && captionText && captionText.length <= E2EE_MAX_PLAIN) {
        const c = await encryptDm(peerId, captionText).catch(() => null);
        if (!c) { flash(cantSeal(captionText)); return; }
        wireCaption = c;
      }
      const { data: sentRow, error } = await sendDbMessage(user.id, peerId, wireCaption, {
        reply_to_id: reply?.id ?? null,
        attachment_path: path,
        attachment_name: sealedFile ? (isImg ? "photo" : file.type.startsWith("video/") ? "video" : file.name) : file.name,
        attachment_type: uploadFile.type || file.type || "application/octet-stream",
      });
      if (error) throw error;
      const data = sentRow ? await decryptMessage(user.id, { ...(sentRow as DbMessage), e2ee: sealedFile || undefined }) : sentRow;
      setPendingMedia(null);
      await afterSend(data, isImg ? "📷 Photo" : file.type.startsWith("video/") ? "🎥 Video" : sealedFile ? "📎 File" : `📄 ${file.name}`);
    } catch (err) {
      console.error("Upload failed", err);
      flash(L.cantSend);
    } finally {
      setUploading(false);
    }
  };

  const sendVoice = async (file: File) => {
    if (!user || blocked) return;
    try {
      if (!(await canEncryptTo(peerId))) { flash(cantSeal("")); throw new Error("not encrypted"); }
      const path = await uploadAttachment(user.id, file, peerId);
      if (!isE2eePath(path)) { flash(cantSeal("")); throw new Error("not encrypted"); }
      if (onceOn) {
        setOnceOn(false);
        const ok = await dispatchOnce("audio", { path, mime: file.type || "audio/webm" });
        if (!ok) throw new Error("view once send failed");
        return;
      }
      const reply = replyTo;
      setReplyTo(null);
      const { data, error } = await sendDbMessage(user.id, peerId, "", {
        reply_to_id: reply?.id ?? null,
        attachment_path: path,
        attachment_name: file.name,
        attachment_type: file.type || "audio/webm",
      });
      if (error) throw error;
      await afterSend(data, "🎤 Voice message");
    } catch (err) {
      console.error("Voice upload failed", err);
      flash(`${L.cantSend}: ${(err as { message?: string })?.message ?? ""}`);
      throw err;
    }
  };

  const startPress = (m: DbMessage) => {
    pressTimer.current = setTimeout(() => { tick(); setActionMsg(m); }, 450);
  };
  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  const shownName = displayName(peerId, peerName);
  safetyActions.current = { report: () => setReporting(true), block: () => { if (!blocked) void toggleBlock(); } };
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  const pinnedMsgs = useMemo(
    () => pins
      .map((p) => ({ pin: p, msg: byId.get(p.message_id) }))
      .filter((x): x is { pin: Pin; msg: DbMessage } => !!x.msg && !x.msg.deleted_for_everyone)
      .sort((a, b) => b.pin.created_at.localeCompare(a.pin.created_at)),
    [pins, byId],
  );
  const isPinned = (id: string) => pins.some((p) => p.message_id === id);
  const myPin = (id: string) => pins.find((p) => p.message_id === id && p.pinned_by === user?.id);
  const togglePin = async (id: string) => {
    if (!user) return;
    if (myPin(id)) {
      setPins((prev) => prev.filter((p) => !(p.message_id === id && p.pinned_by === user.id)));
      await unpinMessage(id, user.id);
    } else {
      setPins((prev) => [...prev, { message_id: id, pinned_by: user.id, created_at: new Date().toISOString() }]);
      const { error } = await pinMessage(id);
      if (error) setPins((prev) => prev.filter((p) => !(p.message_id === id && p.pinned_by === user.id)));
    }
  };
  const jumpTo = (id: string) => {
    setPinsOpen(false);
    const el = document.getElementById(`msg-${id}`);
    const box = scrollerRef.current;
    if (el && box) box.scrollTo({ top: el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: "smooth" });
    setHighlightId(id);
    setTimeout(() => setHighlightId((h) => (h === id ? null : h)), 1800);
  };

  const reactionsOf = (id: string) => reactions.filter((r) => r.message_id === id);
  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!user) return;
    const mine = reactions.find((r) => r.message_id === messageId && r.user_id === user.id);
    const others = reactions.filter((r) => !(r.message_id === messageId && r.user_id === user.id));
    if (mine?.emoji === emoji) {
      setReactions(others);
      const { error } = await removeReaction(messageId, user.id);
      if (error) setReactions((prev) => [...prev, mine]);
    } else {
      setReactions([...others, { message_id: messageId, user_id: user.id, emoji }]);
      const { error } = await setReaction(messageId, user.id, emoji);
      if (error) setReactions(others);
    }
  };

  const quickReact = (id: string) => {
    const msg = byId.get(id);
    if (!user || !msg || msg.deleted_for_everyone || isLockText(msg.message_text)) return;
    const e = getQuickEmoji();
    cancelPress();
    if (reactions.find((r) => r.message_id === id && r.user_id === user.id)?.emoji !== e) void toggleReaction(id, e);
    playSound("tap");
    setBurstId(id);
    setTimeout(() => setBurstId((b) => (b === id ? null : b)), 800);
  };
  const tapMsg = useTapGesture(quickReact);

  const doDeleteForMe = async () => {
    if (!actionMsg) return;
    const id = actionMsg.id;
    setActionMsg(null);
    setMessages((prev) => prev.filter((x) => x.id !== id));
    await hideMessageForMe(id);
  };
  const doDeleteForAll = async () => {
    if (!actionMsg) return;
    const id = actionMsg.id;
    setActionMsg(null);
    setMessages((prev) =>
      prev.map((x) => (x.id === id ? { ...x, deleted_for_everyone: true, message_text: "", attachment_path: null } : x)),
    );
    await deleteForEveryone(id);
  };

  const doClearChat = async () => {
    if (!user) return;
    setClearing(true);
    const { error, ids } = await clearChatForMe(user.id, peerId);
    setClearing(false);
    setConfirmClear(false);
    if (error) {
      flash(hi ? "चैट साफ़ नहीं हो सकी" : "Couldn't clear chat");
      return;
    }
    const cleared = new Set(ids);
    setMessages((prev) => prev.filter((m) => !cleared.has(m.id)));
    setReactions((prev) => prev.filter((r) => !cleared.has(r.message_id)));
    setPins((prev) => prev.filter((p) => !cleared.has(p.message_id)));
  };

  const toggleBlock = async () => {
    setMenuOpen(false);
    if (blocked) {
      await unblockUser(peerId);
      setBlocked(false);
    } else {
      await blockUser(peerId);
      setBlocked(true);
    }
  };

  const submitReport = async (reason: string) => {
    setReporting(false);
    // the last 5 messages as they are on this screen (already decrypted on this phone)
    const last5 = messages
      .filter((m) => !m.deleted_for_everyone && !m.deliveryState)
      .slice(-5)
      .map((m) => {
        const file = m.attachment_path ? `[${m.attachment_type?.split("/")[0] || "file"}]` : "";
        const text = isOnceText(m.message_text) ? "[view once]" : isLockText(m.message_text) ? "[location-locked message]" : stripSpoiler(m.message_text);
        return { from: m.sender_id, at: m.created_at, text: [file, text].filter(Boolean).join(" ").slice(0, 2000) };
      });
    const res = await reportUser(peerId, reason, last5);
    if (res.error) return flash(hi ? "रिपोर्ट नहीं भेजी जा सकी" : "Couldn't send the report");
    flash(res.withMessages ? L.reported : hi ? "रिपोर्ट भेजी, संदेश नहीं (SQL 39 चलाएँ)" : "Report sent without messages (run SQL 39)");
    if (!blocked) setAskBlock(true);
  };

  const wallpaper = useChatWallpaper();
  const call = useCall();
  const receiptsOn = readPrivacy().readReceipts;
  // Stable callbacks so memoised rows don't re-render on every keystroke
  const fnRef = useRef({ startPress, cancelPress, retryText, tapMsg });
  fnRef.current = { startPress, cancelPress, retryText, tapMsg };
  const onTap = useCallback((m: DbMessage) => fnRef.current.tapMsg(m.id), []);
  const onPress = useCallback((m: DbMessage) => fnRef.current.startPress(m), []);
  const onCancel = useCallback(() => fnRef.current.cancelPress(), []);
  const onRetry = useCallback((m: ChatMessage) => fnRef.current.retryText(m), []);
  // Only messages that arrive after the chat opened get the pop-in animation
  const initialIds = useRef<Set<string> | null>(null);
  if (ready && initialIds.current === null) initialIds.current = new Set(messages.map((m) => m.id));
  const hideSeen = readPrivacy().lastSeen === "nobody";
  const noPresence = blocked || presenceHidden; // either side blocked: no typing, online or last seen
  const status = noPresence ? "" : peerTyping ? L.typing : hideSeen ? "" : online ? L.online : lastSeenText(peerLastSeen, hi);

  return (
    <div
      className="relative flex flex-col overflow-hidden isolate"
      style={{ height: vv ? vv.h : "100dvh", overflow: "clip" }}
      onScroll={(e) => { if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0; }}
    >
      <div
        aria-hidden
        className="absolute left-0 top-0 w-full pointer-events-none"
        style={{ ...wallpaper.style, height: stableH.current || "100lvh", zIndex: -1 }}
      />
      <header
        className="px-2 py-2 flex items-center gap-2 z-20 shrink-0"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={() => navigate({ to: "/home" })} className="p-1.5 rounded-full hover:bg-white/10 press" aria-label="back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <button onClick={() => setShowInfo(true)} className="flex items-center gap-2 flex-1 min-w-0 text-left">
          <Avatar name={shownName} hue={200} size={38} src={peerAvatar} online={online && !noPresence} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold leading-tight truncate">{shownName}</span>
              {flagged && safetySettings.warn_spam_accounts && (
                <span className="shrink-0 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">⚠️ {hi ? "रिपोर्ट किया गया" : "Reported"}</span>
              )}
            </div>
            <div className="text-[11px] opacity-80 truncate">{status}</div>
          </div>
        </button>
        {!blocked && (
          <button
            onClick={() => call.startCall(peerId, shownName)}
            disabled={call.phase !== "idle"}
            className="p-2 rounded-full hover:bg-white/10 press disabled:opacity-50"
            aria-label={hi ? "वॉइस कॉल" : "Voice call"}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" /></svg>
          </button>
        )}
        {!blocked && (
          <button
            onClick={() => call.startCall(peerId, shownName, { video: true })}
            disabled={call.phase !== "idle"}
            className="p-2 rounded-full hover:bg-white/10 press disabled:opacity-50"
            aria-label={hi ? "वीडियो कॉल" : "Video call"}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 8-6 4 6 4V8Z" /><rect x="2" y="6" width="14" height="12" rx="2" /></svg>
          </button>
        )}
        <button onClick={() => setGamesOpen(true)} className="p-2 rounded-full hover:bg-white/10 press text-lg leading-none" aria-label="games"><Ic e="🎮" size={22} /></button>
        <div className="relative">
          <button onClick={() => setMenuOpen((v) => !v)} className="p-2 rounded-full hover:bg-white/10 press" aria-label="menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-11 w-48 rounded-xl bg-card text-foreground border border-border shadow-xl overflow-hidden anim-pop z-30">
              <button onClick={() => { setMenuOpen(false); setLockOpen(true); }} disabled={blocked} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60 flex items-center gap-2.5 disabled:opacity-50"><Ic e="📍" size={18} className="text-primary shrink-0" />{hi ? "लोकेशन-लॉक संदेश" : "Location-locked message"}</button>
              <button onClick={() => { setMenuOpen(false); setShowInfo(true); }} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60">{L.info}</button>
              <button onClick={() => { setMenuOpen(false); setThemeOpen(true); }} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60">{hi ? "चैट थीम" : "Chat theme"}</button>
              <button onClick={() => { setMenuOpen(false); setConfirmClear(true); }} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60">{hi ? "चैट साफ़ करें" : "Clear chat"}</button>
              <button onClick={() => void toggleBlock()} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60">{blocked ? L.unblock : L.block}</button>
              <button onClick={() => { setMenuOpen(false); setReporting(true); }} className="w-full text-left px-4 py-3 text-sm text-destructive hover:bg-muted/60">{L.report}</button>
            </div>
          )}
          {themeOpen && (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={() => setThemeOpen(false)}>
              <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-card text-foreground p-5 shadow-2xl anim-slide-up" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                  <div className="font-semibold text-base">{hi ? "चैट थीम" : "Chat theme"}</div>
                  <button onClick={() => setThemeOpen(false)} className="px-3 py-1.5 rounded-full text-sm font-semibold bg-muted press">{hi ? "हो गया" : "Done"}</button>
                </div>
                <WallpaperPicker />
              </div>
            </div>
          )}
          {confirmClear && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6" onClick={() => !clearing && setConfirmClear(false)}>
              <div className="w-full max-w-sm rounded-2xl bg-card text-foreground p-5 shadow-2xl anim-pop" onClick={(e) => e.stopPropagation()}>
                <div className="font-semibold text-base mb-2">{hi ? "यह चैट साफ़ करें?" : "Clear this chat?"}</div>
                <p className="text-sm text-muted-foreground mb-5">
                  {hi
                    ? "सभी संदेश सिर्फ़ आपके लिए हटा दिए जाएँगे। सामने वाले व्यक्ति के पास संदेश बने रहेंगे।"
                    : "All messages will be removed for you only. The other person will still see them."}
                </p>
                <div className="flex justify-end gap-2">
                  <button disabled={clearing} onClick={() => setConfirmClear(false)} className="px-4 py-2 rounded-full text-sm hover:bg-muted/60">{hi ? "रद्द करें" : "Cancel"}</button>
                  <button disabled={clearing} onClick={() => void doClearChat()} className="px-4 py-2 rounded-full text-sm bg-destructive text-destructive-foreground disabled:opacity-60">
                    {clearing ? "…" : hi ? "साफ़ करें" : "Clear chat"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </header>
      <EchoPill mounted={echo.mounted} visible={echo.visible} hi={hi} />

      {user && ready && !blocked && (
        <ContextCard
          myId={user.id}
          peerId={peerId}
          name={shownName}
          hi={hi}
          hasIncoming={messages.some((m) => m.sender_id === peerId)}
          hasReplied={messages.some((m) => m.sender_id === user.id && !m.deliveryState)}
          onBlock={() => void toggleBlock()}
          onReport={() => setReporting(true)}
          onError={flash}
        />
      )}

      {pinnedMsgs.length > 0 && (
        <button
          onClick={() => (pinnedMsgs.length === 1 ? jumpTo(pinnedMsgs[0].msg.id) : setPinsOpen(true))}
          className="shrink-0 flex items-center gap-2 px-3 py-2 bg-card border-b border-border text-left press"
        >
          <Ic e="📌" size={18} />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold text-primary">
              {hi ? "पिन किए गए संदेश" : "Pinned messages"}{pinnedMsgs.length > 1 ? ` (${pinnedMsgs.length})` : ""}
            </div>
            <div className="truncate text-xs text-muted-foreground">{previewOf(pinnedMsgs[0].msg)}</div>
          </div>
        </button>
      )}

      <div ref={scrollerRef} className="reveal-list flex-1 min-h-0 overflow-y-auto overscroll-none px-3 py-4 space-y-1.5" style={{ WebkitOverflowScrolling: "touch" }} onClick={() => setMenuOpen(false)}>
        {ready && messages.length === 0 && (
          <p className="text-center text-sm text-muted-foreground py-10">{L.empty}</p>
        )}
        {messages.map((m) => {
          const fromMe = m.sender_id === user?.id;
          const quoted = m.reply_to_id ? byId.get(m.reply_to_id) : undefined;
          const rx = reactionsOf(m.id);
          return (
            <MessageRow
              safety={safety}
              key={m.id}
              hi={hi}
              m={m}
              fromMe={fromMe}
              quoted={quoted}
              quotedMine={quoted?.sender_id === user?.id}
              shownName={shownName}
              highlighted={highlightId === m.id}
              pinned={isPinned(m.id)}
              rxEmoji={[...new Set(rx.map((r) => r.emoji))].join("")}
              rxCount={rx.length}
              receipts={receiptsOn}
              animate={!initialIds.current?.has(m.id)}
              L={L}
              onPress={onPress}
              onTap={onTap}
              burst={burstId === m.id ? burstId : null}
              onCancel={onCancel}
              onActions={setActionMsg}
              onRetry={onRetry}
              edits={edits.get(m.id)}
              onShowEdits={setEditHist}
            />
          );
        })}
        {peerTyping && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm px-3 py-2 text-xs italic text-muted-foreground shadow-sm anim-bubble" style={{ background: "var(--color-bubble-in)" }}>
              {L.typing}
            </div>
          </div>
        )}
        <NewMessagesChip count={newCount} onTap={jumpToBottom} hi={hi} />
      </div>

      {e2eeState === "ready" && peerKeyChanged(peerId) && (
        <div className="mx-3 mb-1 rounded-lg bg-destructive/10 text-destructive text-[11px] px-3 py-2 flex items-center gap-2">
          <span className="flex-1">{hi ? "इस व्यक्ति का सुरक्षा कोड बदल गया है (नया फ़ोन या रीसेट)। भरोसा हो तो मानो।" : "This person's security code changed (new phone or reset). Accept only if you trust it."}</span>
          <button className="font-semibold underline" onClick={() => acceptPeerKey(peerId)}>{hi ? "ठीक है" : "Accept"}</button>
        </div>
      )}
      {(e2eeState === "none" || e2eeState === "locked") && messages.some((x) => x.e2ee) && (
        <div className="mx-3 mb-1 rounded-lg bg-muted text-[11px] px-3 py-2">{hi ? "🔒 कुछ संदेश encrypted हैं। Settings › Security › Encryption में passphrase डालो।" : "🔒 Some messages are encrypted. Unlock in Settings › Security › Encryption."}</div>
      )}
      {sendError && <div className="text-center text-xs text-destructive pb-1">{sendError}</div>}

      <LockComposeSheet open={lockOpen} onClose={() => setLockOpen(false)} onSend={sendLock} hi={hi} />
      {blocked ? (
        <button onClick={() => void toggleBlock()} className="shrink-0 py-4 text-sm text-center bg-card border-t border-border">
          {L.blockedBar} · <span className="text-primary font-semibold">{L.unblock}</span>
        </button>
      ) : (
        <div className="shrink-0 px-2 pt-2" style={{ paddingBottom: vv && stableH.current - vv.h > 120 ? 2 : 8 }}>
          {editing && (
            <div className="mx-1 mb-1 flex items-center gap-2 rounded-xl bg-card border border-border px-3 py-2 anim-slide-up">
              <Pencil size={16} strokeWidth={2} className="text-primary shrink-0" />
              <div className="flex-1 min-w-0 border-l-4 border-primary pl-2">
                <div className="text-xs font-semibold text-primary">{hi ? "संदेश एडिट कर रहे हैं" : "Editing message"}</div>
                <div className="text-xs truncate text-muted-foreground">{stripSpoiler(editing.message_text)}</div>
              </div>
              <button onClick={cancelEdit} className="p-1 text-muted-foreground" aria-label={L.cancel}><XIcon size={16} strokeWidth={2} /></button>
            </div>
          )}
          {replyTo && !editing && (
            <div className="mx-1 mb-1 flex items-center gap-2 rounded-xl bg-card border border-border px-3 py-2 anim-slide-up">
              <div className="flex-1 min-w-0 border-l-4 border-primary pl-2">
                <div className="text-xs font-semibold text-primary">{replyTo.sender_id === user?.id ? L.you : shownName}</div>
                <div className="text-xs truncate text-muted-foreground">{previewOf(replyTo)}</div>
              </div>
              <button onClick={() => setReplyTo(null)} className="p-1 text-muted-foreground" aria-label={L.cancel}>✕</button>
            </div>
          )}
          <div className="relative flex items-end gap-2">
            <div className="flex-1 flex items-center bg-card rounded-full px-3 py-2 shadow-sm border border-border gap-2">
              <textarea
                rows={1}
                autoComplete="off"
                ref={inputRef}
                enterKeyHint="send"
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void send(); requestAnimationFrame(() => scrollerRef.current?.scrollTo({ top: scrollerRef.current.scrollHeight, behavior: "smooth" })); } }}
                placeholder={onceOn ? (hi ? "एक बार देखने वाला संदेश…" : "View once message…") : L.placeholder}
                className="flex-1 min-w-0 bg-transparent outline-none text-sm resize-none max-h-24 overflow-y-auto leading-5"
              />
              <button
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => { setOnceOn((v) => !v); }}
                className={`press ${onceOn ? "text-primary" : "text-muted-foreground"}`}
                aria-label={hi ? "एक बार देखें" : "View once"}
                aria-pressed={onceOn}
              >
                <OnceIcon size={20} active={onceOn} />
              </button>
              <button onClick={() => fileRef.current?.click()} disabled={uploading} className="text-muted-foreground press disabled:opacity-50" aria-label={L.attach}>
                {uploading ? (
                  <span className="block w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
                )}
              </button>
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
                onChange={(e) => void onPickFile(e)}
              />
            </div>
            {draft.trim() ? (
              <button
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { void send(); inputRef.current?.focus({ preventScroll: true }); requestAnimationFrame(() => scrollerRef.current?.scrollTo({ top: scrollerRef.current.scrollHeight, behavior: "smooth" })); }}
                className="w-11 h-11 rounded-full flex items-center justify-center text-white shadow press"
                style={{ background: "var(--color-primary)" }}
                aria-label="send"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2 21l21-9L2 3v7l15 2-15 2v7Z" /></svg>
              </button>
            ) : (
              <VoiceRecorder disabled={uploading || blocked} hi={lang === "hi"} onSend={sendVoice} onError={flash} />
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 rounded-full bg-foreground text-background text-xs px-4 py-2 shadow anim-pop">{toast}</div>
      )}

      {pinsOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 anim-fade" onClick={() => setPinsOpen(false)}>
          <div className="w-full max-w-sm m-3 max-h-[70dvh] flex flex-col rounded-2xl bg-card border border-border shadow-xl overflow-hidden anim-slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-3 text-sm font-semibold border-b border-border inline-flex items-center gap-2 w-full"><Ic e="📌" size={16} /> {hi ? "पिन किए गए संदेश" : "Pinned messages"}</div>
            <div className="overflow-y-auto">
              {pinnedMsgs.map(({ msg }) => (
                <div key={msg.id} className="flex items-center gap-2 px-4 py-3 border-b border-border last:border-b-0">
                  <button onClick={() => jumpTo(msg.id)} className="min-w-0 flex-1 text-left press">
                    <div className="text-[11px] font-semibold text-primary">
                      {msg.sender_id === user?.id ? L.you : shownName} · {timeOf(msg.created_at)}
                    </div>
                    <div className="truncate text-sm">{previewOf(msg)}</div>
                  </button>
                  <button onClick={() => void togglePin(msg.id)} className="text-xs text-muted-foreground px-2 py-1 press">
                    {hi ? "अनपिन" : "Unpin"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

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
        sender={cardMsg ? (cardMsg.sender_id === user?.id ? (hi ? "आप" : "You") : shownName) : ""}
        time={cardMsg ? new Date(cardMsg.created_at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}
        mine={cardMsg?.sender_id === user?.id}
        hi={hi}
      />

      {actionMsg && (
        <div
          className="fixed inset-0 z-40 flex flex-col items-center justify-end gap-2 px-4 pb-8 bg-black/35 anim-fade"
          onClick={() => setActionMsg(null)}
        >
          {/* reactions: small frosted-glass pill */}
          <div
            className="liquid-glass flex items-center gap-0.5 px-2 py-1.5 rounded-full glass-in"
            onClick={(e) => e.stopPropagation()}
          >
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

          {/* actions: compact frosted-glass card */}
          <div
            className="liquid-glass w-full max-w-[16rem] rounded-3xl overflow-hidden text-slate-800 glass-in"
            style={{ animationDelay: "70ms" }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => { setReplyTo(actionMsg); setActionMsg(null); }}
              className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press"
            >
              ↩ {L.reply}
            </button>
            {canEditMessage(actionMsg, user?.id) && (
              <button
                onClick={() => { startEdit(actionMsg); setActionMsg(null); }}
                className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press border-t border-slate-900/10"
              >
                ✏️ {hi ? "एडिट करें" : "Edit"}
              </button>
            )}
            {!actionMsg.deleted_for_everyone && !actionMsg.attachment_path && !isLockText(actionMsg.message_text) && !isOnceText(actionMsg.message_text) && actionMsg.message_text.trim() && (
              <button
                onClick={() => { setCardMsg(actionMsg); setActionMsg(null); }}
                className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press border-t border-slate-900/10"
              >
                🖼️ {hi ? "कार्ड के रूप में शेयर करें" : "Share as card"}
              </button>
            )}
            <button
              onClick={() => { void togglePin(actionMsg.id); setActionMsg(null); }}
              className="w-full px-4 py-2.5 text-[13px] font-semibold hover:bg-white/40 press border-t border-slate-900/10"
            >
              📌 {myPin(actionMsg.id) ? (hi ? "अनपिन करें" : "Unpin") : (hi ? "पिन करें" : "Pin")}
            </button>
            <button onClick={() => void doDeleteForMe()} className="w-full px-4 py-2.5 text-[13px] text-red-600 hover:bg-white/40 press border-t border-slate-900/10">
              {L.delMe}
            </button>
            {actionMsg.sender_id === user?.id && (
              <button onClick={() => void doDeleteForAll()} className="w-full px-4 py-2.5 text-[13px] font-semibold text-red-600 hover:bg-white/40 press border-t border-slate-900/10">
                {L.delAll}
              </button>
            )}
            <button onClick={() => setActionMsg(null)} className="w-full px-4 py-2.5 text-[13px] hover:bg-white/40 press border-t border-slate-900/10">
              {L.cancel}
            </button>
          </div>
        </div>
      )}

      {askBlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6" onClick={() => setAskBlock(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-card text-foreground p-5 shadow-2xl anim-pop" onClick={(e) => e.stopPropagation()}>
            <div className="font-semibold text-base mb-4">{hi ? "इस व्यक्ति को ब्लॉक भी करें?" : "Also block this person?"}</div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setAskBlock(false)} className="px-4 py-2 rounded-full text-sm hover:bg-muted/60">{hi ? "नहीं" : "No"}</button>
              <button onClick={() => { setAskBlock(false); void toggleBlock(); }} className="px-4 py-2 rounded-full text-sm bg-destructive text-destructive-foreground">{L.block}</button>
            </div>
          </div>
        </div>
      )}
      {reporting && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 anim-fade" onClick={() => setReporting(false)}>
          <div className="w-full max-w-sm m-3 rounded-2xl bg-card border border-border shadow-xl overflow-hidden anim-slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-3 font-semibold text-sm">{L.reportTitle}</div>
            <div className="px-4 pb-3 -mt-1 text-xs text-muted-foreground">{hi ? "इस चैट के आख़िरी 5 संदेश बिना एन्क्रिप्शन के रिपोर्ट के साथ भेजे जाएँगे।" : "The last 5 messages of this chat will be sent with the report, readable (not encrypted)."}</div>
            {(hi ? ["स्पैम", "उत्पीड़न", "अनुचित सामग्री", "नकली अकाउंट"] : ["Spam", "Harassment", "Inappropriate content", "Fake account"]).map((r) => (
              <button key={r} onClick={() => void submitReport(r)} className="w-full text-left px-4 py-3 text-sm hover:bg-muted/60 border-t border-border">{r}</button>
            ))}
            <button onClick={() => setReporting(false)} className="w-full px-4 py-3.5 text-sm hover:bg-muted/60 border-t border-border">{L.cancel}</button>
          </div>
        </div>
      )}

      {showInfo && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 anim-fade" onClick={() => setShowInfo(false)}>
          <div className="w-full max-w-sm m-3 rounded-2xl bg-card border border-border shadow-xl p-5 anim-slide-up flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
            <Avatar name={shownName} hue={200} size={96} src={peerAvatar} online={online && !noPresence} />
            <div className="mt-3 flex items-center gap-2 max-w-full">
              <span className="font-semibold text-lg truncate">{shownName}</span>
              <button
                onClick={() => { setShowInfo(false); setNameDraft(shownName); setRenaming(true); }}
                className="p-1.5 rounded-full bg-muted hover:bg-muted/70 press shrink-0"
                aria-label={L.rename}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
              </button>
            </div>
            <div className="text-xs text-muted-foreground">{hideSeen ? "" : online ? L.online : lastSeenText(peerLastSeen, hi)}</div>
            <div className="w-full mt-4">
              <div className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">{L.about}</div>
              <div className="text-sm mt-1">{peerAbout || "Hey there! I am using kothrix."}</div>
            </div>
            <button
              onClick={() => { setShowInfo(false); setShowGallery(true); }}
              className="w-full mt-4 flex items-center justify-between rounded-xl bg-muted px-4 py-3 text-sm font-medium press"
            >
              <span className="inline-flex items-center gap-2"><Ic e="🖼️" /> {hi ? "मीडिया, लिंक" : "Media & links"}</span>
              <span className="text-muted-foreground">›</span>
            </button>
            <div className="w-full flex gap-2 mt-3">
              <button onClick={() => { setShowInfo(false); void toggleBlock(); }} className="flex-1 py-2.5 rounded-full text-sm border border-border press">{blocked ? L.unblock : L.block}</button>
              <button onClick={() => { setShowInfo(false); setReporting(true); }} className="flex-1 py-2.5 rounded-full text-sm border border-destructive text-destructive press">{L.report}</button>
            </div>
          </div>
        </div>
      )}

      {user && <GameLauncher roomKey={`dm-${[user.id, peerId].sort().join("_")}`} myId={user.id} myName={profile?.username ?? "Player"} open={gamesOpen} onOpenChange={setGamesOpen} hi={hi} />}

      {showGallery && <MediaGallery title={shownName} peerId={peerId} messages={messages} hi={hi} onClose={() => setShowGallery(false)} />}

      {renaming && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 anim-fade" onClick={() => setRenaming(false)}>
          <div className="w-full max-w-sm m-3 rounded-2xl bg-card border border-border shadow-xl p-4 anim-slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="font-semibold mb-1">{L.rename}</div>
            <p className="text-xs text-muted-foreground mb-3">{L.renameHint}</p>
            <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} autoFocus className="w-full bg-muted rounded-xl px-3 py-2 text-sm outline-none mb-3" />
            <div className="flex gap-2">
              <button onClick={() => setRenaming(false)} className="flex-1 py-2.5 rounded-full text-sm border border-border press">{L.cancel}</button>
              <button
                onClick={() => { saveContactName(peerId, nameDraft); setRenaming(false); }}
                className="flex-1 py-2.5 rounded-full text-sm text-white font-semibold shadow press"
                style={{ background: "var(--color-primary)" }}
              >
                {L.save}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
