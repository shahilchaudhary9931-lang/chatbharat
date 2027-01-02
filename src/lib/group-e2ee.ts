/**
 * End-to-end encryption for group chats.
 *
 *  - Each group has a random AES-256 key per "epoch". It is stored (table group_keys, SQL 34) once per member,
 *    locked to that member's public key, so the server never sees the group key.
 *  - When the member list (or anyone's public key) changes, the next sender makes a new epoch. A new member
 *    therefore cannot read older messages, and a removed member cannot read newer ones.
 *  - Text:  "🔐G1|<epoch>|<iv>|<ciphertext>" (polls keep the "📊POLL|" prefix in front, the server checks it).
 *  - Files: iv + AES-GCM(mime + bytes), stored as "...g<epoch>.e2e".
 */
import { supabase } from "@/integrations/supabase/client";
import { readCache, writeCache } from "@/lib/offline-cache";
import { isPollText, POLL_PREFIX } from "@/lib/group-poll";
import { signedAttachmentUrl } from "@/lib/chat-db";
import { LOCKED_TEXT, myKeys, open, pairKey, seal, type MyKeys } from "@/lib/e2ee";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const GROUP_PREFIX = "🔐G1|";
const body = (t: string) => (t.startsWith(POLL_PREFIX) ? t.slice(POLL_PREFIX.length) : t);
export const isGroupSealed = (t?: string | null): boolean => !!t && body(t).startsWith(GROUP_PREFIX);

export type GroupSealError = "no_sql" | "locked" | "nobody" | "net";
export function groupSealErrorText(e: string, hi: boolean): string {
  if (e === "locked") return hi ? "पहले अपना chat password डालें" : "Enter your chat password first";
  if (e === "nobody") return hi ? "किसी और सदस्य ने अभी नया ऐप नहीं खोला, इसलिए encrypted संदेश नहीं भेजा" : "No other member has opened the new app yet, so nothing was sent";
  if (e === "net") return hi ? "नेटवर्क की दिक्कत, दोबारा कोशिश करें" : "Network problem, try again";
  return e;
}

interface Row { epoch: number; user_id: string; sender_id: string; sender_pub: JsonWebKey; recipient_x: string; iv: string; wrapped: string }
const COLS = "epoch, user_id, sender_id, sender_pub, recipient_x, iv, wrapped";
const aadWrap = (g: string, epoch: number, user: string) => `${g}|${epoch}|${user}`;
const cache = new Map<string, CryptoKey>(); // me|group|epoch
const missing = (err: { code?: string; message?: string }) => /42P01|PGRST205|schema cache|does not exist/i.test(`${err.code} ${err.message}`);

const importGroupKey = (raw: Uint8Array) => crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);

async function unwrap(me: MyKeys, groupId: string, r: Row): Promise<{ key: CryptoKey; raw: Uint8Array } | null> {
  try {
    const raw = await open(await pairKey(me.priv, r.sender_pub), r.iv, r.wrapped, aadWrap(groupId, r.epoch, me.userId));
    return { key: await importGroupKey(raw), raw };
  } catch {
    return null;
  }
}

async function epochKey(groupId: string, epoch: number): Promise<CryptoKey | null> {
  const me = await myKeys();
  if (!me) return null;
  const id = `${me.userId}|${groupId}|${epoch}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const saved = `gkey:${groupId}:${epoch}`; // still locked to my private key, so safe to keep for offline reading
  const res = await db.from("group_keys").select(COLS).eq("group_id", groupId).eq("epoch", epoch).eq("user_id", me.userId).maybeSingle();
  if (res.data) writeCache(me.userId, saved, res.data);
  const row = (res.data ?? (res.error ? readCache<Row>(me.userId, saved) : null)) as Row | null;
  if (!row) return null;
  const k = await unwrap(me, groupId, row);
  if (k) cache.set(id, k.key);
  return k?.key ?? null;
}

/** The key to send with right now; makes a new epoch when the people in the group changed. */
async function sendKey(groupId: string, retry = true): Promise<{ key: CryptoKey; epoch: number } | { error: GroupSealError }> {
  const me = await myKeys();
  if (!me) return { error: "locked" };
  const mem = await db.from("group_members").select("user_id").eq("group_id", groupId).eq("status", "active");
  if (mem.error) return { error: "net" };
  const ids = (mem.data as { user_id: string }[]).map((m) => m.user_id);
  const pubRes = await db.from("e2ee_public").select("user_id, public_jwk").in("user_id", ids);
  if (pubRes.error) return { error: "net" };
  const pubs = new Map((pubRes.data as { user_id: string; public_jwk: JsonWebKey }[]).map((p) => [p.user_id, p.public_jwk]));
  pubs.set(me.userId, me.pubJwk);
  if (ids.length > 1 && pubs.size < 2) return { error: "nobody" };

  // who holds the newest key (SQL 35 function; before it is run, the table itself is readable by members)
  let last = await db.rpc("group_key_state", { p_group: groupId });
  if (last.error) last = await db.from("group_keys").select("epoch, user_id, recipient_x").eq("group_id", groupId).order("epoch", { ascending: false }).limit(60);
  if (last.error) return { error: missing(last.error) ? "no_sql" : "net" };
  const rows = last.data as Pick<Row, "epoch" | "user_id" | "recipient_x">[];
  const epoch = rows.reduce((m, r) => Math.max(m, r.epoch), 0);
  const now = rows.filter((r) => r.epoch === epoch);
  const same = now.length === pubs.size && now.every((r) => pubs.get(r.user_id)?.x === r.recipient_x);
  if (same) {
    const own = await db.from("group_keys").select(COLS).eq("group_id", groupId).eq("epoch", epoch).eq("user_id", me.userId).maybeSingle();
    if (own.error) return { error: "net" };
    const mine = own.data as Row | null;
    if (mine && pubs.get(mine.sender_id)?.x === mine.sender_pub.x) {
      const k = await unwrap(me, groupId, mine);
      if (k) return { key: k.key, epoch };
    }
  }

  const next = epoch + 1;
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const inserts = [];
  for (const [userId, pub] of pubs) {
    const locked = await seal(await pairKey(me.priv, pub), raw, aadWrap(groupId, next, userId));
    inserts.push({ group_id: groupId, epoch: next, user_id: userId, sender_pub: me.pubJwk, recipient_x: pub.x, iv: locked.iv, wrapped: locked.ct });
  }
  const ins = await db.from("group_keys").insert(inserts);
  if (ins.error) {
    // someone else made this epoch a moment ago: read it again
    if (retry && ins.error.code === "23505") return sendKey(groupId, false);
    return { error: "net" };
  }
  const key = await importGroupKey(raw);
  cache.set(`${me.userId}|${groupId}|${next}`, key);
  return { key, epoch: next };
}

export async function sealGroupText(groupId: string, plain: string): Promise<{ wire: string } | { error: GroupSealError }> {
  try {
    const k = await sendKey(groupId);
    if ("error" in k) return k;
    const s = await seal(k.key, new TextEncoder().encode(plain), `${groupId}|${k.epoch}`);
    return { wire: `${isPollText(plain) ? POLL_PREFIX : ""}${GROUP_PREFIX}${k.epoch}|${s.iv}|${s.ct}` };
  } catch {
    return { error: "net" };
  }
}

export async function openGroupText(groupId: string, wire: string): Promise<string> {
  if (!isGroupSealed(wire)) return wire;
  try {
    const [epoch, iv, ct] = body(wire).slice(GROUP_PREFIX.length).split("|");
    const key = await epochKey(groupId, Number(epoch));
    if (!key) return LOCKED_TEXT;
    return new TextDecoder().decode(await open(key, iv, ct, `${groupId}|${epoch}`));
  } catch {
    return LOCKED_TEXT;
  }
}

export async function openGroupMessage<T extends { group_id: string; message_text: string }>(m: T): Promise<T> {
  return isGroupSealed(m.message_text) ? { ...m, message_text: await openGroupText(m.group_id, m.message_text) } : m;
}

// ---------- files ----------
export async function uploadGroupFile(userId: string, groupId: string, file: File): Promise<string> {
  const k = await sendKey(groupId);
  if ("error" in k && k.error !== "no_sql") throw new Error(groupSealErrorText(k.error, false));
  let path = `${userId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_").slice(-80)}`;
  let data: Blob = file;
  if (!("error" in k)) {
    const mime = new TextEncoder().encode(file.type || "application/octet-stream");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const plain = new Uint8Array(1 + mime.length + bytes.length);
    plain[0] = mime.length; plain.set(mime, 1); plain.set(bytes, 1 + mime.length);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.key, plain);
    data = new Blob([iv, ct], { type: "application/octet-stream" });
    path = `${userId}/${crypto.randomUUID()}.g${k.epoch}.e2e`;
  }
  const { error } = await supabase.storage.from("chat-media").upload(path, data, { contentType: data.type || "application/octet-stream" });
  if (error) throw error;
  return path;
}

export const groupFileEpoch = (path: string): number | null => {
  const m = /\.g(\d+)\.e2e$/.exec(path);
  return m ? Number(m[1]) : null;
};

export async function openGroupFile(groupId: string, epoch: number, data: ArrayBuffer): Promise<Blob | null> {
  try {
    const key = await epochKey(groupId, epoch);
    if (!key) return null;
    const u = new Uint8Array(data);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12)));
    return new Blob([plain.slice(1 + plain[0])], { type: new TextDecoder().decode(plain.slice(1, 1 + plain[0])) });
  } catch {
    return null;
  }
}

const blobUrls = new Map<string, string>();
/** A URL the screen can show: encrypted files are downloaded and opened on this phone. */
export async function groupAttachmentUrl(groupId: string, path: string): Promise<string | null> {
  const epoch = groupFileEpoch(path);
  if (epoch === null) return signedAttachmentUrl(path);
  const me = await myKeys();
  if (!me) return null;
  const id = `${me.userId}|${path}`;
  const hit = blobUrls.get(id);
  if (hit) return hit;
  const signed = await signedAttachmentUrl(path);
  const res = signed ? await fetch(signed).catch(() => null) : null;
  const blob = res?.ok ? await openGroupFile(groupId, epoch, await res.arrayBuffer().catch(() => new ArrayBuffer(0))) : null;
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  blobUrls.set(id, url);
  return url;
}
