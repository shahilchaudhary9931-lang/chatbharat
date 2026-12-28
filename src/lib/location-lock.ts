import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const LOCK_PREFIX = "📍LOCK|";
export type LockKind = "dm" | "group";

export interface LockMeta { label: string | null; radius: number }

/** The chat row only holds a placeholder; the secret text lives server-side. */
export function parseLock(text: string | null | undefined): LockMeta | null {
  if (!text || !text.startsWith(LOCK_PREFIX)) return null;
  try {
    const j = JSON.parse(text.slice(LOCK_PREFIX.length));
    return { label: typeof j.l === "string" ? j.l : null, radius: Number(j.r) || 150 };
  } catch {
    return { label: null, radius: 150 };
  }
}

export const isLockText = (t: string | null | undefined) => !!t && t.startsWith(LOCK_PREFIX);

export type OpenResult =
  | { status: "open"; body: string; radius?: number; dest?: { lat: number; lng: number } }
  | { status: "locked"; radius: number; label: string | null; dest?: { lat: number; lng: number } }
  | { status: "far"; radius: number; label: string | null; near: number; dest?: { lat: number; lng: number } }
  | { status: "weak_gps"; radius: number; label: string | null }
  | { status: "not_found" | "error" };

export async function sendLockedMessage(args: {
  kind: LockKind; to: string; id: string; replyTo?: string | null;
  body: string; lat: number; lng: number; radius: number; label: string; nav: boolean;
}): Promise<string> {
  const { error } = await db.rpc("send_locked_message", {
    p_kind: args.kind, p_to: args.to, p_id: args.id, p_reply: args.replyTo ?? null,
    p_body: args.body, p_lat: args.lat, p_lng: args.lng, p_radius: args.radius, p_label: args.label, p_nav: args.nav,
  });
  return error ? String(error.message ?? "error") : "";
}

const opened = new Map<string, OpenResult>();
/** Forget every unlocked message (call when the signed-in user changes, so one account never sees another account's unlocks). */
export const resetLockCache = () => opened.clear();

export async function openLocked(kind: LockKind, id: string, pos?: { lat: number; lng: number; acc?: number }): Promise<OpenResult> {
  const key = `${kind}:${id}`;
  const hit = opened.get(key);
  if (hit !== undefined) return hit;
  const { data, error } = await db.rpc("open_locked_message", {
    p_kind: kind, p_id: id, p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_acc: pos?.acc ?? null,
  });
  if (error || !data) return { status: "error" };
  const r = data as OpenResult;
  if (r.status === "open") opened.set(key, r);
  return r;
}

export function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) { reject(new Error("no-geo")); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

export function fmtDist(m: number) {
  return m >= 1000 ? `${Math.round(m / 100) / 10} km` : `${m} m`;
}

export const directionsUrl = (d: { lat: number; lng: number }) =>
  `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}&travelmode=walking`;
export const mapEmbedUrl = (d: { lat: number; lng: number }) =>
  `https://maps.google.com/maps?q=${d.lat},${d.lng}&z=16&output=embed`;
export const viewUrl = (d: { lat: number; lng: number }) =>
  `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}`;

/** Zoom so that a circle of `radiusM` is about `px` pixels in radius, plus the real pixel radius at that zoom. */
export function radarZoom(lat: number, radiusM: number, px: number) {
  const mpp0 = 156543.03392 * Math.cos((lat * Math.PI) / 180);
  const z = Math.min(20, Math.max(3, Math.ceil(Math.log2((mpp0 * px) / radiusM))));
  return { z, rPx: radiusM / (mpp0 / 2 ** z) };
}

/** Web-mercator helpers for the radar map. */
export function radarView(lat: number, radiusM: number, px: number) {
  const mpp0 = 156543.03392 * Math.cos((lat * Math.PI) / 180);
  const z = Math.min(19, Math.max(3, Math.floor(Math.log2((mpp0 * px) / radiusM))));
  return { z, rPx: radiusM / (mpp0 / 2 ** z) };
}
