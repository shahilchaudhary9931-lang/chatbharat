import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { decryptDm, isE2eeText, LOCKED_TEXT } from "@/lib/e2ee";
import { isGroupSealed, openGroupText } from "@/lib/group-e2ee";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type EditKind = "dm" | "group";
export interface MsgEdit {
  id: string;
  kind: EditKind;
  message_id: string;
  previous_text: string;
  new_text: string;
  edited_at: string;
}

export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Can I still edit this message? (server checks the same rules) */
export function canEditMessage(m: {
  sender_id: string; created_at: string; message_text: string; attachment_type?: string | null;
  attachment_path?: string | null; deleted_for_everyone?: boolean; deliveryState?: string;
}, me: string | undefined | null): boolean {
  if (!me || m.sender_id !== me || m.deleted_for_everyone || m.deliveryState) return false;
  if (m.message_text.startsWith("📍LOCK|") || m.message_text.startsWith("📊POLL|") || m.message_text.startsWith("👁ONCE|")) return false;
  if (m.attachment_type?.startsWith("audio/")) return false;
  if (!m.message_text.trim() && !m.attachment_path) return false;
  return Date.now() - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;
}

/** Returns "" on success, otherwise a short code (edit_window, no_change, empty, not_editable, ...). */
export async function editMessage(kind: EditKind, id: string, text: string): Promise<string> {
  const { error } = await db.rpc("edit_message", { p_kind: kind, p_id: id, p_text: text });
  if (!error) return "";
  const msg = String(error.message ?? "");
  const known = ["edit_window", "no_change", "empty", "not_editable", "too_long", "deleted", "not_allowed", "not_found"];
  const hit = known.find((k) => msg.includes(k));
  if (hit) return hit;
  if (/could not find the function|schema cache|PGRST202/i.test(msg + String(error.code ?? ""))) return "no_sql";
  return `error:${msg.slice(0, 120)}`;
}

export function editErrorText(code: string, hi: boolean): string {
  const t: Record<string, [string, string]> = {
    edit_window: ["Edit time (24 h) is over", "एडिट का समय (24 घंटे) खत्म हो गया"],
    no_change: ["Nothing changed", "कुछ बदला नहीं"],
    empty: ["Message can't be empty", "संदेश खाली नहीं हो सकता"],
    not_editable: ["This message can't be edited", "यह संदेश एडिट नहीं हो सकता"],
    too_long: ["Message is too long", "संदेश बहुत लंबा है"],
    deleted: ["Message was deleted", "संदेश हटा दिया गया है"],
    no_sql: ["Edit function not found on server (run SQL 25 again)", "सर्वर पर एडिट फ़ंक्शन नहीं मिला (SQL 25 दोबारा चलाएँ)"],
  };
  if (code.startsWith("error:")) return `${hi ? "एडिट नहीं हो सका" : "Couldn't edit"}: ${code.slice(6)}`;
  const row = t[code] ?? ["Couldn't edit the message", "संदेश एडिट नहीं हो सका"];
  return hi ? row[1] : row[0];
}

/**
 * Loads edit history for the messages on screen and keeps it live.
 * Fails soft: if SQL 25 hasn't been run the map just stays empty (no badges).
 */
export function useMessageEdits(kind: EditKind, scope: string, ids: string[], enabled: boolean) {
  const [map, setMap] = useState<Map<string, MsgEdit[]>>(new Map());
  const fetched = useRef<Set<string>>(new Set());
  const idsRef = useRef<Set<string>>(new Set());
  idsRef.current = new Set(ids);
  const key = ids.length ? `${ids.length}:${ids[ids.length - 1]}` : "0";

  const add = (rowsIn: MsgEdit[]) => {
    if (!rowsIn.length) return;
    // DM edit history of encrypted messages is ciphertext on the server: open it here (scope = the other person's id)
    if (kind === "dm" && rowsIn.some((r) => isE2eeText(r.previous_text) || isE2eeText(r.new_text))) {
      void Promise.all(rowsIn.map(async (r) => {
        const open = async (t: string) => (isE2eeText(t) ? (await decryptDm(scope, t)) ?? LOCKED_TEXT : t);
        return { ...r, previous_text: await open(r.previous_text), new_text: await open(r.new_text) };
      })).then(put);
      return;
    }
    if (kind === "group" && rowsIn.some((r) => isGroupSealed(r.previous_text) || isGroupSealed(r.new_text))) {
      void Promise.all(rowsIn.map(async (r) => ({ ...r, previous_text: await openGroupText(scope, r.previous_text), new_text: await openGroupText(scope, r.new_text) }))).then(put);
      return;
    }
    put(rowsIn);
  };
  const put = (rows: MsgEdit[]) => {
    setMap((prev) => {
      const next = new Map(prev);
      for (const r of rows) {
        const list = next.get(r.message_id) ?? [];
        if (list.some((x) => x.id === r.id)) continue;
        next.set(r.message_id, [...list, r].sort((a, b) => a.edited_at.localeCompare(b.edited_at)));
      }
      return next;
    });
  };

  useEffect(() => {
    if (!enabled) return;
    const fresh = ids.filter((id) => !fetched.current.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => fetched.current.add(id));
    let alive = true;
    void (async () => {
      for (let i = 0; i < fresh.length; i += 100) {
        const chunk = fresh.slice(i, i + 100);
        const { data, error } = await db
          .from("message_edits")
          .select("id, kind, message_id, previous_text, new_text, edited_at")
          .eq("kind", kind)
          .in("message_id", chunk)
          .order("edited_at", { ascending: true });
        if (error) return; // table missing -> no badges
        if (alive) add((data ?? []) as MsgEdit[]);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, kind]);

  useEffect(() => {
    if (!enabled) return;
    const ch = supabase
      .channel(`edits-${kind}-${scope}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "message_edits" }, (payload) => {
        const r = payload.new as MsgEdit;
        if (r.kind === kind && idsRef.current.has(r.message_id)) add([r]);
      })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, kind, scope]);

  const refresh = (id: string) => {
    void (async () => {
      const { data, error } = await db
        .from("message_edits")
        .select("id, kind, message_id, previous_text, new_text, edited_at")
        .eq("kind", kind).eq("message_id", id).order("edited_at", { ascending: true });
      if (!error) add((data ?? []) as MsgEdit[]);
    })();
  };

  return { edits: useMemo(() => map, [map]), refresh };
}

// ---------- word diff ----------
export interface DiffPart { t: string; op: "same" | "add" | "del" }

/** Word-level diff (LCS). Falls back to whole-text del+add for very long texts. */
export function diffWords(a: string, b: string): DiffPart[] {
  const A = a.split(/(\s+)/).filter((x) => x !== "");
  const B = b.split(/(\s+)/).filter((x) => x !== "");
  if (A.length > 1200 || B.length > 1200) return [{ t: a, op: "del" }, { t: b, op: "add" }];
  const n = A.length, m = B.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const out: DiffPart[] = [];
  const push = (t: string, op: DiffPart["op"]) => {
    const last = out[out.length - 1];
    if (last && last.op === op) last.t += t; else out.push({ t, op });
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { push(A[i], "same"); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { push(A[i], "del"); i++; }
    else { push(B[j], "add"); j++; }
  }
  while (i < n) push(A[i++], "del");
  while (j < m) push(B[j++], "add");
  return out;
}
