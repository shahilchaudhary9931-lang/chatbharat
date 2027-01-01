/**
 * End-to-end encryption for status / group stories (SQL 37).
 * Each status gets its own random AES-256 key, stored once per allowed viewer, locked to that viewer's public key.
 *  - Caption: "🔐S1|<iv>|<ciphertext>"
 *  - Media:   iv + AES-GCM(mimeLen, mime, bytes), file name ends in ".s.e2e"
 * People who join your contacts (or create their chat password) after you posted cannot open that status.
 */
import { supabase } from "@/integrations/supabase/client";
import { myKeys, open, pairKey, seal } from "@/lib/e2ee";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const BUCKET = "status-media";

export const STATUS_EXT = ".s.e2e";
const CAPTION_PREFIX = "🔐S1|";
export const LOCKED_STATUS = "🔒 Encrypted status";
export const isSealedStatus = (path: string): boolean => path.endsWith(STATUS_EXT);

const aesKey = (raw: Uint8Array) => crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
const wrapAad = (status: string, user: string) => `status|${status}|${user}`;
const keys = new Map<string, CryptoKey>(); // me|status
const urls = new Map<string, string>(); // me|status

async function statusKey(statusId: string): Promise<CryptoKey | null> {
  const me = await myKeys();
  if (!me) return null;
  const id = `${me.userId}|${statusId}`;
  const hit = keys.get(id);
  if (hit) return hit;
  try {
    const { data } = await db.from("status_keys").select("sender_pub, iv, wrapped").eq("status_id", statusId).eq("user_id", me.userId).maybeSingle();
    if (!data) return null;
    const raw = await open(await pairKey(me.priv, data.sender_pub), data.iv, data.wrapped, wrapAad(statusId, me.userId));
    const key = await aesKey(raw);
    keys.set(id, key);
    return key;
  } catch {
    return null;
  }
}

export async function openCaption<T extends { id: string; caption: string; media_path: string }>(row: T): Promise<T> {
  if (!row.caption.startsWith(CAPTION_PREFIX)) return row;
  try {
    const key = await statusKey(row.id);
    const [iv, ct] = row.caption.slice(CAPTION_PREFIX.length).split("|");
    if (!key) return { ...row, caption: LOCKED_STATUS };
    return { ...row, caption: new TextDecoder().decode(await open(key, iv, ct, "status-caption")) };
  } catch {
    return { ...row, caption: LOCKED_STATUS };
  }
}

/** Downloads and opens one encrypted status on this phone. null = can't open. */
export async function openStatusMedia(row: { id: string; media_path: string }): Promise<string | null> {
  const me = await myKeys();
  if (!me) return null;
  const id = `${me.userId}|${row.id}`;
  const hit = urls.get(id);
  if (hit) return hit;
  try {
    const key = await statusKey(row.id);
    if (!key) return null;
    const { data } = await supabase.storage.from(BUCKET).download(row.media_path);
    if (!data) return null;
    const u = new Uint8Array(await data.arrayBuffer());
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12)));
    const url = URL.createObjectURL(new Blob([plain.slice(1 + plain[0])], { type: new TextDecoder().decode(plain.slice(1, 1 + plain[0])) }));
    urls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

/** Encrypts, uploads, creates the status and hands the key to everyone who may see it. Never posts unencrypted. */
export async function postSealedStatus(userId: string, file: File, kind: "image" | "video", caption: string, groupId?: string): Promise<{ error: string }> {
  const me = await myKeys();
  if (!me || me.userId !== userId) return { error: "Enter your chat password first" };
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await aesKey(raw);
  const mime = new TextEncoder().encode(file.type || "application/octet-stream");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const plain = new Uint8Array(1 + mime.length + bytes.length);
  plain[0] = mime.length; plain.set(mime, 1); plain.set(bytes, 1 + mime.length);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  const path = `${userId}/${crypto.randomUUID()}${STATUS_EXT}`;
  const up = await supabase.storage.from(BUCKET).upload(path, new Blob([iv, ct]), { contentType: "application/octet-stream", upsert: false });
  if (up.error) return { error: up.error.message };

  const text = caption.slice(0, 300);
  let wire = "";
  if (text) {
    const s = await seal(key, new TextEncoder().encode(text), "status-caption");
    wire = `${CAPTION_PREFIX}${s.iv}|${s.ct}`;
  }
  const row = await db.from("statuses").insert({ kind, caption: wire, media_path: path, ...(groupId ? { group_id: groupId } : {}) }).select("id").single();
  const undo = async (message: string) => {
    if (row.data) await db.from("statuses").delete().eq("id", row.data.id);
    await supabase.storage.from(BUCKET).remove([path]);
    return { error: /status_audience|status_keys|caption_check|schema cache/i.test(message) ? "Run SQL 37 in Supabase first" : message };
  };
  if (row.error) return undo(String(row.error.message));

  try {
    const statusId = row.data.id as string;
    const aud = await db.rpc("status_audience", { p_status: statusId });
    if (aud.error) return await undo(String(aud.error.message));
    const people = [{ user_id: userId, public_jwk: me.pubJwk }, ...(aud.data as { user_id: string; public_jwk: JsonWebKey }[])];
    const locked = [];
    for (const p of people) {
      try {
        const s = await seal(await pairKey(me.priv, p.public_jwk), raw, wrapAad(statusId, p.user_id));
        locked.push({ status_id: statusId, user_id: p.user_id, sender_pub: me.pubJwk, iv: s.iv, wrapped: s.ct });
      } catch { /* one broken public key must not stop the post */ }
    }
    for (let i = 0; i < locked.length; i += 200) {
      const ins = await db.from("status_keys").insert(locked.slice(i, i + 200));
      if (ins.error) return await undo(String(ins.error.message));
    }
    keys.set(`${userId}|${statusId}`, key);
    return { error: "" };
  } catch {
    return undo("Network problem, try again");
  }
}
