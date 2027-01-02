import { isLockText } from "@/lib/location-lock";
import { isSpoilerText } from "@/lib/spoiler";
import { isOnceText, oncePreview } from "@/lib/view-once";
import { supabase } from "@/integrations/supabase/client";
import { readCache, writeCache } from "@/lib/offline-cache";
import { decryptFile, decryptMessage, decryptMessages, encryptFile, isE2eeText, isE2eePath, E2EE_FILE_EXT, LOCKED_TEXT } from "@/lib/e2ee";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MSG_COLS =
  "id, sender_id, receiver_id, message_text, created_at, reply_to_id, attachment_path, attachment_name, attachment_type, read_at, deleted_for_everyone";

export interface DbMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  message_text: string;
  created_at: string;
  reply_to_id: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  read_at: string | null;
  deleted_for_everyone: boolean;
  /** set client-side: text was end-to-end encrypted (message_text is then the decrypted text, or a locked placeholder) */
  e2ee?: boolean;
  /** original ciphertext, kept only while the message could not be decrypted yet */
  e2eeRaw?: string;
}

export interface Conversation {
  peerId: string;
  peerName: string;
  peerAvatar: string | null;
  lastMessage: string;
  lastAt: string;
  unread: number;
}

async function hiddenIds(): Promise<Set<string>> {
  const hidden = new Set<string>();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from("message_hidden")
      .select("message_id")
      .range(offset, offset + 999);
    if (error || !data) break;
    for (const row of data) hidden.add(row.message_id);
    if (data.length < 1000) break;
  }
  return hidden;
}

export function previewOf(m: Pick<DbMessage, "message_text" | "attachment_type" | "attachment_name" | "deleted_for_everyone">) {
  if (m.deleted_for_everyone) return "🚫 This message was deleted";
  if (isE2eeText(m.message_text)) return LOCKED_TEXT;
  if (isLockText(m.message_text)) return "📍 Location-locked message";
  if (isOnceText(m.message_text)) return oncePreview(m.message_text);
  if (isSpoilerText(m.message_text)) return m.attachment_type?.startsWith("image/") ? "🫥 Spoiler photo" : "🫥 Spoiler message";
  if (m.attachment_type?.startsWith("audio/")) return "🎤 Voice message";
  if (m.attachment_type?.startsWith("image/")) return "📷 " + (m.message_text || "Photo");
  if (m.attachment_type?.startsWith("video/")) return "🎥 " + (m.message_text || "Video");
  if (m.attachment_type) return "📄 " + (m.attachment_name || "File");
  return m.message_text;
}

export interface MiniProfile {
  id: string;
  username: string | null;
  avatar_url: string | null;
}

/** Names/photos of other people. Direct reads of `profiles` are blocked by RLS (02_privacy.sql);
 *  this RPC returns them and applies each person's privacy settings (e.g. profile photo). */
export async function fetchProfilesByIds(ids: string[]): Promise<Map<string, MiniProfile>> {
  const out = new Map<string, MiniProfile>();
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return out;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase as any).rpc("get_visible_profiles", { ids: unique });
  for (const row of (data ?? []) as MiniProfile[]) out.set(row.id, row);
  return out;
}

export async function fetchConversations(userId: string): Promise<Conversation[]> {
  const [{ data: msgs, error }, hidden] = await Promise.all([
    supabase.from("messages").select(MSG_COLS).order("created_at", { ascending: false }).limit(500),
    hiddenIds(),
  ]);
  if (error || !msgs) return readCache<Conversation[]>(userId, "convos") ?? []; // offline: last known list

  // save recent messages of every chat, so chats that weren't opened can still be read offline
  const recent = new Map<string, DbMessage[]>();
  for (const m of msgs as DbMessage[]) {
    if (hidden.has(m.id)) continue;
    const peer = m.sender_id === userId ? m.receiver_id : m.sender_id;
    const list = recent.get(peer) ?? [];
    if (list.length < 50) recent.set(peer, [...list, m]);
  }
  for (const [peer, rows] of recent) cacheRows(userId, peer, rows);

  const byPeer = new Map<string, DbMessage>();
  const unread = new Map<string, number>();
  const clearedPeers = new Map<string, DbMessage>();
  for (const m of msgs as DbMessage[]) {
    const peer = m.sender_id === userId ? m.receiver_id : m.sender_id;
    if (hidden.has(m.id)) {
      if (!clearedPeers.has(peer)) clearedPeers.set(peer, m);
      continue;
    }
    if (!byPeer.has(peer)) byPeer.set(peer, m);
    if (m.receiver_id === userId && !m.read_at && !m.deleted_for_everyone) {
      unread.set(peer, (unread.get(peer) ?? 0) + 1);
    }
  }
  const clearedOnly = new Set<string>();
  for (const [peer, m] of clearedPeers) {
    if (!byPeer.has(peer)) {
      byPeer.set(peer, m);
      clearedOnly.add(peer);
    }
  }
  const peerIds = [...byPeer.keys()];
  if (peerIds.length === 0) return [];
  const sealedPeers = new Set(peerIds.filter((id) => isE2eeText(byPeer.get(id)?.message_text)));
  // decrypt the one message shown per chat (needs keys on this device; otherwise the preview says "Encrypted message")
  await Promise.all(peerIds.map(async (id) => {
    const m = byPeer.get(id);
    if (m && isE2eeText(m.message_text)) byPeer.set(id, await decryptMessage(userId, m));
  }));

  const profilesById = await fetchProfilesByIds(peerIds);

  const list = peerIds.flatMap((peerId) => {
    const message = byPeer.get(peerId);
    if (!message) return [];
    const profile = profilesById.get(peerId);
    return [{
      peerId,
      peerName: profile?.username || "Unknown",
      peerAvatar: profile?.avatar_url ?? null,
      lastMessage: clearedOnly.has(peerId) ? "" : previewOf(message),
      lastAt: message.created_at,
      unread: unread.get(peerId) ?? 0,
    }];
  });
  // keep a copy for instant / offline opening (previews of encrypted chats are NOT stored in readable form)
  writeCache(userId, "convos", list.map((c) => (sealedPeers.has(c.peerId) ? { ...c, lastMessage: LOCKED_TEXT } : c)));
  return list;
}

/** Last known chat list, for showing something immediately at start-up. */
export const cachedConversations = (userId: string): Conversation[] | null => readCache<Conversation[]>(userId, "convos");

/** Adds messages (as stored on the server, so still encrypted) to the copy of a chat kept on this phone. */
export function cacheRows(userId: string, peerId: string, rows: DbMessage[]): void {
  const byId = new Map((readCache<DbMessage[]>(userId, `thread:${peerId}`) ?? []).map((m) => [m.id, m]));
  for (const m of rows) byId.set(m.id, m);
  writeCache(userId, `thread:${peerId}`, [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-150));
}

/** Last known messages of a chat (encrypted ones are stored as ciphertext and opened here). */
export async function cachedThread(userId: string, peerId: string): Promise<DbMessage[]> {
  const raw = readCache<DbMessage[]>(userId, `thread:${peerId}`) ?? [];
  return decryptMessages(userId, raw);
}

export const threadDebug = { rows: 0, hidden: 0, err: "" };

/** `strict`: on a failed request throw instead of returning the cached copy (used for background refreshes that must not replace newer on-screen messages with old ones). */
export async function fetchThread(userId: string, peerId: string, opts: { strict?: boolean } = {}): Promise<DbMessage[]> {
  const [{ data, error }, hidden] = await Promise.all([
    supabase
      .from("messages")
      .select(MSG_COLS)
      .or(
        `and(sender_id.eq.${userId},receiver_id.eq.${peerId}),and(sender_id.eq.${peerId},receiver_id.eq.${userId})`,
      )
      .order("created_at", { ascending: true })
      .limit(500),
    hiddenIds(),
  ]);
  if (error || !data) {
    if (opts.strict) throw new Error(error?.message ?? "offline");
    return cachedThread(userId, peerId);
  } // offline / server unreachable: show what we had
  const rows = (data as DbMessage[]) ?? [];
  const visible = rows.filter((m) => !hidden.has(m.id));
  writeCache(userId, `thread:${peerId}`, visible.slice(-150));
  const shown = await decryptMessages(userId, visible);
  threadDebug.rows = rows.length;
  threadDebug.hidden = rows.length - shown.length;
  threadDebug.err = error ? error.message : "";
  return shown;
}

export async function sendDbMessage(
  userId: string,
  peerId: string,
  text: string,
  extra: { id?: string; reply_to_id?: string | null; attachment_path?: string; attachment_name?: string; attachment_type?: string } = {},
) {
  return supabase
    .from("messages")
    .insert({ sender_id: userId, receiver_id: peerId, message_text: text, ...extra })
    .select(MSG_COLS)
    .maybeSingle();
}

/** With `encryptFor` (the other person's id) the file is end-to-end encrypted first when keys exist on both sides (file name on the server then is random + ".e2e"). */
export async function uploadAttachment(userId: string, file: File, encryptFor?: string) {
  const sealed = encryptFor ? await encryptFile(encryptFor, file).catch(() => null) : null;
  const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
  const path = sealed ? `${userId}/${crypto.randomUUID()}${E2EE_FILE_EXT}` : `${userId}/${crypto.randomUUID()}-${safe}`;
  const body = sealed ?? file;
  const { error } = await supabase.storage
    .from("chat-media")
    .upload(path, body, { contentType: sealed ? "application/octet-stream" : file.type || "application/octet-stream" });
  if (error) throw error;
  return path;
}

const blobCache = new Map<string, string>();
async function decryptedUrl(path: string, peerId: string): Promise<string | null> {
  const hit = blobCache.get(path);
  if (hit) return hit;
  const signed = await signedAttachmentUrl(path);
  if (!signed) return null;
  try {
    const res = await fetch(signed);
    if (!res.ok) return null;
    const blob = await decryptFile(peerId, await res.arrayBuffer());
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    blobCache.set(path, u);
    return u;
  } catch {
    return null;
  }
}

const urlCache = new Map<string, { url: string; expiresAt: number }>();
const pendingUrlRequests = new Map<string, Promise<string | null>>();
/** For encrypted files (".e2e") pass the other person's id: the file is downloaded and opened on this phone. */
export async function attachmentUrl(path: string, peerId?: string): Promise<string | null> {
  if (isE2eePath(path)) return peerId ? decryptedUrl(path, peerId) : null;
  return signedAttachmentUrl(path);
}
export async function signedAttachmentUrl(path: string): Promise<string | null> {
  const now = Date.now();
  const cached = urlCache.get(path);
  if (cached && cached.expiresAt > now + 30_000) return cached.url;
  const pending = pendingUrlRequests.get(path);
  if (pending) return pending;

  const request = supabase.storage
    .from("chat-media")
    .createSignedUrl(path, 3600)
    .then(({ data }) => {
      if (!data?.signedUrl) return null;
      urlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + 55 * 60 * 1000 });
      if (urlCache.size > 500) {
        for (const [cachedPath, entry] of urlCache) {
          if (entry.expiresAt <= Date.now() || urlCache.size > 400) urlCache.delete(cachedPath);
        }
      }
      return data.signedUrl;
    })
    .finally(() => pendingUrlRequests.delete(path));
  pendingUrlRequests.set(path, request);
  return request;
}

export async function markThreadRead(userId: string, peerId: string) {
  return supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("receiver_id", userId)
    .eq("sender_id", peerId)
    .is("read_at", null);
}

export async function hideMessageForMe(id: string) {
  return supabase
    .from("message_hidden")
    .upsert({ message_id: id }, { onConflict: "user_id,message_id", ignoreDuplicates: true });
}

/** Hide the complete thread for the signed-in user without deleting shared messages. */
export async function clearChatForMe(userId: string, peerId: string) {
  const threadIds: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from("messages")
      .select("id")
      .or(
        `and(sender_id.eq.${userId},receiver_id.eq.${peerId}),and(sender_id.eq.${peerId},receiver_id.eq.${userId})`,
      )
      .order("created_at", { ascending: true })
      .range(offset, offset + 999);
    if (error) return { error, ids: [] as string[] };
    threadIds.push(...(data ?? []).map((message) => message.id));
    if (!data || data.length < 1000) break;
  }

  const hiddenIds = new Set<string>();
  for (let i = 0; i < threadIds.length; i += 500) {
    const batch = threadIds.slice(i, i + 500);
    const { data, error } = await supabase
      .from("message_hidden")
      .select("message_id")
      .in("message_id", batch);
    if (error) return { error, ids: [] as string[] };
    for (const row of data ?? []) hiddenIds.add(row.message_id);
  }

  const idsToHide = threadIds.filter((id) => !hiddenIds.has(id));
  for (let i = 0; i < idsToHide.length; i += 200) {
    const { error } = await supabase
      .from("message_hidden")
      .upsert(idsToHide.slice(i, i + 200).map((message_id) => ({ message_id })), {
        onConflict: "user_id,message_id",
        ignoreDuplicates: true,
      });
    if (error) return { error, ids: [] as string[] };
  }
  return { error: null, ids: threadIds };
}

export async function deleteForEveryone(id: string) {
  return supabase.from("messages").update({ deleted_for_everyone: true }).eq("id", id);
}

/** Kept for compatibility; message removal is now scoped to the current user. */
export async function deleteDbMessage(id: string) {
  return hideMessageForMe(id);
}

export async function deleteConversation(userId: string, peerId: string) {
  const { error } = await clearChatForMe(userId, peerId);
  return { error };
}

export async function isBlockedByMe(peerId: string) {
  const { data } = await supabase.from("user_blocks").select("blocked_id").eq("blocked_id", peerId).maybeSingle();
  return !!data;
}
export async function blockUser(peerId: string) {
  return supabase.from("user_blocks").insert({ blocked_id: peerId });
}
export async function unblockUser(peerId: string) {
  return supabase.from("user_blocks").delete().eq("blocked_id", peerId);
}
export interface ReportedMessage { from: string; at: string; text: string }

/** The messages are sent readable (not encrypted) because the reporter chose to share them. */
export async function reportUser(peerId: string, reason: string, last5: ReportedMessage[] = []) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const table = () => (supabase as any).from("user_reports");
  const res = await table().insert({ reported_id: peerId, reason, last_5_messages: last5 });
  // before SQL 39 the column doesn't exist: still file the report
  if (res.error && /last_5_messages/.test(res.error.message)) {
    const plain = await table().insert({ reported_id: peerId, reason });
    return { error: plain.error, withMessages: false };
  }
  return { error: res.error, withMessages: true };
}

export interface Reaction { message_id: string; user_id: string; emoji: string }

export async function fetchReactions(messageIds: string[]): Promise<Reaction[]> {
  if (messageIds.length === 0) return [];
  const { data } = await supabase.from("message_reactions").select("message_id, user_id, emoji").in("message_id", messageIds);
  return (data as Reaction[]) ?? [];
}

export async function setReaction(messageId: string, userId: string, emoji: string) {
  return supabase.from("message_reactions").upsert({ message_id: messageId, user_id: userId, emoji }, { onConflict: "message_id,user_id" });
}

export async function removeReaction(messageId: string, userId: string) {
  return supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", userId);
}

export interface Pin { message_id: string; pinned_by: string; created_at: string }

export async function fetchPins(messageIds: string[]): Promise<Pin[]> {
  if (messageIds.length === 0) return [];
  const { data } = await supabase.from("message_pins").select("message_id, pinned_by, created_at").in("message_id", messageIds);
  return (data as Pin[]) ?? [];
}
export async function pinMessage(messageId: string) {
  return supabase
    .from("message_pins")
    .upsert({ message_id: messageId }, { onConflict: "message_id,pinned_by", ignoreDuplicates: true });
}
export async function unpinMessage(messageId: string, userId: string) {
  return supabase.from("message_pins").delete().eq("message_id", messageId).eq("pinned_by", userId);
}


/**
 * Merge a freshly fetched thread into what's on screen: server rows win, but messages that are still
 * sending / failed (not on the server yet) are kept, so a background refetch never wipes an unsent message.
 */
export function mergeThread<T extends { id: string; created_at: string; deliveryState?: string }>(prev: T[], server: T[]): T[] {
  const ids = new Set(server.map((m) => m.id));
  const local = prev.filter((m) => m.deliveryState && !ids.has(m.id));
  if (local.length === 0) return server;
  return [...server, ...local].sort((a, b) => a.created_at.localeCompare(b.created_at));
}
