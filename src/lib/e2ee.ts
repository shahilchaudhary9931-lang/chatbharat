/**
 * End-to-end encryption for 1-to-1 text messages (WebCrypto only, no libraries).
 *
 *  - Every user has an ECDH P-256 key pair. The PUBLIC key is stored on the server (table e2ee_public).
 *  - The PRIVATE key never leaves the phone in readable form: it is kept in IndexedDB (non-extractable) and a
 *    copy wrapped with the user's passphrase (PBKDF2 -> AES-GCM) is stored as a backup (table e2ee_backup),
 *    so a new phone can restore it by typing the passphrase.
 *  - A chat key is derived from my private key + the other person's public key (ECDH -> HKDF -> AES-256-GCM).
 *    Each message gets a fresh random 96-bit IV. message_text becomes  "🔐E2E1|<iv>|<ciphertext>".
 *
 * Honest limits: no forward secrecy (a static key per user, not a ratchet), the server could in theory hand out a
 * wrong public key (compare the safety number to rule that out), and message metadata (who, when) is visible to the server.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const E2EE_PREFIX = "🔐E2E1|";
export const isE2eeText = (t?: string | null): boolean => !!t && t.startsWith(E2EE_PREFIX);
/** Longest plain text we encrypt (base64 grows it by a third; the edit function accepts up to 4100 characters). */
export const E2EE_MAX_PLAIN = 2800;

export type E2eeStatus = "loading" | "none" | "locked" | "ready" | "unsupported";

const enc = new TextEncoder();
const dec = new TextDecoder();
const PBKDF2_ITER = 600_000;

const b64 = (u: ArrayBuffer | Uint8Array): string => {
  const a = u instanceof Uint8Array ? u : new Uint8Array(u);
  let s = "";
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s);
};
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---------- tiny IndexedDB key store ----------
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("kothrix-e2ee", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("keys");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbGet<T>(k: string): Promise<T | undefined> {
  const d = await idb();
  return new Promise((res, rej) => { const q = d.transaction("keys").objectStore("keys").get(k); q.onsuccess = () => res(q.result as T | undefined); q.onerror = () => rej(q.error); });
}
async function idbSet(k: string, v: unknown): Promise<void> {
  const d = await idb();
  return new Promise((res, rej) => { const t = d.transaction("keys", "readwrite"); t.objectStore("keys").put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}

// ---------- state ----------
interface Ctx { userId: string; priv: CryptoKey; pubJwk: JsonWebKey }
let ctx: Ctx | null = null;
let status: E2eeStatus = "loading";
let initFor: string | null = null;
let resolveFirst: (() => void) | null = null;
// Until the first initE2ee() finishes, decrypt/encrypt calls wait here (so a chat opened right at start-up doesn't show "locked").
let settled: Promise<void> = new Promise<void>((r) => { resolveFirst = r; });
const listeners = new Set<() => void>();
const peerCache = new Map<string, { key: CryptoKey | null; pub: JsonWebKey | null; at: number }>();
const setStatus = (s: E2eeStatus) => { status = s; listeners.forEach((f) => f()); };

export const getE2eeStatus = (): E2eeStatus => status;
export const subscribeE2ee = (f: () => void): (() => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** Resolves once we know whether keys are available on this device (so decrypting waits for it). */
export const e2eeSettled = (): Promise<void> => settled;

export function initE2ee(userId: string): Promise<void> {
  if (initFor === userId) return settled;
  initFor = userId;
  ctx = null; peerCache.clear();
  setStatus("loading");
  const run = (async () => {
    try {
      if (typeof crypto === "undefined" || !crypto.subtle || typeof indexedDB === "undefined") return setStatus("unsupported");
      const saved = await idbGet<{ priv: CryptoKey; pubJwk: JsonWebKey }>(`priv:${userId}`);
      if (saved?.priv) {
        // make sure the server still has the same public key (a reset on another phone replaces it)
        const { data, error: netErr } = await withTimeout(db.from("e2ee_public").select("public_jwk").eq("user_id", userId).maybeSingle());
        const same = data?.public_jwk && JSON.stringify(canon(data.public_jwk)) === JSON.stringify(canon(saved.pubJwk));
        if (netErr || same) { // offline / slow network: keep working with the key stored on this phone
          ctx = { userId, priv: saved.priv, pubJwk: saved.pubJwk };
          return setStatus("ready");
        }
        if (!data?.public_jwk) { // server lost it: re-publish ours
          await db.from("e2ee_public").upsert({ user_id: userId, public_jwk: saved.pubJwk });
          ctx = { userId, priv: saved.priv, pubJwk: saved.pubJwk };
          return setStatus("ready");
        }
        return setStatus("locked"); // key was replaced elsewhere: needs the passphrase of the new key
      }
      const { data, error } = await db.from("e2ee_public").select("user_id").eq("user_id", userId).maybeSingle();
      if (error) { initFor = null; return setStatus("unsupported"); } // network or missing tables: try again on the next call
      setStatus(data ? "locked" : "none");
    } catch {
      initFor = null;
      setStatus("unsupported");
    }
  })();
  settled = run;
  void run.then(() => resolveFirst?.());
  return run;
}

/** React hook: starts key loading for this user and re-renders when the state changes. */
export function useE2ee(userId: string | undefined | null): E2eeStatus {
  const [, bump] = useState(0);
  const [s, setS] = useState<E2eeStatus>(status);
  useEffect(() => {
    if (userId) void initE2ee(userId);
    const f = () => { setS(status); bump((n) => n + 1); };
    f();
    return subscribeE2ee(f);
  }, [userId]);
  return userId ? s : "loading";
}

/** A request that never answers (weak network) must not block opening the app: give up after 4 s. */
function withTimeout<T>(p: PromiseLike<T>, ms = 4000): Promise<T | { data: null; error: { message: string } }> {
  return Promise.race([Promise.resolve(p), new Promise<{ data: null; error: { message: string } }>((r) => setTimeout(() => r({ data: null, error: { message: "timeout" } }), ms))]);
}

const canon = (j: JsonWebKey) => ({ crv: j.crv, kty: j.kty, x: j.x, y: j.y });

// ---------- passphrase wrap / unwrap ----------
async function passKey(pass: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Create a new key pair, back it up with the passphrase, publish the public half. (Also used to reset: old chats become unreadable.) */
export async function setupE2ee(userId: string, passphrase: string): Promise<void> {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const privJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const pubJwk = canon(await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapKey = await passKey(passphrase, salt, PBKDF2_ITER);
  const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, enc.encode(JSON.stringify(privJwk)));
  const a = await db.from("e2ee_backup").upsert({ user_id: userId, wrapped_private: b64(wrapped), salt: b64(salt), iv: b64(iv), iterations: PBKDF2_ITER });
  if (a.error) throw new Error(a.error.message);
  const b = await db.from("e2ee_public").upsert({ user_id: userId, public_jwk: pubJwk });
  if (b.error) throw new Error(b.error.message);
  const priv = await crypto.subtle.importKey("jwk", privJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  await idbSet(`priv:${userId}`, { priv, pubJwk });
  ctx = { userId, priv, pubJwk }; peerCache.clear();
  setStatus("ready");
}

/** Restore the key on this phone with the backup passphrase. Returns false when the passphrase is wrong. */
export async function unlockE2ee(userId: string, passphrase: string): Promise<boolean> {
  const [bk, pb] = await Promise.all([
    db.from("e2ee_backup").select("wrapped_private, salt, iv, iterations").eq("user_id", userId).maybeSingle(),
    db.from("e2ee_public").select("public_jwk").eq("user_id", userId).maybeSingle(),
  ]);
  if (!bk.data || !pb.data) throw new Error("no backup found");
  try {
    const wrapKey = await passKey(passphrase, unb64(bk.data.salt), bk.data.iterations);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(bk.data.iv) as BufferSource }, wrapKey, unb64(bk.data.wrapped_private) as BufferSource);
    const privJwk = JSON.parse(dec.decode(plain)) as JsonWebKey;
    const priv = await crypto.subtle.importKey("jwk", privJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    const pubJwk = pb.data.public_jwk as JsonWebKey;
    await idbSet(`priv:${userId}`, { priv, pubJwk });
    ctx = { userId, priv, pubJwk }; peerCache.clear();
    setStatus("ready");
    return true;
  } catch {
    return false;
  }
}

// ---------- peer keys ----------
async function peerKey(peerId: string): Promise<{ key: CryptoKey | null; pub: JsonWebKey | null }> {
  const hit = peerCache.get(peerId);
  if (hit && (hit.key || Date.now() - hit.at < 30_000)) return hit;
  let entry: { key: CryptoKey | null; pub: JsonWebKey | null; at: number } = { key: null, pub: null, at: Date.now() };
  try {
    if (ctx) {
      const res = await withTimeout(db.from("e2ee_public").select("public_jwk").eq("user_id", peerId).maybeSingle());
      let pub: JsonWebKey | null = (res.data?.public_jwk as JsonWebKey | undefined) ?? null;
      if (!pub && res.error) { // offline: use the key we saw (and remembered) earlier
        try { const old = localStorage.getItem(`cw_e2ee_peer:${peerId}`); if (old) pub = JSON.parse(old) as JsonWebKey; } catch { /* ignore */ }
      }
      if (pub) {
        const peerPub = await crypto.subtle.importKey("jwk", pub, { name: "ECDH", namedCurve: "P-256" }, false, []);
        const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: peerPub }, ctx.priv, 256);
        const hk = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
        const key = await crypto.subtle.deriveKey(
          { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("kothrix-e2ee-dm-v1") },
          hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
        );
        entry = { key, pub, at: Date.now() };
        rememberPeer(peerId, pub);
      }
    }
  } catch { /* leave entry null */ }
  peerCache.set(peerId, entry);
  return entry;
}

// Trust on first use: remember the first public key we saw for a person and flag it if it ever changes.
const changed = new Set<string>();
function rememberPeer(peerId: string, pub: JsonWebKey) {
  try {
    const k = `cw_e2ee_peer:${peerId}`;
    const now = JSON.stringify(canon(pub));
    const old = localStorage.getItem(k);
    if (!old) localStorage.setItem(k, now);
    else if (old !== now) { changed.add(peerId); listeners.forEach((f) => f()); }
  } catch { /* ignore */ }
}
export const peerKeyChanged = (peerId: string): boolean => changed.has(peerId);
export function acceptPeerKey(peerId: string) {
  try { const p = peerCache.get(peerId)?.pub; if (p) localStorage.setItem(`cw_e2ee_peer:${peerId}`, JSON.stringify(canon(p))); } catch { /* ignore */ }
  changed.delete(peerId); listeners.forEach((f) => f());
}

// ---------- encrypt / decrypt ----------
/** Can I send encrypted to this person right now? */
export async function canEncryptTo(peerId: string): Promise<boolean> {
  await settled;
  if (status !== "ready") return false;
  return !!(await peerKey(peerId)).key;
}

/** Returns the wire text, or null when encryption isn't possible (no keys / the other person hasn't turned it on). */
export async function encryptDm(peerId: string, plain: string): Promise<string | null> {
  await settled;
  if (status !== "ready" || plain.length > E2EE_MAX_PLAIN) return null;
  const k = (await peerKey(peerId)).key;
  if (!k) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(plain));
  return `${E2EE_PREFIX}${b64(iv)}|${b64(ct)}`;
}

export async function decryptDm(peerId: string, wire: string): Promise<string | null> {
  await settled;
  if (status !== "ready" || !isE2eeText(wire)) return null;
  try {
    const k = (await peerKey(peerId)).key;
    if (!k) return null;
    const [ivB, ctB] = wire.slice(E2EE_PREFIX.length).split("|");
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(ivB) as BufferSource }, k, unb64(ctB) as BufferSource);
    return dec.decode(pt);
  } catch {
    return null;
  }
}

export interface E2eeFields { e2ee?: boolean; e2eeRaw?: string }
export const LOCKED_TEXT = "🔒 Encrypted message";

/** Message from the database -> message for the screen (plain text if I hold the key; otherwise a locked placeholder that remembers the ciphertext). */
export async function decryptMessage<T extends { sender_id: string; receiver_id: string; message_text: string } & E2eeFields>(me: string, m: T): Promise<T> {
  const raw = m.e2eeRaw ?? m.message_text;
  if (!isE2eeText(raw)) return m;
  const peer = m.sender_id === me ? m.receiver_id : m.sender_id;
  const plain = await decryptDm(peer, raw);
  if (plain == null) return { ...m, message_text: LOCKED_TEXT, e2ee: true, e2eeRaw: raw };
  return { ...m, message_text: plain, e2ee: true, e2eeRaw: undefined };
}
export const decryptMessages = <T extends { sender_id: string; receiver_id: string; message_text: string } & E2eeFields>(me: string, list: T[]): Promise<T[]> =>
  Promise.all(list.map((m) => decryptMessage(me, m)));

// ---------- safety number ----------
/** 12 groups of 5 digits, identical on both phones when both hold the right keys. */
export async function safetyNumber(myId: string, peerId: string): Promise<string | null> {
  await settled;
  if (!ctx) return null;
  const pe = await peerKey(peerId);
  if (!pe.pub) return null;
  const parts = [[myId, ctx.pubJwk], [peerId, pe.pub]].sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    .map(([id, j]) => `${id}:${(j as JsonWebKey).x}.${(j as JsonWebKey).y}`).join("|");
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(parts)));
  const groups: string[] = [];
  for (let i = 0; i < 12; i++) groups.push(String(((h[i * 2] << 8) | h[i * 2 + 1]) % 100000).padStart(5, "0"));
  return groups.join(" ");
}

// ---------- files (photos / videos / documents) ----------
export const E2EE_FILE_EXT = ".e2e";
export const isE2eePath = (p?: string | null): boolean => !!p && p.endsWith(E2EE_FILE_EXT);
/** Biggest file we encrypt in one go (it is held in memory twice while encrypting). */
export const E2EE_MAX_FILE = 64 * 1024 * 1024;

/** File -> encrypted blob file: iv(12) + AES-GCM( len(2) + mime + bytes ). Returns null if encryption isn't possible. */
export async function encryptFile(peerId: string, file: File): Promise<File | null> {
  await settled;
  if (status !== "ready" || file.size > E2EE_MAX_FILE) return null;
  const k = (await peerKey(peerId)).key;
  if (!k) return null;
  const mime = enc.encode(file.type || "application/octet-stream");
  const body = new Uint8Array(await file.arrayBuffer());
  const plain = new Uint8Array(2 + mime.length + body.length);
  plain[0] = mime.length >> 8; plain[1] = mime.length & 255;
  plain.set(mime, 2); plain.set(body, 2 + mime.length);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, plain));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv, 0); out.set(ct, 12);
  return new File([out], "file" + E2EE_FILE_EXT, { type: "application/octet-stream" });
}

export async function decryptFile(peerId: string, data: ArrayBuffer): Promise<Blob | null> {
  await settled;
  if (status !== "ready") return null;
  try {
    const k = (await peerKey(peerId)).key;
    if (!k) return null;
    const u = new Uint8Array(data);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, k, u.slice(12)));
    const n = (plain[0] << 8) | plain[1];
    const mime = dec.decode(plain.slice(2, 2 + n));
    return new Blob([plain.slice(2 + n)], { type: mime });
  } catch {
    return null;
  }
}

/** Remove the key from THIS phone (the passphrase backup on the server stays). It can be restored by entering the passphrase again. */
export async function forgetLocalKeys(userId: string): Promise<void> {
  try {
    const d = await idb();
    await new Promise<void>((res, rej) => { const t = d.transaction("keys", "readwrite"); t.objectStore("keys").delete(`priv:${userId}`); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  } catch { /* ignore */ }
  ctx = null; peerCache.clear(); initFor = null;
  setStatus("locked");
}

// ---------- building blocks for group keys (group-e2ee.ts) ----------
export interface MyKeys { userId: string; priv: CryptoKey; pubJwk: JsonWebKey }
export async function myKeys(): Promise<MyKeys | null> {
  await settled;
  return status === "ready" ? ctx : null;
}

/** Key shared by my private key and another public key, used only to lock group keys. */
export async function pairKey(priv: CryptoKey, pub: JsonWebKey): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey("jwk", canon(pub) as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: other }, priv, 256);
  const hk = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("kothrix-e2ee-group-wrap-v1") },
    hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

export async function seal(key: CryptoKey, data: Uint8Array, aad?: string): Promise<{ iv: string; ct: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, ...(aad ? { additionalData: enc.encode(aad) } : {}) }, key, data as BufferSource);
  return { iv: b64(iv), ct: b64(ct) };
}
export async function open(key: CryptoKey, iv: string, ct: string, aad?: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(iv) as BufferSource, ...(aad ? { additionalData: enc.encode(aad) } : {}) }, key, unb64(ct) as BufferSource));
}
