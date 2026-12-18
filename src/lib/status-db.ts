// Supabase-backed status updates (24h). Tables: public.statuses, public.status_views,
// bucket: status-media. Run 04_status.sql in Supabase once before using.
import { supabase } from "@/integrations/supabase/client";
import { compressChatImage } from "@/lib/image-compression";
import { fetchProfilesByIds } from "@/lib/chat-db";

// The generated Database types don't know the status tables yet, so use a loosely typed handle.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const STATUS_BUCKET = "status-media";
export const MAX_STATUS_BYTES = 60 * 1024 * 1024;

export interface StatusRow {
  id: string;
  user_id: string;
  kind: "image" | "video";
  caption: string;
  media_path: string;
  created_at: string;
  expires_at: string;
}

export interface StatusGroup {
  userId: string;
  name: string;
  avatar: string | null;
  items: StatusRow[]; // oldest first
  allViewed: boolean;
  latestAt: string;
}

export interface StatusViewer {
  viewer_id: string;
  viewed_at: string;
  name: string;
  avatar: string | null;
}

const COLS = "id, user_id, kind, caption, media_path, created_at, expires_at";
const isLive = (s: StatusRow) => new Date(s.expires_at).getTime() > Date.now();

/** All live statuses I can see (mine + people I chatted with), grouped per person. */
export async function fetchStatusFeed(
  myId: string,
): Promise<{ mine: StatusRow[]; groups: StatusGroup[]; error: string }> {
  const { data, error } = await db
    .from("statuses")
    .select(COLS)
    .is("group_id", null) // group stories live inside their group
    .order("created_at", { ascending: true })
    .limit(300);
  if (error) return { mine: [], groups: [], error: error.message as string };

  const rows = ((data ?? []) as StatusRow[]).filter(isLive);
  const mine = rows.filter((r) => r.user_id === myId);
  const others = rows.filter((r) => r.user_id !== myId);
  if (others.length === 0) return { mine, groups: [], error: "" };

  const ids = Array.from(new Set(others.map((r) => r.user_id)));
  const [profMap, { data: seen }] = await Promise.all([
    fetchProfilesByIds(ids),
    db.from("status_views").select("status_id").eq("viewer_id", myId).in(
      "status_id",
      others.map((r) => r.id),
    ),
  ]);
  const seenSet = new Set(((seen ?? []) as { status_id: string }[]).map((v) => v.status_id));

  const groups: StatusGroup[] = ids.map((uid) => {
    const items = others.filter((r) => r.user_id === uid);
    const p = profMap.get(uid);
    return {
      userId: uid,
      name: p?.username || "Unknown",
      avatar: p?.avatar_url ?? null,
      items,
      allViewed: items.every((i) => seenSet.has(i.id)),
      latestAt: items[items.length - 1].created_at,
    };
  });
  // Unseen first, then newest first
  groups.sort((a, b) => Number(a.allViewed) - Number(b.allViewed) || b.latestAt.localeCompare(a.latestAt));
  return { mine, groups, error: "" };
}

/** Signed (temporary) links for status media, keyed by media_path. */
export async function signStatusUrls(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (paths.length === 0) return out;
  const { data } = await supabase.storage.from(STATUS_BUCKET).createSignedUrls(paths, 3600);
  for (const row of data ?? []) {
    if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  }
  return out;
}

export async function postStatus(
  userId: string,
  file: File,
  kind: "image" | "video",
  caption: string,
  groupId?: string,
): Promise<{ error: string }> {
  const upload = kind === "image" ? await compressChatImage(file) : file;
  const safe = upload.name.replace(/[^\w.\-]+/g, "_").slice(-60) || "status";
  const path = `${userId}/${crypto.randomUUID()}-${safe}`;
  const { error: upErr } = await supabase.storage
    .from(STATUS_BUCKET)
    .upload(path, upload, { contentType: upload.type || undefined, upsert: false });
  if (upErr) return { error: upErr.message };

  const { error } = await db.from("statuses").insert({ kind, caption: caption.slice(0, 300), media_path: path, ...(groupId ? { group_id: groupId } : {}) });
  if (error) {
    void supabase.storage.from(STATUS_BUCKET).remove([path]);
    return { error: error.message as string };
  }
  return { error: "" };
}

/** Live stories posted inside one group, grouped per poster (oldest first inside each). */
export async function fetchGroupStories(groupId: string, myId: string): Promise<StatusGroup[]> {
  const { data } = await db
    .from("statuses")
    .select(COLS)
    .eq("group_id", groupId)
    .order("created_at", { ascending: true })
    .limit(200);
  const rows = ((data ?? []) as StatusRow[]).filter(isLive);
  if (rows.length === 0) return [];
  const ids = Array.from(new Set(rows.map((r) => r.user_id)));
  const [profMap, { data: seen }] = await Promise.all([
    fetchProfilesByIds(ids),
    db.from("status_views").select("status_id").eq("viewer_id", myId).in("status_id", rows.map((r) => r.id)),
  ]);
  const seenSet = new Set(((seen ?? []) as { status_id: string }[]).map((v) => v.status_id));
  const groups: StatusGroup[] = ids.map((uid) => {
    const items = rows.filter((r) => r.user_id === uid);
    const p = profMap.get(uid);
    return {
      userId: uid,
      name: uid === myId ? "You" : p?.username || "Unknown",
      avatar: p?.avatar_url ?? null,
      items,
      allViewed: uid === myId || items.every((i) => seenSet.has(i.id)),
      latestAt: items[items.length - 1].created_at,
    };
  });
  groups.sort((a, b) => Number(a.allViewed) - Number(b.allViewed) || b.latestAt.localeCompare(a.latestAt));
  return groups;
}

/** Live group stories for many groups at once (for the chat list): groupId -> posters. */
export async function fetchAllGroupStories(groupIds: string[], myId: string): Promise<Record<string, StatusGroup[]>> {
  const out: Record<string, StatusGroup[]> = {};
  if (groupIds.length === 0) return out;
  const { data } = await db
    .from("statuses")
    .select(COLS + ", group_id")
    .in("group_id", groupIds)
    .order("created_at", { ascending: true })
    .limit(300);
  const rows = ((data ?? []) as (StatusRow & { group_id: string })[]).filter(isLive);
  if (rows.length === 0) return out;
  const ids = Array.from(new Set(rows.map((r) => r.user_id)));
  const [profMap, { data: seen }] = await Promise.all([
    fetchProfilesByIds(ids),
    db.from("status_views").select("status_id").eq("viewer_id", myId).in("status_id", rows.map((r) => r.id)),
  ]);
  const seenSet = new Set(((seen ?? []) as { status_id: string }[]).map((v) => v.status_id));
  for (const gid of new Set(rows.map((r) => r.group_id))) {
    const inGroup = rows.filter((r) => r.group_id === gid);
    const posters = Array.from(new Set(inGroup.map((r) => r.user_id)));
    out[gid] = posters
      .map((uid) => {
        const items = inGroup.filter((r) => r.user_id === uid);
        const p = profMap.get(uid);
        return {
          userId: uid,
          name: uid === myId ? "You" : p?.username || "Unknown",
          avatar: p?.avatar_url ?? null,
          items,
          allViewed: uid === myId || items.every((i) => seenSet.has(i.id)),
          latestAt: items[items.length - 1].created_at,
        } as StatusGroup;
      })
      .sort((a, b) => Number(a.allViewed) - Number(b.allViewed) || b.latestAt.localeCompare(a.latestAt));
  }
  return out;
}

export async function deleteStatus(row: StatusRow) {
  const { error } = await db.from("statuses").delete().eq("id", row.id);
  if (!error) void supabase.storage.from(STATUS_BUCKET).remove([row.media_path]);
  return { error: error ? (error.message as string) : "" };
}

/** Best-effort cleanup of my own expired statuses (rows + files). */
export async function purgeMyExpired(userId: string) {
  const { data } = await db
    .from("statuses")
    .select(COLS)
    .eq("user_id", userId)
    .lt("expires_at", new Date().toISOString())
    .limit(50);
  const rows = (data ?? []) as StatusRow[];
  if (rows.length === 0) return;
  await db.from("statuses").delete().in("id", rows.map((r) => r.id));
  await supabase.storage.from(STATUS_BUCKET).remove(rows.map((r) => r.media_path));
}

export async function markStatusViewed(statusId: string) {
  await db.from("status_views").upsert({ status_id: statusId }, { onConflict: "status_id,viewer_id", ignoreDuplicates: true });
}

/** Who viewed each of my statuses: statusId -> viewers (newest first). */
export async function fetchMyViewers(statusIds: string[]): Promise<Record<string, StatusViewer[]>> {
  const out: Record<string, StatusViewer[]> = {};
  if (statusIds.length === 0) return out;
  const { data } = await db
    .from("status_views")
    .select("status_id, viewer_id, viewed_at")
    .in("status_id", statusIds)
    .order("viewed_at", { ascending: false });
  const views = (data ?? []) as { status_id: string; viewer_id: string; viewed_at: string }[];
  if (views.length === 0) return out;
  const map = await fetchProfilesByIds(views.map((v) => v.viewer_id));
  for (const v of views) {
    const p = map.get(v.viewer_id);
    (out[v.status_id] ||= []).push({
      viewer_id: v.viewer_id,
      viewed_at: v.viewed_at,
      name: p?.username || "Unknown",
      avatar: p?.avatar_url ?? null,
    });
  }
  return out;
}

export function timeAgo(iso: string, hi = false) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return hi ? "अभी" : "Just now";
  if (mins < 60) return hi ? `${mins} मिनट पहले` : `${mins} min ago`;
  const h = Math.round(mins / 60);
  return hi ? `${h} घंटे पहले` : `${h}h ago`;
}
