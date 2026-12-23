import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BarChart3, Check, CheckCircle2, Plus, X } from "lucide-react";
import { MAX_POLL_OPTIONS, parsePoll, type PollData, type PollVote } from "@/lib/group-poll";
import { tick } from "@/lib/feedback";

/** Chip above the composer when the typed text looks like poll options. */
export function TurnIntoPollChip({ onTap, hi }: { onTap: () => void; hi: boolean }) {
  return (
    <button
      type="button"
      onPointerDown={(e) => e.preventDefault()}
      onClick={onTap}
      className="mb-1 ml-1 inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-card px-3 py-1.5 text-xs font-semibold text-primary shadow-sm press anim-slide-up"
    >
      <BarChart3 size={14} strokeWidth={2.1} />
      {hi ? "पोल बनाएँ?" : "Turn into poll?"}
    </button>
  );
}

/** Green "✓ Answer" pill shown on a reply that was marked as the answer. */
export function AnswerBadge({ hi, onTap }: { hi: boolean; onTap?: () => void }) {
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onTap?.(); }}
      className="mb-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400"
    >
      <Check size={12} strokeWidth={3} />{hi ? "जवाब" : "Answer"}
    </button>
  );
}

/** The poll inside a chat bubble: tap an option to vote, tap it again to take the vote back. */
export function PollBody({
  text, votes, me, onVote, hi,
}: { text: string; votes: PollVote[]; me: string | undefined; onVote: (idx: number) => void; hi: boolean }) {
  const poll = parsePoll(text);
  if (!poll) return <span className="text-muted-foreground">📊 Poll</span>;
  const total = votes.length;
  const mine = votes.find((v) => v.user_id === me)?.option_idx;
  return (
    <div className="min-w-[13rem]">
      <div className="mb-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
        <BarChart3 size={11} strokeWidth={2.2} />{hi ? "पोल" : "Poll"}
      </div>
      {poll.q && <div className="mb-1.5 font-semibold break-words">{poll.q}</div>}
      <div className="space-y-1.5">
        {poll.o.map((opt, i) => {
          const n = votes.filter((v) => v.option_idx === i).length;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const on = mine === i;
          return (
            <button
              key={i}
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); tick(); onVote(i); }}
              className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-[13px] press ${on ? "border-primary" : "border-border"}`}
            >
              <span className="absolute inset-y-0 left-0 transition-all duration-300" style={{ width: `${pct}%`, background: "color-mix(in oklab, var(--color-primary) 22%, transparent)" }} />
              <span className="relative flex items-center gap-2">
                {on ? <CheckCircle2 size={16} strokeWidth={2.2} className="text-primary shrink-0" /> : <span className="h-4 w-4 shrink-0 rounded-full border border-muted-foreground/50" />}
                <span className="flex-1 break-words">{opt}</span>
                <span className="text-xs font-semibold tabular-nums text-muted-foreground">{n}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-1 text-[10px] text-muted-foreground">
        {total} {hi ? "वोट" : total === 1 ? "vote" : "votes"}
      </div>
    </div>
  );
}

/** Bottom sheet to create a poll (prefilled from the typed draft). */
export function PollSheet({
  open, initial, onClose, onSend, hi,
}: { open: boolean; initial: PollData | null; onClose: () => void; onSend: (q: string, o: string[]) => void; hi: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<string[]>(["", ""]);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    setQ(initial?.q ?? "");
    setOpts(initial?.o?.length ? initial.o : ["", ""]);
  }, [open, initial]);
  if (!open || !mounted) return null;

  const filled = opts.map((x) => x.trim()).filter(Boolean);
  const ok = q.trim().length > 0 && filled.length >= 2;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 anim-fade" onClick={onClose}>
      <div className="w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden rounded-t-2xl bg-card text-foreground shadow-2xl anim-slide-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <div className="inline-flex items-center gap-2 font-semibold"><BarChart3 size={18} strokeWidth={2.1} />{hi ? "पोल बनाएँ" : "Create poll"}</div>
          <button onClick={onClose} aria-label={hi ? "बंद करें" : "Close"} className="w-8 h-8 rounded-full bg-muted flex items-center justify-center press"><X size={16} strokeWidth={2} /></button>
        </div>
        <div className="overflow-y-auto px-4 pb-3 space-y-2">
          <input
            value={q}
            maxLength={140}
            onChange={(e) => setQ(e.target.value)}
            placeholder={hi ? "सवाल" : "Question"}
            className="w-full rounded-xl bg-muted px-3 py-2.5 text-sm font-semibold outline-none"
          />
          {opts.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                value={o}
                maxLength={80}
                onChange={(e) => setOpts((p) => p.map((x, j) => (j === i ? e.target.value : x)))}
                placeholder={`${hi ? "विकल्प" : "Option"} ${i + 1}`}
                className="flex-1 rounded-xl bg-muted px-3 py-2.5 text-sm outline-none"
              />
              {opts.length > 2 && (
                <button onClick={() => setOpts((p) => p.filter((_, j) => j !== i))} aria-label={hi ? "हटाएँ" : "Remove"} className="w-8 h-8 rounded-full bg-muted flex items-center justify-center press">
                  <X size={14} strokeWidth={2} />
                </button>
              )}
            </div>
          ))}
          {opts.length < MAX_POLL_OPTIONS && (
            <button onClick={() => setOpts((p) => [...p, ""])} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary press py-1">
              <Plus size={16} strokeWidth={2.2} />{hi ? "विकल्प जोड़ें" : "Add option"}
            </button>
          )}
        </div>
        <div className="flex gap-2 px-4 pb-4 pt-1">
          <button onClick={onClose} className="flex-1 rounded-full py-3 text-sm font-semibold bg-muted press">{hi ? "रद्द करें" : "Cancel"}</button>
          <button
            disabled={!ok}
            onClick={() => onSend(q.trim(), filled)}
            className="flex-1 rounded-full py-3 text-sm font-semibold text-primary-foreground press disabled:opacity-50"
            style={{ background: "var(--color-primary)" }}
          >
            {hi ? "पोल भेजें" : "Send poll"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
