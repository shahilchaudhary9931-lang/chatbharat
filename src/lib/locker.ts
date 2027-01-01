/**
 * Secret Locker (SQL 38). Everything is encrypted on the phone before upload.
 *  - Each item has its own random AES-256 key, locked with a key only my E2EE private key can derive.
 *  - Name, type, tags and the small thumbnail are encrypted with the item key.
 *  - The file is stored as iv + AES-GCM(bytes) in the private "locker" bucket.
 * Resetting the chat password creates new keys, and old locker items can then no longer be opened.
 */
import { supabase } from "@/integrations/supabase/client";
import { myKeys, open, pairKey, seal } from "@/lib/e2ee";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const BUCKET = "locker";
export const MAX_LOCKER_BYTES = 49 * 1024 * 1024; // Supabase free projects stop at 50 MB per file

export interface LockerMeta { name: string; mime: string; tags: string[]; thumb: string }
export interface LockerItem {
  id: string; path: string; size: number; createdAt: string;
  meta: LockerMeta | null; // null = can't be opened with today's keys
  key: CryptoKey | null;
}

export function normalizeTags(value: string): string[] {
  return Array.from(new Set(value.split(",").map((t) => t.trim().toLowerCase().slice(0, 24)).filter(Boolean))).slice(0, 8);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const friendly = (m: string) => (/locker_items|bucket not found|schema cache|does not exist/i.test(m) ? "Run SQL 38 in Supabase first" : m);
const aesKey = (raw: Uint8Array) => crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
async function master() {
  const me = await myKeys();
  if (!me) throw new Error("Enter your chat password first");
  return { userId: me.userId, key: await pairKey(me.priv, me.pubJwk) };
}
const sealMeta = (key: CryptoKey, id: string, meta: LockerMeta) => seal(key, new TextEncoder().encode(JSON.stringify(meta)), `locker|meta|${id}`);

export async function listLocker(): Promise<LockerItem[]> {
  const me = await master();
  const { data, error } = await db.from("locker_items").select("*").order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(friendly(error.message));
  type Row = { id: string; storage_path: string; size_bytes: number; key_iv: string; wrapped_key: string; meta_iv: string; meta: string; created_at: string };
  return Promise.all((data as Row[]).map(async (r) => {
    const base = { id: r.id, path: r.storage_path, size: r.size_bytes, createdAt: r.created_at };
    try {
      const key = await aesKey(await open(me.key, r.key_iv, r.wrapped_key, `locker|key|${r.id}`));
      const meta = JSON.parse(new TextDecoder().decode(await open(key, r.meta_iv, r.meta, `locker|meta|${r.id}`))) as LockerMeta;
      return { ...base, meta, key };
    } catch {
      return { ...base, meta: null, key: null };
    }
  }));
}

/** Small preview kept inside the encrypted metadata, so the grid needs no downloads. "" if it can't be made. */
async function thumbnail(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) return "";
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 240 / Math.min(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    const url = c.toDataURL("image/jpeg", 0.6);
    return url.length < 100_000 ? url : "";
  } catch {
    return "";
  }
}

export async function addToLocker(file: File): Promise<LockerItem> {
  if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) throw new Error("Only photos and videos");
  if (file.size > MAX_LOCKER_BYTES) throw new Error("File is too large (max 49 MB)");
  const me = await master();
  const id = crypto.randomUUID();
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await aesKey(raw);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, await file.arrayBuffer());
  const path = `${me.userId}/${crypto.randomUUID()}.bin`;
  const up = await supabase.storage.from(BUCKET).upload(path, new Blob([iv, ct]), { contentType: "application/octet-stream", upsert: false });
  if (up.error) throw new Error(friendly(up.error.message));
  const meta: LockerMeta = { name: file.name.slice(0, 120), mime: file.type, tags: [], thumb: await thumbnail(file) };
  const wrapped = await seal(me.key, raw, `locker|key|${id}`);
  const m = await sealMeta(key, id, meta);
  const { error } = await db.from("locker_items").insert({ id, storage_path: path, size_bytes: file.size, key_iv: wrapped.iv, wrapped_key: wrapped.ct, meta_iv: m.iv, meta: m.ct });
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw new Error(friendly(error.message));
  }
  return { id, path, size: file.size, createdAt: new Date().toISOString(), meta, key };
}

/** Downloads and decrypts one item on this phone. */
export async function openLockerFile(item: LockerItem): Promise<Blob> {
  if (!item.key || !item.meta) throw new Error("This item can't be opened with your current keys");
  const { data, error } = await supabase.storage.from(BUCKET).download(item.path);
  if (error || !data) throw new Error("Download failed, check your internet");
  const u = new Uint8Array(await data.arrayBuffer());
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, item.key, u.slice(12));
  return new Blob([plain], { type: item.meta.mime });
}

export async function setLockerTags(item: LockerItem, tags: string[]): Promise<LockerItem> {
  if (!item.key || !item.meta) return item;
  const meta = { ...item.meta, tags };
  const m = await sealMeta(item.key, item.id, meta);
  const { error } = await db.from("locker_items").update({ meta_iv: m.iv, meta: m.ct }).eq("id", item.id);
  if (error) throw new Error(friendly(error.message));
  return { ...item, meta };
}

export async function removeFromLocker(item: LockerItem): Promise<void> {
  const s = await supabase.storage.from(BUCKET).remove([item.path]);
  if (s.error) throw new Error(s.error.message);
  const { error } = await db.from("locker_items").delete().eq("id", item.id);
  if (error) throw new Error(error.message);
}
