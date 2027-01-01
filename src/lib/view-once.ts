import { supabase } from "@/integrations/supabase/client";
import { decryptDm, decryptFile, isE2eePath, isE2eeText, LOCKED_TEXT } from "@/lib/e2ee";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Chat row placeholder: "👁ONCE|{"t":"image","o":1}" (o = already opened). The real content stays on the server (SQL 28). */
export const ONCE_PREFIX = "👁ONCE|";
export type OnceType = "text" | "image" | "audio";
export interface OnceInfo { t: OnceType; o: boolean }

export const isOnceText = (t: string | null | undefined) => !!t && t.startsWith(ONCE_PREFIX);

export function parseOnce(text: string | null | undefined): OnceInfo | null {
  if (!isOnceText(text)) return null;
  try {
    const j = JSON.parse((text as string).slice(ONCE_PREFIX.length));
    if (j.t !== "text" && j.t !== "image" && j.t !== "audio") return null;
    return { t: j.t, o: !!j.o };
  } catch {
    return null;
  }
}

export function oncePreview(text: string): string {
  const t = parseOnce(text)?.t;
  return t === "image" ? "👁 View once photo" : t === "audio" ? "👁 View once voice message" : "👁 View once message";
}

export async function sendViewOnce(args: {
  id: string; to: string; type: OnceType; body?: string; path?: string; mime?: string; replyTo?: string | null;
}): Promise<string> {
  const { error } = await db.rpc("send_view_once", {
    p_id: args.id, p_to: args.to, p_type: args.type, p_body: args.body ?? null,
    p_path: args.path ?? null, p_mime: args.mime ?? null, p_reply: args.replyTo ?? null,
  });
  return error ? String(error.message ?? "error") : "";
}

export type OpenOnceResult =
  | { status: "ok"; type: OnceType; body: string | null; url: string | null }
  | { status: "opened" | "gone" | "not_found" | "error" }
  | { status: "sender"; type: OnceType; opened: boolean };

/** Asks the server to open it. The receiver gets the content exactly once; later calls return "opened". */
export async function openViewOnce(id: string, senderId: string): Promise<OpenOnceResult> {
  const { data, error } = await db.rpc("open_view_once", { p_id: id });
  if (error || !data) return { status: "error" };
  const r = data as { status: string; type?: OnceType; body?: string | null; path?: string | null; opened?: boolean };
  if (r.status === "sender") return { status: "sender", type: r.type as OnceType, opened: !!r.opened };
  if (r.status !== "ok") return { status: r.status as "opened" | "gone" | "not_found" | "error" };
  let url: string | null = null;
  if (r.path) {
    for (let i = 0; i < 3 && !url; i++) {
      const { data: s } = await supabase.storage.from("chat-media").createSignedUrl(r.path, 150);
      url = s?.signedUrl ?? null;
      if (!url) await new Promise((res) => setTimeout(res, 250));
    }
  }
  // open the encrypted parts on this phone (the server only ever had ciphertext)
  if (url && isE2eePath(r.path)) {
    let blob: Blob | null = null;
    for (let i = 0; i < 3 && !blob; i++) {
      const res = await fetch(url).catch(() => null);
      blob = res?.ok ? await decryptFile(senderId, await res.arrayBuffer().catch(() => new ArrayBuffer(0))) : null;
    }
    url = blob ? URL.createObjectURL(blob) : null;
  }
  let body = r.body ?? null;
  if (body && isE2eeText(body)) body = (await decryptDm(senderId, body)) ?? LOCKED_TEXT;
  return { status: "ok", type: r.type as OnceType, body, url };
}
