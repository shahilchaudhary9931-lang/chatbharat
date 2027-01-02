// Group chat data layer. Tables: groups, group_members, group_messages (05_groups.sql).
import { isLockText } from "@/lib/location-lock";
import { isSpoilerText } from "@/lib/spoiler";
import { isPollText, pollPreview } from "@/lib/group-poll";
import { supabase } from "@/integrations/supabase/client";
import { readCache, writeCache } from "@/lib/offline-cache";
import { openGroupMessage, sealGroupText } from "@/lib/group-e2ee";
import { fetchProfilesByIds, type MiniProfile } from "@/lib/chat-db";

// The generated Database types don't know the group tables yet, so use a loosely typed handle.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface GroupMessage {
  id: string;
  group_id: string;
  sender_id: string;
  message_text: string;
  created_at: string;
  reply_to_id?: string | null;
  attachment_path?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  deliveryState?: "sending" | "queued" | "failed";
}

export interface GroupMember {
  user_id: string;
  role: "admin" | "member";
  status: "invited" | "active";
  name: string;
  avatar: string | null;
}

export interface GroupInfo {
  id: string;
  name: string;
  created_by: string;
  avatar_url: string | null;
  about: string | null;
  about_until: string | null;
  about_show: boolean;
  members: GroupMember[];
}

export interface GroupConversation {
  groupId: string;
  name: string;
  avatar: string | null;
  lastMessage: string;
  lastAt: string;
  unread: number;
}

export interface GroupInvite {
  groupId: string;
  name: string;
  invitedBy: string;
}

export const MAX_GROUP_MEMBERS = 50;

/** One-line label for a message that is only a file. */
export const attachmentLabel = (type?: string | null) =>
  type?.startsWith("image/") ? "📷 Photo" : type?.startsWith("video/") ? "🎥 Video" : type?.startsWith("audio/") ? "🎤 Voice message" : "📎 File";

const MSG_COLS_BASE = "id, group_id, sender_id, message_text, created_at, reply_to_id";
const MSG_COLS_V2 = MSG_COLS_BASE + ", attachment_path, attachment_name, attachment_type";
// Falls back to the old column list if 18_group_voice.sql has not been run yet.
let voiceCols = true;
const msgCols = () => (voiceCols ? MSG_COLS_V2 : MSG_COLS_BASE);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function withCols<T extends { error?: any }>(run: (cols: string) => PromiseLike<T>): Promise<T> {
  const r = await run(msgCols());
  if (r.error && voiceCols && /attachment_/i.test(String(r.error.message ?? ""))) { voiceCols = false; return run(msgCols()); }
  return r;
}

// ---- "read up to" markers (local to this phone) ----
const readKey = (gid: string) => `cw_group_read_${gid}`;
export function markGroupRead(groupId: string) {
  try {
    localStorage.setItem(readKey(groupId), new Date().toISOString());
  } catch {
    /* ignore */
  }
}
function readAt(groupId: string): string {
  try {
    return localStorage.getItem(readKey(groupId)) || "";
  } catch {
    return "";
  }
}

export async function createGroup(name: string, memberIds: string[]): Promise<{ id: string | null; error: string }> {
  const { data, error } = await db.from("groups").insert({ name: name.trim() }).select("id").single();
  if (error || !data) return { id: null, error: (error?.message as string) || "Couldn't create group" };
  const id = data.id as string;
  if (memberIds.length > 0) {
    const { error: mErr } = await db
      .from("group_members")
      .insert(memberIds.map((user_id) => ({ group_id: id, user_id })));
    if (mErr) return { id, error: mErr.message as string };
  }
  return { id, error: "" };
}

export async function fetchMyGroups(userId: string): Promise<GroupConversation[]> {
  const { data, error } = await db
    .from("group_members")
    .select("group_id, groups(id, name, avatar_url)")
    .eq("user_id", userId)
    .eq("status", "active");
  if (error || !data) throw new Error("offline"); // the caller keeps the saved list
  const groups = (data as { group_id: string; groups: { id: string; name: string; avatar_url: string | null } | null }[])
    .filter((r) => r.groups)
    .map((r) => r.groups as { id: string; name: string; avatar_url: string | null });
  if (groups.length === 0) return [];

  const ids = groups.map((g) => g.id);
  const { data: msgs, error: msgError } = await withCols((cols) => db
    .from("group_messages")
    .select(cols)
    .in("group_id", ids)
    .order("created_at", { ascending: false })
    .limit(400));
  if (msgError) throw new Error("offline");
  const rows = (msgs ?? []) as GroupMessage[];

  const last = new Map<string, GroupMessage>();
  const unread = new Map<string, number>();
  for (const m of rows) {
    if (!last.has(m.group_id)) last.set(m.group_id, m);
    if (m.sender_id !== userId && m.created_at > readAt(m.group_id)) {
      unread.set(m.group_id, (unread.get(m.group_id) ?? 0) + 1);
    }
  }

  for (const [gid, m] of last) last.set(gid, await openGroupMessage(m));

  const senders = await fetchProfilesByIds(Array.from(last.values()).map((m) => m.sender_id));
  const { data: created } = await db.from("groups").select("id, created_at").in("id", ids);
  const createdAt = new Map(((created ?? []) as { id: string; created_at: string }[]).map((g) => [g.id, g.created_at]));

  return groups.map((g) => {
    const m = last.get(g.id);
    const who = m ? (m.sender_id === userId ? "You" : senders.get(m.sender_id)?.username || "Someone") : "";
    return {
      groupId: g.id,
      name: g.name,
      avatar: g.avatar_url ?? null,
      lastMessage: m ? `${who}: ${isLockText(m.message_text) ? "📍 Location-locked message" : isSpoilerText(m.message_text) ? "🫥 Spoiler message" : isPollText(m.message_text) ? pollPreview(m.message_text) : m.message_text || (m.attachment_path ? attachmentLabel(m.attachment_type) : "")}` : "",
      lastAt: m?.created_at ?? createdAt.get(g.id) ?? new Date(0).toISOString(),
      unread: unread.get(g.id) ?? 0,
    };
  });
}

export async function fetchMyInvites(userId: string): Promise<GroupInvite[]> {
  const { data, error } = await db
    .from("group_members")
    .select("group_id, groups(id, name, created_by)")
    .eq("user_id", userId)
    .eq("status", "invited");
  if (error || !data) return [];
  const rows = (data as { group_id: string; groups: { id: string; name: string; created_by: string } | null }[]).filter((r) => r.groups);
  if (rows.length === 0) return [];
  const profs = await fetchProfilesByIds(rows.map((r) => r.groups!.created_by)).catch(() => new Map<string, MiniProfile>());
  return rows.map((r) => ({
    groupId: r.group_id,
    name: r.groups!.name,
    invitedBy: profs.get(r.groups!.created_by)?.username || "",
  }));
}

export async function acceptInvite(groupId: string, userId: string) {
  const { error } = await db.from("group_members").update({ status: "active" }).eq("group_id", groupId).eq("user_id", userId);
  return { error: error ? (error.message as string) : "" };
}

export async function declineInvite(groupId: string, userId: string) {
  const { error } = await db.from("group_members").delete().eq("group_id", groupId).eq("user_id", userId);
  return { error: error ? (error.message as string) : "" };
}

export async function fetchGroup(groupId: string): Promise<GroupInfo | null> {
  const [{ data: g, error }, { data: mem, error: memError }] = await Promise.all([
    db.from("groups").select("id, name, created_by, avatar_url, about, about_until, about_show").eq("id", groupId).maybeSingle(),
    db.from("group_members").select("user_id, role, status").eq("group_id", groupId),
  ]);
  if (error || memError) return cachedGroup(groupId); // offline
  if (!g) return null;
  const members = (mem ?? []) as { user_id: string; role: "admin" | "member"; status?: "invited" | "active" }[];
  const profs = await fetchProfilesByIds(members.map((m) => m.user_id));
  const info: GroupInfo = {
    id: g.id,
    name: g.name,
    created_by: g.created_by,
    avatar_url: g.avatar_url ?? null,
    about: g.about ?? null,
    about_until: g.about_until ?? null,
    about_show: g.about_show !== false,
    members: members
      .map((m) => {
        const p: MiniProfile | undefined = profs.get(m.user_id);
        return { user_id: m.user_id, role: m.role, status: m.status ?? "active", name: p?.username || "Unknown", avatar: p?.avatar_url ?? null };
      })
      .sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin") || a.name.localeCompare(b.name)),
  };
  writeCache("g", `info:${groupId}`, info);
  return info;
}

// group copies are cleared on sign-out together with the other caches; messages stay encrypted in them
export const cachedGroup = (groupId: string) => readCache<GroupInfo>("g", `info:${groupId}`);
export function cachedGroupThread(groupId: string): Promise<GroupMessage[]> {
  return Promise.all((readCache<GroupMessage[]>("g", `thread:${groupId}`) ?? []).map(openGroupMessage));
}
export function cacheGroupRow(m: GroupMessage): void {
  const rows = (readCache<GroupMessage[]>("g", `thread:${m.group_id}`) ?? []).filter((x) => x.id !== m.id);
  writeCache("g", `thread:${m.group_id}`, [...rows, m].slice(-150));
}

/** `strict`: throw when offline, for background refreshes that must not replace newer on-screen messages. */
export async function fetchGroupThread(groupId: string, opts: { strict?: boolean } = {}): Promise<GroupMessage[]> {
  const { data, error } = await withCols((cols) => db
    .from("group_messages")
    .select(cols)
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .limit(500));
  if (error || !data) {
    if (opts.strict) throw new Error("offline");
    return cachedGroupThread(groupId);
  }
  const rows = (data as GroupMessage[]).reverse();
  writeCache("g", `thread:${groupId}`, rows.slice(-150));
  return Promise.all(rows.map(openGroupMessage));
}

export async function sendGroupMessage(
  groupId: string,
  id: string,
  text: string,
  replyToId?: string | null,
  attachment?: { path: string; name: string; type: string } | null,
) {
  // Only ciphertext goes to the server. (Before SQL 34 is run there are no group keys yet: send as before.)
  let wire = text;
  if (text) {
    const sealed = await sealGroupText(groupId, text);
    if ("wire" in sealed) wire = sealed.wire;
    else if (sealed.error !== "no_sql") return { data: null, error: sealed.error as string };
  }
  const { data, error } = await withCols((cols) => db
    .from("group_messages")
    .insert({
      id, group_id: groupId, message_text: wire,
      ...(replyToId ? { reply_to_id: replyToId } : {}),
      ...(attachment ? { attachment_path: attachment.path, attachment_name: attachment.name, attachment_type: attachment.type } : {}),
    })
    .select(cols)
    .maybeSingle());
  // the screen keeps the readable text
  return { data: data ? ({ ...(data as GroupMessage), message_text: text }) : null, error: error ? (error.message as string) : "" };
}

export async function deleteGroupMessage(id: string) {
  const { error } = await db.from("group_messages").delete().eq("id", id);
  return { error: error ? (error.message as string) : "" };
}

export async function addGroupMembers(groupId: string, userIds: string[]) {
  if (userIds.length === 0) return { error: "" };
  const { error } = await db
    .from("group_members")
    .upsert(userIds.map((user_id) => ({ group_id: groupId, user_id })), {
      onConflict: "group_id,user_id",
      ignoreDuplicates: true,
    });
  return { error: error ? (error.message as string) : "" };
}

export async function removeGroupMember(groupId: string, userId: string) {
  const { error } = await db.from("group_members").delete().eq("group_id", groupId).eq("user_id", userId);
  return { error: error ? (error.message as string) : "" };
}

export async function renameGroup(groupId: string, name: string) {
  const { error } = await db.from("groups").update({ name: name.trim() }).eq("id", groupId);
  return { error: error ? (error.message as string) : "" };
}

export async function deleteGroup(groupId: string) {
  const { error } = await db.from("groups").delete().eq("id", groupId);
  return { error: error ? (error.message as string) : "" };
}

export interface GroupReaction {
  message_id: string;
  user_id: string;
  emoji: string;
}

export async function fetchGroupReactions(groupId: string): Promise<GroupReaction[]> {
  const { data } = await db.from("group_message_reactions").select("message_id, user_id, emoji").eq("group_id", groupId);
  return ((data ?? []) as GroupReaction[]);
}

export async function setGroupReaction(groupId: string, messageId: string, userId: string, emoji: string) {
  const { error } = await db
    .from("group_message_reactions")
    .upsert({ group_id: groupId, message_id: messageId, user_id: userId, emoji }, { onConflict: "message_id,user_id" });
  return { error: error ? (error.message as string) : "" };
}

export async function removeGroupReaction(messageId: string, userId: string) {
  const { error } = await db.from("group_message_reactions").delete().eq("message_id", messageId).eq("user_id", userId);
  return { error: error ? (error.message as string) : "" };
}

export async function fetchHiddenIds(groupId: string, userId: string): Promise<string[]> {
  const { data } = await db.from("group_message_hidden").select("message_id").eq("group_id", groupId).eq("user_id", userId);
  return ((data ?? []) as { message_id: string }[]).map((r) => r.message_id);
}

export async function hideGroupMessage(groupId: string, messageId: string, userId: string) {
  const { error } = await db.from("group_message_hidden").insert({ group_id: groupId, message_id: messageId, user_id: userId });
  return { error: error ? (error.message as string) : "" };
}

export async function updateGroupProfile(
  groupId: string,
  patch: { avatar_url?: string | null; about?: string | null; about_until?: string | null; about_show?: boolean },
) {
  const { error } = await db.from("groups").update(patch).eq("id", groupId);
  return { error: error ? (error.message as string) : "" };
}

/** Shrinks a picked photo to a small square JPEG data URL (keeps group lists fast). */
export function photoToDataUrl(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error("no canvas")); return; }
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

export const MAX_GROUP_ADMINS = 3;

export async function setMemberRole(groupId: string, userId: string, role: "admin" | "member") {
  const { error } = await db.from("group_members").update({ role }).eq("group_id", groupId).eq("user_id", userId);
  return { error: error ? (error.message as string) : "" };
}

export async function fetchStoryHidden(groupId: string): Promise<string[]> {
  const { data } = await db.from("group_story_hidden").select("user_id").eq("group_id", groupId);
  return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id);
}

export async function setStoryHidden(groupId: string, userId: string, hidden: boolean) {
  const { error } = hidden
    ? await db.from("group_story_hidden").insert({ group_id: groupId, user_id: userId })
    : await db.from("group_story_hidden").delete().eq("group_id", groupId).eq("user_id", userId);
  return { error: error ? (error.message as string) : "" };
}

export interface InvitePreview {
  groupId: string;
  name: string;
  avatar: string | null;
  members: number;
}

/** Admin only: the current invite token (created on first use). */
export async function getGroupInviteToken(groupId: string): Promise<string | null> {
  const { data, error } = await db.rpc("get_group_invite_token", { _group: groupId });
  return error ? null : (data as string);
}

/** Admin only: closes the old link and makes a new one. */
export async function resetGroupInviteToken(groupId: string): Promise<string | null> {
  const { data, error } = await db.rpc("reset_group_invite_token", { _group: groupId });
  return error ? null : (data as string);
}

export async function previewGroupInvite(token: string): Promise<InvitePreview | null> {
  const { data, error } = await db.rpc("preview_group_invite", { _token: token });
  const row = (Array.isArray(data) ? data[0] : data) as { group_id: string; name: string; avatar_url: string | null; members: number } | undefined;
  if (error || !row) return null;
  return { groupId: row.group_id, name: row.name, avatar: row.avatar_url, members: Number(row.members) };
}

export async function joinGroupByToken(token: string): Promise<{ groupId: string | null; error: string }> {
  const { data, error } = await db.rpc("join_group_by_token", { _token: token });
  return error ? { groupId: null, error: error.message } : { groupId: data as string, error: "" };
}

// ---- pinned decision/plan strip + seen-by (24_group_context.sql). All calls fail soft if the SQL isn't run yet. ----
export interface GroupPin { group_id: string; message_id: string; pinned_by: string; created_at: string }
export interface GroupRead { group_id: string; user_id: string; last_read_at: string }

export const groupReadAt = (groupId: string) => readAt(groupId);

export async function fetchGroupPins(groupId: string): Promise<GroupPin[]> {
  const { data, error } = await db.from("group_pins").select("*").eq("group_id", groupId).order("created_at", { ascending: false });
  return error ? [] : ((data ?? []) as GroupPin[]);
}
export async function pinGroupMessage(groupId: string, messageId: string): Promise<string> {
  const { error } = await db.from("group_pins").insert({ group_id: groupId, message_id: messageId });
  return error ? String(error.message ?? "error") : "";
}
export async function unpinGroupMessage(groupId: string, messageId: string): Promise<string> {
  const { error } = await db.from("group_pins").delete().eq("group_id", groupId).eq("message_id", messageId);
  return error ? String(error.message ?? "error") : "";
}
export async function fetchGroupReads(groupId: string): Promise<GroupRead[]> {
  const { data, error } = await db.from("group_reads").select("*").eq("group_id", groupId);
  return error ? [] : ((data ?? []) as GroupRead[]);
}
export async function touchGroupRead(groupId: string, userId: string): Promise<void> {
  await db.from("group_reads").upsert({ group_id: groupId, user_id: userId, last_read_at: new Date().toISOString() }, { onConflict: "group_id,user_id" });
}
