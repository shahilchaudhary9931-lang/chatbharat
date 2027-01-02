import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, EyeOff } from "lucide-react";
import { Linkify } from "@/components/Linkify";
import { MessageExtras } from "@/components/chat-extras/MessageExtras";
import { addContact } from "@/lib/contacts";
import { blockUser, reportUser } from "@/lib/chat-db";
import { checkMessage } from "@/lib/safetyFilters";
import type { SafetySettings } from "@/lib/safety-settings";

const revealed = new Set<string>(); // stays revealed until the app is closed

export interface SafetyContext {
  myId: string;
  contacts: ReadonlySet<string>;
  settings: SafetySettings;
  /** set by 1-to-1 chat to use its own report / block screens */
  onReport?: () => void;
  onBlock?: () => void;
}

/** Text of one decrypted message, with the on-device safety checks applied. */
export function SafeMessage({ id, text, senderId, safety, hi, extras = true }: {
  id: string; text: string; senderId: string; safety: SafetyContext; hi: boolean; extras?: boolean;
}) {
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ask, setAsk] = useState<null | { open: string; reasons: string[] } | "report" | "block">(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { guardLinks, links, suspicious, hide, harmful } = checkMessage(text, {
    fromMe: senderId === safety.myId,
    unknownSender: !safety.contacts.has(senderId),
    reportSpamLinks: safety.settings.report_spam_links,
    detectAbusive: safety.settings.detect_abusive_behavior,
  });
  const key = `${id}:${text}`; // an edited message is hidden again

  const confirm = async () => {
    setBusy(true);
    let ok = false;
    try {
      if (ask === "report") ok = !(await reportUser(senderId, "Harmful message", [{ from: senderId, at: new Date().toISOString(), text }])).error;
      else {
        const { error } = await blockUser(senderId);
        ok = !error || error.code === "23505";
      }
    } catch { ok = false; }
    setBusy(false);
    setNote(ok ? (ask === "report" ? "Report sent" : "Blocked") : "Failed. Check your internet and try again.");
    setAsk(null);
  };

  const prompt = harmful && (
    <span className="mt-1 block text-[11px] text-muted-foreground">
      {hi ? "इस संदेश में नुकसानदेह बात हो सकती है।" : "This message may contain harmful content."}{" "}
      <button type="button" onClick={(e) => { e.stopPropagation(); if (safety.onReport) safety.onReport(); else setAsk("report"); }} className="font-semibold underline press">{hi ? "रिपोर्ट" : "Report"}</button>{" · "}
      <button type="button" onClick={(e) => { e.stopPropagation(); if (safety.onBlock) safety.onBlock(); else setAsk("block"); }} className="font-semibold underline press text-destructive">{hi ? "ब्लॉक" : "Block"}</button>
      {note && <span role="status" className="block font-semibold">{note}</span>}
    </span>
  );

  // a portal, so the bubble's press and animation styles don't affect the dialog
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const dialog = ask && createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-5"
      onClick={(e) => { stop(e); if (!busy) setAsk(null); }} onPointerDown={stop} onPointerUp={stop} onContextMenu={stop}>
      <div role="dialog" aria-modal="true" onClick={stop} className="w-full max-w-sm rounded-2xl bg-card text-foreground p-5">
        <h3 className="font-semibold text-base">
          {ask === "report" ? "Report this sender?" : ask === "block" ? "Block this sender?" : "Open this link?"}
        </h3>
        {typeof ask === "object" ? (
          <>
            <p className="mt-2 break-all rounded-lg bg-muted px-3 py-2 text-xs">{ask.open}</p>
            {ask.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-destructive font-semibold">{ask.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
            <p className="mt-2 text-xs text-muted-foreground">Open it only if you trust the sender.</p>
          </>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            {ask === "report" ? "This one message is sent to the kothrix team unencrypted." : "They will not be able to message or call you."}
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={busy} onClick={() => setAsk(null)} className="flex-1 py-2.5 rounded-full border border-border text-sm font-semibold press">Cancel</button>
          {typeof ask === "object" ? (
            <a href={ask.open} target="_blank" rel="noopener noreferrer nofollow" onClick={() => setAsk(null)} className="flex-1 py-2.5 rounded-full bg-destructive text-white text-center text-sm font-semibold press">Open anyway</a>
          ) : (
            <button type="button" disabled={busy} onClick={() => void confirm()} className="flex-1 py-2.5 rounded-full bg-destructive text-white text-sm font-semibold press disabled:opacity-50">{busy ? "Please wait…" : "Confirm"}</button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );

  // unknown sender: links never open directly, each one asks first
  const guarded = () => {
    const out: ReactNode[] = [];
    let last = 0;
    links.forEach((l, i) => {
      const at = text.indexOf(l.raw, last);
      if (at < 0) return;
      out.push(text.slice(last, at));
      out.push(
        <button key={i} type="button" onClick={(e) => { e.stopPropagation(); setAsk({ open: l.href, reasons: l.reasons }); }}
          className="inline text-left underline underline-offset-2 break-all press">{l.raw}</button>,
      );
      last = at + l.raw.length;
    });
    out.push(text.slice(last));
    return out;
  };

  if (hide && !revealed.has(key)) {
    return (
      <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); revealed.add(key); redraw((n) => n + 1); }}
        className="relative block min-w-[13rem] max-w-full overflow-hidden rounded-lg text-left press"
      >
        <span aria-hidden className="block select-none whitespace-pre-wrap break-words" style={{ filter: "blur(7px)" }}>
          {"▇▇▇▇ ▇▇▇ ▇▇▇▇▇ ▇▇▇▇ ▇▇▇"}
        </span>
        <span className="absolute inset-0 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-center px-1">
          <EyeOff size={13} className="shrink-0" />
          {hi ? "आपत्तिजनक हो सकता है · देखने के लिए टैप करें" : "Potentially offensive message · Tap to view"}
        </span>
      </button>
      {prompt}
      {dialog}
      </>
    );
  }

  return (
    <>
      {guardLinks && !suspicious && (
        <span role="alert" className="mb-1 flex items-center gap-1.5 rounded-lg border border-yellow-400 bg-yellow-100 px-2 py-1 text-[11px] font-semibold text-yellow-900">
          <AlertTriangle size={14} className="shrink-0" />
          <span className="flex-1">{hi ? "सावधान: अनजान व्यक्ति का link" : "Caution: Link from an unknown sender"}</span>
        </span>
      )}
      <span className="whitespace-pre-wrap break-words">{guardLinks ? guarded() : <Linkify text={text} />}</span>
      {/* a link preview would open the link from the server */}
      {extras && !guardLinks && <MessageExtras text={text} hi={hi} />}
      {suspicious && (
        <span role="alert" className="mt-1 block rounded-lg bg-red-600 px-2 py-1.5 text-[11px] font-semibold text-white">
          {hi ? "⚠️ संदिग्ध link मिला। भेजने वाले पर भरोसा न हो तो क्लिक न करें।" : "⚠️ Suspicious link detected. Do not click unless you trust the sender."}
        </span>
      )}
      {guardLinks && (
        <button type="button" onClick={(e) => { e.stopPropagation(); setFailed(false); void addContact(safety.myId, senderId).then((ok) => setFailed(!ok)); }}
          className="mt-1 block text-[11px] font-semibold underline press">
          {failed ? (hi ? "फिर कोशिश करें" : "Retry") : (hi ? "कॉन्टैक्ट जोड़ें" : "Add contact")}
        </button>
      )}
      {prompt}
      {dialog}
    </>
  );
}
