import { useDrafts } from "@/lib/drafts";
import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { Ic } from "@/components/AppIcon";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { useContactNames } from "@/lib/contact-names";
const chats: typeof import("@/lib/mock-data").chats = [];
import { Avatar } from "@/components/Avatar";
import { StoryAvatar, PhotoViewer } from "@/components/StoryAvatar";
import { StoryFlow } from "@/components/StoryFlow";
import { Ticks } from "@/components/Ticks";
import { useAuth } from "@/lib/auth";
import { subscribeE2ee, getE2eeStatus } from "@/lib/e2ee";
import { readCache, writeCache } from "@/lib/offline-cache";
import { fetchConversations, cachedConversations, deleteConversation, type Conversation, type DbMessage } from "@/lib/chat-db";
import { supabase } from "@/integrations/supabase/client";
import { useCall } from "@/lib/call";
import { readCallLog, clearCallLog, removeCallLogs, hueFor, formatCallTime, formatDuration, type CallLogEntry } from "@/lib/call-log";
import { StatusViewer } from "@/components/StatusViewer";
import { KothrixAI } from "@/components/KothrixAI";
import { fetchMyGroups, fetchMyInvites, acceptInvite, declineInvite, type GroupConversation, type GroupInvite } from "@/lib/group-db";
import {
  fetchStatusFeed, fetchAllGroupStories, signStatusUrls, markStatusViewed, timeAgo,
  type StatusRow, type StatusGroup,
} from "@/lib/status-db";


export const Route = createFileRoute("/home")({
  head: () => ({
    meta: [
      { title: "Chats | kothrix" },
      { name: "description", content: "Open your kothrix chats, status updates, and calls." },
      { property: "og:title", content: "Chats | kothrix" },
      { property: "og:description", content: "Open your kothrix chats, status updates, and calls." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Home,
});

type Tab = "chats" | "status" | "calls";

function Home() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true }); // bounce at the top/bottom of the page
  const drafts = useDrafts();
  const { t, lang } = useI18n();
  const { displayName } = useContactNames();
  const [tab, setTab] = useState<Tab>("chats");
  const [navMounted, setNavMounted] = useState(false);
  useEffect(() => setNavMounted(true), []);
  const call = useCall();
  const [callLog, setCallLog] = useState<CallLogEntry[]>([]);
  useEffect(() => {
    const load = () => setCallLog(readCallLog());
    load();
    window.addEventListener("cw-call-log", load);
    return () => window.removeEventListener("cw-call-log", load);
  }, []);
  // long-press a call to select it; tap more to select several, then delete
  const [selCalls, setSelCalls] = useState<string[]>([]);
  const callPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callLongDone = useRef(false);
  const cancelCallPress = () => { if (callPress.current) { clearTimeout(callPress.current); callPress.current = null; } };
  const toggleSelCall = (id: string) => setSelCalls((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
  useEffect(() => { if (tab !== "calls") setSelCalls([]); }, [tab]);
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [myStories, setMyStories] = useState<StatusRow[]>([]); // newest first
  const [groups, setGroups] = useState<StatusGroup[]>([]);
  const [statusUrls, setStatusUrls] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<StatusGroup | null>(null);
  const [viewedIds, setViewedIds] = useState<Set<string>>(new Set());
  const [peerStories, setPeerStories] = useState<Record<string, StatusGroup>>({});
  const [groupStories, setGroupStories] = useState<Record<string, StatusGroup[]>>({});
  const [flow, setFlow] = useState<StatusGroup[] | null>(null);
  const [photo, setPhoto] = useState<{ name: string; hue: number; src: string | null } | null>(null);
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [convos, setConvos] = useState<Conversation[]>([]);
  const [groupConvos, setGroupConvos] = useState<GroupConversation[]>([]);
  const [invites, setInvites] = useState<GroupInvite[]>([]);
  const [aiOpen, setAiOpen] = useState(false);
  const [convosLoaded, setConvosLoaded] = useState(false); // "No chats yet" must not flash while the list is still loading
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);
  const reloadRef = useRef<() => void>(() => {});
  const [deletingPeer, setDeletingPeer] = useState<Conversation | null>(null);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPress = (c: Conversation) => {
    pressTimer.current = setTimeout(() => { setDeleteArmed(false); setDeletingPeer(c); }, 700);
  };
  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  useEffect(() => {
    if (!deletingPeer) return;
    const off = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("[data-del]")) return;
      setDeletingPeer(null); setDeleteArmed(false);
    };
    document.addEventListener("pointerdown", off);
    return () => document.removeEventListener("pointerdown", off);
  }, [deletingPeer]);
  const confirmDeleteChat = async () => {
    if (!deletingPeer || !user) return;
    const peer = deletingPeer;
    setDeletingPeer(null); setDeleteArmed(false);
    setConvos((prev) => prev.filter((c) => c.peerId !== peer.peerId));
    await deleteConversation(user.id, peer.peerId);
  };

  useEffect(() => {
    if (!user) { setConvos([]); setGroupConvos([]); setInvites([]); return; }
    let active = true;
    // last known lists first, so the screen is filled the moment the app opens (even offline)
    const cc = cachedConversations(user.id);
    const cg = readCache<GroupConversation[]>(user.id, "groups");
    if (cc || cg) { setConvos((p) => (p.length ? p : cc ?? [])); setGroupConvos((p) => (p.length ? p : cg ?? [])); setConvosLoaded(true); }
    let loadingConversations = false;
    let reloadAfterCurrent = false;
    const load = async () => {
      if (loadingConversations) {
        reloadAfterCurrent = true;
        return;
      }
      loadingConversations = true;
      try {
        const [c, g, inv] = await Promise.all([
          fetchConversations(user.id),
          fetchMyGroups(user.id).then((g) => { writeCache(user.id, "groups", g); return g; }).catch(() => readCache<GroupConversation[]>(user.id, "groups") ?? ([] as GroupConversation[])),
          fetchMyInvites(user.id).catch(() => [] as GroupInvite[]),
        ]);
        if (active) {
          setInvites(inv);
          setConvos(c);
          setGroupConvos(g.sort((a, b) => b.lastAt.localeCompare(a.lastAt)));
          setConvosLoaded(true);
        }
      } finally {
        loadingConversations = false;
        if (active && reloadAfterCurrent) {
          reloadAfterCurrent = false;
          scheduleLoad();
        }
      }
    };
    const scheduleLoad = () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        void load();
      }, 180);
    };
    reloadRef.current = () => void load();
    void load();
    window.addEventListener("online", scheduleLoad);
    // previews of encrypted chats need the key: reload once it becomes available
    let lastE2ee = getE2eeStatus();
    const offE2ee = subscribeE2ee(() => { const n = getE2eeStatus(); if (n !== lastE2ee) { lastE2ee = n; scheduleLoad(); } });
    const channel = supabase
      .channel("home-messages")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, (payload) => {
        const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as Partial<DbMessage>;
        const participants = [row.sender_id, row.receiver_id].filter((id): id is string => typeof id === "string");
        if (participants.length > 0 && !participants.includes(user.id)) return;
        scheduleLoad();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "group_messages" }, () => scheduleLoad())
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members" }, () => scheduleLoad())
      .subscribe();
    return () => {
      active = false;
      offE2ee();
      window.removeEventListener("online", scheduleLoad);
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = null;
      void supabase.removeChannel(channel);
    };
  }, [user]);

  useEffect(() => {
    if (tab !== "status" || !user) return;
    let active = true;
    void (async () => {
      const { mine, groups: g } = await fetchStatusFeed(user.id);
      if (!active) return;
      const mineNewest = [...mine].reverse();
      setMyStories(mineNewest);
      setGroups(g);
      const paths = [
        ...(mineNewest[0] ? [mineNewest[0].media_path] : []),
        ...g.flatMap((grp) => grp.items.map((i) => i.media_path)),
      ];
      const signed = await signStatusUrls(paths);
      if (active) setStatusUrls(signed);
    })();
    return () => { active = false; };
  }, [tab, user]);

  // Stories shown as rings around chat-list photos
  const groupIdsKey = groupConvos.map((g) => g.groupId).join(",");
  useEffect(() => {
    if (tab !== "chats" || !user) return;
    let active = true;
    void (async () => {
      const [feed, gs] = await Promise.all([
        fetchStatusFeed(user.id).catch(() => null),
        fetchAllGroupStories(groupIdsKey ? groupIdsKey.split(",") : [], user.id).catch(() => ({} as Record<string, StatusGroup[]>)),
      ]);
      if (!active) return;
      const map: Record<string, StatusGroup> = {};
      feed?.groups.forEach((g) => { map[g.userId] = g; });
      setPeerStories(map);
      setGroupStories(gs);
    })();
    return () => { active = false; };
  }, [tab, user, groupIdsKey, flow]);

  const latestMine = myStories[0];
  const latestUrl = latestMine ? statusUrls[latestMine.media_path] ?? null : null;

  const filtered = useMemo(() => {
    if (!q.trim()) return chats;
    const s = q.toLowerCase();
    return chats.filter(
      (c) => c.name.toLowerCase().includes(s) || c.lastMessage.toLowerCase().includes(s),
    );
  }, [q]);

  return (
    <div ref={pageRef} className="min-h-screen flex flex-col bg-background pb-24">
      {/* Header */}
      <header
        className="px-4 pt-3 pb-2 sticky top-0 z-20"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-[24px] leading-none font-bold tracking-tight">{t("appName")}</h1>
          <div className="flex items-center gap-1 relative">
            <button
              className="p-2 rounded-full hover:bg-foreground/10 press"
              onClick={() => navigate({ to: tab === "status" ? "/status" : "/contacts" })}
              aria-label="new"
            >
              {tab === "status" ? <CameraIcon /> : <NewChatIcon />}
            </button>
            <button className="p-2 rounded-full hover:bg-foreground/10 press" onClick={() => setSearchOpen((v) => !v)} aria-label="search">
              <SearchIcon />
            </button>
            <button className="p-2 rounded-full hover:bg-foreground/10 press" onClick={() => setMenuOpen((v) => !v)} aria-label="menu">
              <DotsIcon />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-11 bg-popover text-popover-foreground shadow-lg rounded-lg py-2 min-w-44 z-30 border border-border anim-pop origin-top-right">
                <Link to="/new-group" className="block px-4 py-2 text-sm hover:bg-muted press" onClick={() => setMenuOpen(false)}>
                  {t("newGroup")}
                </Link>
                <Link to="/profile" className="block px-4 py-2 text-sm hover:bg-muted press" onClick={() => setMenuOpen(false)}>
                  Profile
                </Link>
                <Link to="/profile" hash="invite" className="block px-4 py-2 text-sm hover:bg-muted press" onClick={() => setMenuOpen(false)}>
                  {lang === "hi" ? "दोस्तों को आमंत्रित करें" : "Invite Friends"}
                </Link>
                <Link to="/settings" className="block px-4 py-2 text-sm hover:bg-muted press" onClick={() => setMenuOpen(false)}>
                  {t("settings")}
                </Link>
                <Link to="/settings/privacy" className="block px-4 py-2 text-sm hover:bg-muted press" onClick={() => setMenuOpen(false)}>
                  {t("privacy")}
                </Link>
                <Link to="/settings/security" className="block px-4 py-2 text-sm hover:bg-muted press" onClick={() => setMenuOpen(false)}>
                  Security
                </Link>
              </div>
            )}

          </div>
        </div>

        {searchOpen && (
          <div className="bg-foreground/10 rounded-full flex items-center px-3 py-1.5 mb-2 anim-fade">
            <SearchIcon size={16} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="bg-transparent outline-none px-2 py-1 text-sm flex-1 placeholder:text-current placeholder:opacity-60"
              style={{ color: "var(--color-header-foreground)" }}
            />
          </div>
        )}

        {/* Tabs */}
        <nav className="grid grid-cols-3 gap-2 pb-1">
          {(["chats", "status", "calls"] as Tab[]).map((tabKey) => (
            <button
              key={tabKey}
              onClick={() => setTab(tabKey)}
              className={`rounded-full py-2 text-sm font-semibold press transition-colors ${
                tab === tabKey ? "bg-primary text-primary-foreground shadow-sm" : "bg-foreground/5 hover:bg-foreground/10"
              }`}
            >
              {t(tabKey)}
            </button>
          ))}
        </nav>

      </header>

      {/* Body */}
      {tab === "chats" && (
        <ul key="chats" className="flex-1 anim-stagger">
          {user && (!q.trim() || "kothrix ai".includes(q.trim().toLowerCase())) && (
            <li key="kothrix-ai">
              <button
                onClick={() => setAiOpen(true)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-muted/60 hover:bg-muted/40 hover-lift press"
              >
                <img src="/icons/icon-192.png" alt="" className="w-[52px] h-[52px] rounded-full shrink-0" />
                <div className="flex-1 min-w-0 border-b border-border/60 pb-3 -mb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">kothrix AI</span>
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-primary/15 text-primary">AI</span>
                  </div>
                  <div className="text-sm text-muted-foreground truncate">
                    {lang === "hi" ? "कुछ भी पूछें — हिंदी, Hinglish, English…" : "Ask anything — Hindi, Hinglish, English…"}
                  </div>
                </div>
              </button>
              {aiOpen && <KothrixAI onClose={() => setAiOpen(false)} />}
            </li>
          )}
          {invites.map((iv) => (
            <li key={`inv-${iv.groupId}`} className="px-4 py-3 border-b border-border/60 bg-primary/5">
              <div className="text-sm font-semibold truncate inline-flex items-center gap-1.5 max-w-full"><Ic e="👥" size={15} className="shrink-0" /> {iv.name}</div>
              <div className="text-xs text-muted-foreground mb-2">
                {lang === "hi"
                  ? `${iv.invitedBy ? iv.invitedBy + " ने" : "किसी ने"} आपको ग्रुप में बुलाया है`
                  : `${iv.invitedBy ? iv.invitedBy + " invited" : "You're invited"} you to join this group`}
              </div>
              <div className="flex gap-2">
                <button
                  disabled={inviteBusy === iv.groupId}
                  onClick={async () => {
                    if (!user) return;
                    setInviteBusy(iv.groupId);
                    const { error } = await acceptInvite(iv.groupId, user.id);
                    setInviteBusy(null);
                    if (!error) void navigate({ to: "/group/$id", params: { id: iv.groupId } });
                    else reloadRef.current();
                  }}
                  className="flex-1 py-2 rounded-full text-sm font-semibold text-primary-foreground press disabled:opacity-60"
                  style={{ background: "var(--color-primary)" }}
                >
                  {lang === "hi" ? "स्वीकारें" : "Accept"}
                </button>
                <button
                  disabled={inviteBusy === iv.groupId}
                  onClick={async () => {
                    if (!user) return;
                    setInviteBusy(iv.groupId);
                    await declineInvite(iv.groupId, user.id);
                    setInviteBusy(null);
                    setInvites((l) => l.filter((x) => x.groupId !== iv.groupId));
                  }}
                  className="flex-1 py-2 rounded-full text-sm border border-border press disabled:opacity-60"
                >
                  {lang === "hi" ? "मना करें" : "Decline"}
                </button>
              </div>
            </li>
          ))}
          {groupConvos
            .filter((g) => !q.trim() || g.name.toLowerCase().includes(q.toLowerCase()) || g.lastMessage.toLowerCase().includes(q.toLowerCase()))
            .map((g) => (
              <li key={`g-${g.groupId}`}>
                <Link
                  to="/group/$id"
                  params={{ id: g.groupId }}
                  className="flex items-center gap-3 px-4 py-3 active:bg-muted/60 hover:bg-muted/40 hover-lift press"
                >
                  <StoryAvatar
                    name={g.name}
                    hue={140}
                    size={52}
                    src={g.avatar}
                    stories={groupStories[g.groupId]}
                    onOpenStories={() => setFlow(groupStories[g.groupId] ?? [])}
                    onOpenPhoto={() => setPhoto({ name: g.name, hue: 140, src: g.avatar })}
                  />
                  <div className="flex-1 min-w-0 border-b border-border/60 pb-3 -mb-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold truncate inline-flex items-center gap-1.5 max-w-full"><Ic e="👥" size={15} className="shrink-0" /> {g.name}</span>
                      <span className={`text-xs ${g.unread > 0 ? "text-primary font-semibold" : "text-muted-foreground"}`}>
                        {new Date(g.lastAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      {drafts[`grp:${g.groupId}`] ? (
                        <div className="text-sm truncate text-muted-foreground/80 italic"><span className="not-italic font-medium text-primary/80">{lang === "hi" ? "ड्राफ़्ट: " : "Draft: "}</span>{drafts[`grp:${g.groupId}`]}</div>
                      ) : (
                        <div className="text-sm truncate text-muted-foreground">{g.lastMessage || (lang === "hi" ? "ग्रुप बन गया" : "Group created")}</div>
                      )}
                      {g.unread > 0 && (
                        <span
                          className="min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold text-primary-foreground flex items-center justify-center anim-pop"
                          style={{ background: "var(--color-unread)" }}
                        >
                          {g.unread}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          {convos
            .filter((c) => !q.trim() || displayName(c.peerId, c.peerName).toLowerCase().includes(q.toLowerCase()) || c.lastMessage.toLowerCase().includes(q.toLowerCase()))
            .map((c) => (
              <li
                key={c.peerId}
                onPointerDown={() => startPress(c)}
                onPointerUp={cancelPress}
                onPointerLeave={cancelPress}
                onPointerCancel={cancelPress}
                onPointerMove={(e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) cancelPress(); }}
                onContextMenu={(e) => {
                  e.preventDefault();
                }}
                className="flex items-center"
              >
                <Link
                  to="/chat/$id"
                  params={{ id: c.peerId }}
                  className="flex-1 min-w-0 flex items-center gap-3 pl-4 pr-1 py-3 active:bg-muted/60 hover:bg-muted/40 hover-lift press"
                >
                  <StoryAvatar
                    name={displayName(c.peerId, c.peerName)}
                    hue={200}
                    size={52}
                    src={c.peerAvatar}
                    stories={peerStories[c.peerId] ? [peerStories[c.peerId]] : undefined}
                    onOpenStories={() => setFlow(peerStories[c.peerId] ? [peerStories[c.peerId]] : [])}
                    onOpenPhoto={() => setPhoto({ name: displayName(c.peerId, c.peerName), hue: 200, src: c.peerAvatar })}
                  />
                  <div className="flex-1 min-w-0 border-b border-border/60 pb-3 -mb-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold truncate">{displayName(c.peerId, c.peerName)}</span>
                      <span className={`text-xs ${c.unread > 0 ? "text-primary font-semibold" : "text-muted-foreground"}`}>
                        {new Date(c.lastAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      {drafts[`dm:${c.peerId}`] ? (
                        <div className="text-sm truncate text-muted-foreground/80 italic"><span className="not-italic font-medium text-primary/80">{lang === "hi" ? "ड्राफ़्ट: " : "Draft: "}</span>{drafts[`dm:${c.peerId}`]}</div>
                      ) : (
                        <div className="text-sm truncate text-muted-foreground">{c.lastMessage}</div>
                      )}
                      {c.unread > 0 && (
                        <span
                          className="min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold text-primary-foreground flex items-center justify-center anim-pop"
                          style={{ background: "var(--color-unread)" }}
                        >
                          {c.unread}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
                {deletingPeer?.peerId === c.peerId && (
                <button
                  type="button"
                  data-del="1"
                  aria-label={lang === "hi" ? "चैट हटाएँ" : "Delete chat"}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setDeleteArmed(true); }}
                  className="shrink-0 self-stretch px-3 press anim-fade text-muted-foreground"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M10 11v6M14 11v6" />
                  </svg>
                </button>
                )}
              </li>
            ))}
          {user && convosLoaded && convos.length === 0 && groupConvos.length === 0 && (
          <li className="flex flex-col items-center gap-4 px-4 py-12 text-center text-sm text-muted-foreground">
  <style>{`
    @keyframes cbFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
    @keyframes cbRing { 0% { box-shadow: 0 8px 20px color-mix(in oklab, var(--color-primary) 35%, transparent), 0 0 0 0 color-mix(in oklab, var(--color-primary) 40%, transparent); } 70% { box-shadow: 0 8px 20px color-mix(in oklab, var(--color-primary) 35%, transparent), 0 0 0 18px transparent; } 100% { box-shadow: 0 8px 20px color-mix(in oklab, var(--color-primary) 35%, transparent), 0 0 0 0 transparent; } }
    .cb-new-chat { animation: cbFloat 3s ease-in-out infinite, cbRing 2.4s ease-out infinite; transition: transform 150ms ease; }
    .cb-new-chat:active { transform: scale(0.92); animation-play-state: paused; }
    @media (prefers-reduced-motion: reduce) { .cb-new-chat { animation: none; } }
  `}</style>
  <Link
    to="/contacts"
    aria-label="Start new chat"
    className="cb-new-chat flex h-16 w-16 items-center justify-center rounded-full text-primary-foreground"
    style={{ background: "var(--color-primary)" }}
  >
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  </Link>
  <span>No chats yet. Tap + to start</span>
            </li>
          )}
          {!user && (
            <li className="px-4 py-4 text-center text-sm text-muted-foreground">
              <Link to="/login" className="text-primary font-semibold">Sign in with email</Link> to chat for real.
            </li>
          )}
          {q.trim() !== "" && convos.length === 0 && (
            <li className="text-center text-sm text-muted-foreground py-12">No chats found.</li>
          )}
          {filtered.map((c) => (
            <li key={c.id}>
              <Link
                to="/chat/$id"
                params={{ id: c.id }}
                className="flex items-center gap-3 px-4 py-3 active:bg-muted/60 hover:bg-muted/40 hover-lift press"
              >

                <Avatar name={c.name} hue={c.avatarHue} size={52} />
                <div className="flex-1 min-w-0 border-b border-border/60 pb-3 -mb-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold truncate">{c.name}</span>
                    <span className={`text-xs ${c.unread > 0 ? "text-primary font-semibold" : "text-muted-foreground"}`}>
                      {c.lastTime}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-0.5">
                    <span className={`text-sm truncate ${c.typing ? "text-primary italic" : "text-muted-foreground"}`}>
                      {c.typing ? t("typing") : c.lastMessage}
                    </span>
                    <div className="flex items-center gap-1.5 ml-2">
                      {c.muted && <MutedIcon />}
                      {c.pinned && <PinIcon />}
                      {c.unread > 0 && (
                        <span
                          className="text-xs font-semibold text-primary-foreground rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center"
                          style={{ background: "var(--color-unread)" }}
                        >
                          {c.unread}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {tab === "status" && (
        <div key="status" className="flex-1 anim-slide-up">

          {/* My status */}
          <button
            onClick={() => navigate({ to: "/status" })}
            className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/40 hover-lift press text-left"
          >
            <div className="relative">
              {latestMine ? (
                <div
                  className="rounded-full p-[2.5px]"
                  style={{ background: "conic-gradient(var(--color-primary), var(--color-accent), var(--color-primary))" }}
                >
                  <div className="rounded-full p-[2px] bg-background">
                    {!latestUrl ? (
                      <div className="w-[48px] h-[48px] rounded-full bg-muted" />
                    ) : latestMine.kind === "image" ? (
                      <img src={latestUrl} alt="" className="w-[48px] h-[48px] rounded-full object-cover" />
                    ) : (
                      <video src={latestUrl} muted playsInline className="w-[48px] h-[48px] rounded-full object-cover" />
                    )}
                  </div>
                </div>
              ) : (
                <Avatar name={profile?.username || "You"} hue={170} size={52} src={profile?.avatar_url} />
              )}
              <span
                className="absolute -bottom-0.5 -right-0.5 rounded-full bg-primary text-primary-foreground w-5 h-5 flex items-center justify-center text-sm font-bold border-2 border-background"
              >
                +
              </span>
            </div>
            <div>
              <div className="font-semibold">{t("myStatus")}</div>
              <div className="text-xs text-muted-foreground">
                {latestMine
                  ? `${myStories.length} update${myStories.length > 1 ? "s" : ""}${latestMine.caption ? ` · ${latestMine.caption}` : ""}`
                  : t("tapToAdd")}
              </div>
            </div>
          </button>

          <div className="px-4 py-2 text-xs uppercase tracking-wide text-muted-foreground font-semibold">
            {t("recentUpdates")}
          </div>
          <ul className="anim-stagger">
            {groups.length === 0 && (
              <li className="px-8 py-10 text-center text-sm text-muted-foreground">
                {lang === "hi" ? "अभी किसी का स्टेटस नहीं। जिनसे आपने चैट की है उनके स्टेटस यहाँ दिखेंगे।" : "No status updates yet. Updates from people you've chatted with show up here."}
              </li>
            )}
            {groups.map((g) => {
              const seen = g.allViewed || g.items.every((i) => viewedIds.has(i.id));
              return (
                <li key={g.userId}>
                  <button
                    onClick={() => setViewing(g)}
                    className="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-muted/40 hover-lift press"
                  >
                    <div
                      className="rounded-full p-[2.5px]"
                      style={{
                        background: seen
                          ? "var(--color-border)"
                          : "conic-gradient(var(--color-primary), var(--color-accent), var(--color-primary))",
                      }}
                    >
                      <div className="rounded-full p-[2px] bg-background">
                        <Avatar name={g.name} hue={hueFor(g.userId)} size={48} src={g.avatar} />
                      </div>
                    </div>
                    <div>
                      <div className="font-semibold">{g.name}</div>
                      <div className="text-xs text-muted-foreground">{timeAgo(g.latestAt, lang === "hi")}</div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          {viewing && (
            <StatusViewer
              name={viewing.name}
              avatar={viewing.avatar}
              items={viewing.items}
              urls={statusUrls}
              startIndex={Math.max(0, viewing.items.findIndex((i) => !viewedIds.has(i.id)))}
              hi={lang === "hi"}
              onViewed={(row) => {
                setViewedIds((prev) => (prev.has(row.id) ? prev : new Set(prev).add(row.id)));
                void markStatusViewed(row.id);
              }}
              onClose={() => setViewing(null)}
            />
          )}
        </div>
      )}

      {tab === "calls" && (
        <div key="calls" className="flex-1">
          {callLog.length === 0 ? (
            <div className="px-8 py-16 text-center text-muted-foreground">
              <div className="text-base font-semibold text-foreground mb-1">{lang === "hi" ? "अभी कोई कॉल नहीं" : "No calls yet"}</div>
              <p className="text-sm">{lang === "hi" ? "चैट में 📞 दबाकर वॉइस कॉल करें। हिस्ट्री इसी फ़ोन में रहती है।" : "Tap 📞 inside a chat to make a voice call. History is kept on this phone."}</p>
            </div>
          ) : (
            <>
              {selCalls.length > 0 && (
                <div className="sticky top-0 z-10 flex items-center gap-3 px-4 py-2.5 bg-background border-b border-border">
                  <button onClick={() => setSelCalls([])} className="text-sm press">{lang === "hi" ? "रद्द" : "Cancel"}</button>
                  <span className="flex-1 text-sm font-semibold">{selCalls.length} {lang === "hi" ? "चुने गए" : "selected"}</span>
                  <button
                    onClick={() => { removeCallLogs(selCalls); setSelCalls([]); }}
                    className="px-4 py-1.5 rounded-full bg-destructive text-white text-sm font-semibold press"
                  >
                    {lang === "hi" ? "हटाएँ" : "Delete"}
                  </button>
                </div>
              )}
              <ul className="anim-stagger">
                {callLog.map((c) => (
                  <li
                    key={c.id}
                    onPointerDown={() => {
                      callLongDone.current = false;
                      cancelCallPress();
                      callPress.current = setTimeout(() => {
                        callLongDone.current = true;
                        toggleSelCall(c.id);
                        try { navigator.vibrate?.(15); } catch { /* ignore */ }
                      }, 450);
                    }}
                    onPointerUp={cancelCallPress}
                    onPointerLeave={cancelCallPress}
                    onPointerCancel={cancelCallPress}
                    onContextMenu={(e) => e.preventDefault()}
                    onClickCapture={(e) => {
                      if (callLongDone.current) { e.stopPropagation(); e.preventDefault(); callLongDone.current = false; return; }
                      if (selCalls.length > 0) { e.stopPropagation(); e.preventDefault(); toggleSelCall(c.id); }
                    }}
                    className={`flex items-center gap-3 px-4 py-3 hover:bg-muted/40 hover-lift select-none ${selCalls.includes(c.id) ? "bg-primary/15" : ""}`}
                    style={{ WebkitTouchCallout: "none" }}
                  >
                    <Avatar name={c.name} hue={hueFor(c.name)} size={48} />
                    <div className="flex-1 min-w-0 border-b border-border/60 pb-3 -mb-3">
                      <div className={`font-semibold truncate ${c.kind === "missed" ? "text-destructive" : ""}`}>{c.name}</div>
                      <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <ArrowIcon direction={c.kind === "out" ? "outgoing" : c.kind === "in" ? "incoming" : "missed"} />
                        <span>
                          {c.video && <span className="inline-flex align-middle mr-1 opacity-80"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3.5l5 4v-11l-5 4Z"/></svg></span>}{formatCallTime(c.ts)}
                          {c.duration > 0 ? ` · ${formatDuration(c.duration)}` : c.kind === "out" ? ` · ${lang === "hi" ? "जवाब नहीं मिला" : "No answer"}` : c.kind === "missed" ? ` · ${lang === "hi" ? "मिस्ड" : "Missed"}` : ""}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => call.startCall(c.peerId, c.name, { video: c.video })}
                      disabled={call.phase !== "idle"}
                      className="p-2 rounded-full text-primary press disabled:opacity-40"
                      aria-label={c.video ? "Video call" : "Voice call"}
                    >
                      {c.video ? <VideoIcon /> : <PhoneIcon />}
                    </button>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => { if (confirm(lang === "hi" ? "कॉल हिस्ट्री साफ़ करें?" : "Clear call history?")) clearCallLog(); }}
                className="block mx-auto my-4 text-xs text-muted-foreground underline press"
              >
                {lang === "hi" ? "हिस्ट्री साफ़ करें" : "Clear history"}
              </button>
            </>
          )}
        </div>
      )}



      {/* Bottom navigation */}
      {flow && flow.length > 0 && user && (
        <StoryFlow groups={flow} myId={user.id} hi={lang === "hi"} onClose={() => setFlow(null)} />
      )}
      {photo && <PhotoViewer name={photo.name} hue={photo.hue} src={photo.src} onClose={() => setPhoto(null)} />}

      {navMounted && createPortal(
      <nav style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t border-border bg-background py-1.5">
        {[
          { label: lang === "hi" ? "चैट" : "Chats", icon: "chat", onClick: () => setTab("chats"), active: tab === "chats" },
          { label: lang === "hi" ? "स्टेटस" : "Status", icon: "camera", onClick: () => navigate({ to: "/status" }), active: false },
          { label: lang === "hi" ? "संपर्क" : "Contacts", icon: "users", onClick: () => navigate({ to: "/contacts" }), active: false },
          { label: "Profile", icon: "user", onClick: () => navigate({ to: "/profile" }), active: false },
        ].map((it) => (
          <button
            key={it.label}
            onClick={it.onClick}
            className={`flex flex-col items-center gap-0.5 py-1 press ${it.active ? "text-primary font-semibold" : "text-muted-foreground"}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {it.icon === "chat" && <path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12Z" />}
              {it.icon === "camera" && <><path d="M23 19V8a2 2 0 0 0-2-2h-3.2l-1.4-2H7.6L6.2 6H3a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2Z" /><circle cx="12" cy="13" r="4" /></>}
              {it.icon === "users" && <><circle cx="9" cy="8" r="3.5" /><path d="M2 20a7 7 0 0 1 14 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 20a7 7 0 0 0-3-5.7" /></>}
              {it.icon === "user" && <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>}
            </svg>
            <span className="text-[11px]">{it.label}</span>
          </button>
        ))}
      </nav>,
        document.body,
      )}

      {deletingPeer && deleteArmed && navMounted && createPortal(
        <div
          data-del="1"
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/30 anim-fade"
          onClick={() => { setDeleteArmed(false); setDeletingPeer(null); }}
        >
          <div
            className="liquid-glass w-full max-w-sm m-3 mb-6 rounded-3xl overflow-hidden anim-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 text-center text-sm text-muted-foreground truncate">
              {displayName(deletingPeer.peerId, deletingPeer.peerName)}
            </div>
            <button
              onClick={() => void confirmDeleteChat()}
              className="w-full px-4 py-3.5 text-sm font-semibold text-destructive press border-t border-white/20"
            >
              {lang === "hi" ? "यूज़र हटाएँ" : "Delete user"}
            </button>
            <button
              onClick={() => { setDeleteArmed(false); setDeletingPeer(null); }}
              className="w-full px-4 py-3.5 text-sm press border-t border-white/20"
            >
              {lang === "hi" ? "रद्द करें" : "Cancel"}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/* Icons */
function SearchIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
    </svg>
  );
}
function DotsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
  );
}
function MutedIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted-foreground">
      <path d="M9 11V8a3 3 0 1 1 6 0v3" /><rect x="5" y="11" width="14" height="10" rx="2"/>
    </svg>
  );
}
function PinIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="text-muted-foreground">
      <path d="M14 2l8 8-5 1-3 6-3-3-6 6-1-1 6-6-3-3 6-3 1-5z"/>
    </svg>
  );
}
function NewChatIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-3.5-7.1"/><path d="M16 3v6h6"/><path d="M12 8v6M9 11h6"/>
    </svg>
  );
}
function CameraIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M23 19V8a2 2 0 0 0-2-2h-3.2l-1.4-2H7.6L6.2 6H3a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2Z"/><circle cx="12" cy="13" r="4"/></svg>
  );
}
function PhoneIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8c1.4 2.7 3.6 4.9 6.3 6.3l2.1-2.1c.3-.3.7-.4 1.1-.3 1.2.4 2.5.6 3.9.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.4.2 2.7.6 3.9.1.4 0 .8-.3 1.1l-2.2 2.1Z"/></svg>;
}
function VideoIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3.5l5 4v-11l-5 4Z"/></svg>;
}
function ArrowIcon({ direction }: { direction: "incoming" | "outgoing" | "missed" }) {
  const color = direction === "missed" ? "var(--color-destructive)" : "var(--color-primary)";
  const rot = direction === "outgoing" ? 0 : 180;
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M7 17l10-10M17 7H8M17 7v9"/>
    </svg>
  );
}
