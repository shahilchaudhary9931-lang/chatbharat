import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

// A poll is a normal group message: "📊POLL|{"q":"...","o":["a","b"]}". Only the votes live in a table (SQL 26).
export const POLL_PREFIX = "📊POLL|";
export const MAX_POLL_OPTIONS = 10;
export interface PollData { q: string; o: string[] }

export const isPollText = (t: string | null | undefined) => !!t && t.startsWith(POLL_PREFIX);

export function parsePoll(text: string | null | undefined): PollData | null {
  if (!isPollText(text)) return null;
  try {
    const j = JSON.parse((text as string).slice(POLL_PREFIX.length));
    if (typeof j.q !== "string" || !Array.isArray(j.o)) return null;
    const o = j.o.filter((x: unknown): x is string => typeof x === "string" && x.trim() !== "").slice(0, MAX_POLL_OPTIONS);
    return o.length >= 2 ? { q: j.q, o } : null;
  } catch {
    return null;
  }
}

export const buildPollText = (q: string, o: string[]) =>
  POLL_PREFIX + JSON.stringify({ q: q.trim().slice(0, 140), o: o.map((x) => x.trim().slice(0, 80)).filter(Boolean).slice(0, MAX_POLL_OPTIONS) });

/** One-line preview for lists / replies / pins. */
export function pollPreview(text: string): string {
  const p = parsePoll(text);
  return `📊 ${p?.q || "Poll"}`;
}

const clean = (s: string) => s.replace(/^\s*(?:[-*•–]|\d{1,2}[.)])\s+/, "").trim();

/**
 * Does the draft look like poll options?
 *  - 2+ non-empty lines (e.g. pasted list). First line is the question when it ends with ? or :, or when there are 3+ lines.
 *  - or one line like "Where to eat? | Pizza | Biryani".
 */
export function detectPollDraft(draft: string): PollData | null {
  const text = draft.trim();
  if (!text || isPollText(text)) return null;
  let parts: string[] = [];
  if (text.includes("\n")) parts = text.split(/\r?\n/).map(clean).filter(Boolean);
  else if (text.includes("|")) parts = text.split("|").map(clean).filter(Boolean);
  if (parts.length < 2) return null;
  let q = "";
  let o = parts;
  const asksQuestion = /[?:：]$/.test(parts[0]);
  if (asksQuestion && parts.length >= 3) { q = parts[0].replace(/[:：]$/, ""); o = parts.slice(1); }
  else if (!asksQuestion && parts.length >= 3 && text.includes("\n")) { q = parts[0]; o = parts.slice(1); }
  o = o.slice(0, MAX_POLL_OPTIONS).map((x) => x.slice(0, 80));
  return o.length >= 2 ? { q: q.slice(0, 140), o } : null;
}

// ---------- votes ----------
export interface PollVote { message_id: string; user_id: string; option_idx: number }

export function useGroupPollVotes(groupId: string, enabled: boolean, me: string | undefined) {
  const [votes, setVotes] = useState<Map<string, PollVote[]>>(new Map());
  const alive = useRef(true);

  const load = useCallback(async () => {
    const { data, error } = await db.from("group_poll_votes").select("message_id, user_id, option_idx").eq("group_id", groupId);
    if (error || !alive.current) return; // table missing -> polls just show 0 votes
    const m = new Map<string, PollVote[]>();
    for (const v of (data ?? []) as PollVote[]) m.set(v.message_id, [...(m.get(v.message_id) ?? []), v]);
    setVotes(m);
  }, [groupId]);

  useEffect(() => {
    alive.current = true;
    if (!enabled) return;
    void load();
    const ch = supabase
      .channel(`poll-votes-${groupId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_poll_votes", filter: `group_id=eq.${groupId}` }, () => { void load(); })
      .subscribe();
    return () => { alive.current = false; void supabase.removeChannel(ch); };
  }, [groupId, enabled, load]);

  /** Tap an option: vote, change vote, or tap your current option again to remove it. Returns "" or an error text. */
  const castVote = async (messageId: string, idx: number): Promise<string> => {
    if (!me) return "not signed in";
    const mine = (votes.get(messageId) ?? []).find((v) => v.user_id === me);
    const without = (votes.get(messageId) ?? []).filter((v) => v.user_id !== me);
    const next: PollVote[] = mine?.option_idx === idx ? without : [...without, { message_id: messageId, user_id: me, option_idx: idx }];
    setVotes((prev) => new Map(prev).set(messageId, next));
    let error: { message?: string } | null = null;
    if (mine?.option_idx === idx) ({ error } = await db.from("group_poll_votes").delete().eq("message_id", messageId).eq("user_id", me));
    else if (mine) ({ error } = await db.from("group_poll_votes").update({ option_idx: idx }).eq("message_id", messageId).eq("user_id", me));
    else ({ error } = await db.from("group_poll_votes").insert({ group_id: groupId, message_id: messageId, option_idx: idx }));
    if (error) { void load(); return String(error.message ?? "error"); }
    return "";
  };

  return { votes, castVote };
}

// ---------- "Mark as Answer" ----------
export function useGroupAnswers(groupId: string, enabled: boolean) {
  const [answers, setAnswers] = useState<Map<string, string>>(new Map()); // answer message id -> question id
  const alive = useRef(true);

  const load = useCallback(async () => {
    const { data, error } = await db.from("group_answers").select("question_id, answer_id").eq("group_id", groupId);
    if (error || !alive.current) return;
    setAnswers(new Map(((data ?? []) as { question_id: string; answer_id: string }[]).map((r) => [r.answer_id, r.question_id])));
  }, [groupId]);

  useEffect(() => {
    alive.current = true;
    if (!enabled) return;
    void load();
    const ch = supabase
      .channel(`group-answers-${groupId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_answers", filter: `group_id=eq.${groupId}` }, () => { void load(); })
      .subscribe();
    return () => { alive.current = false; void supabase.removeChannel(ch); };
  }, [groupId, enabled, load]);

  const mark = async (answerId: string, questionId: string): Promise<string> => {
    setAnswers((prev) => {
      const next = new Map([...prev].filter(([, q]) => q !== questionId)); // one answer per question
      next.set(answerId, questionId);
      return next;
    });
    const { error } = await db.rpc("mark_group_answer", { p_answer: answerId });
    if (error) { void load(); return String(error.message ?? "error"); }
    return "";
  };

  const unmark = async (answerId: string): Promise<string> => {
    setAnswers((prev) => { const next = new Map(prev); next.delete(answerId); return next; });
    const { error } = await db.rpc("unmark_group_answer", { p_answer: answerId });
    if (error) { void load(); return String(error.message ?? "error"); }
    return "";
  };

  return { answers, mark, unmark };
}
