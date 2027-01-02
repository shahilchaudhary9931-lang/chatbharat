import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useSafetySettings } from "@/lib/safety-settings";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface ChatContext { show_card: boolean; report_count?: number; created_at?: string }
const NEW_ACCOUNT_MS = 3 * 24 * 60 * 60 * 1000;

/** Safety card for a first message from someone who is not a contact and has not been replied to (SQL 39). */
export function ContextCard({ myId, peerId, name, hasIncoming, hasReplied, hasLink, hi, onBlock, onReport, onError }: {
  myId: string; peerId: string; name: string; hasIncoming: boolean; hasReplied: boolean; hasLink: boolean; hi: boolean;
  onBlock: () => void; onReport: () => void; onError: (text: string) => void;
}) {
  const [info, setInfo] = useState<{ peer: string; ctx: ChatContext } | null>(null);
  const [busy, setBusy] = useState(false);
  const { settings } = useSafetySettings(myId);

  useEffect(() => {
    if (!hasIncoming || hasReplied) return;
    let alive = true;
    void db.rpc("get_chat_context", { current_uid: myId, other_uid: peerId }).then(({ data }: { data: ChatContext | null }) => {
      if (alive && data) setInfo({ peer: peerId, ctx: data });
    });
    return () => { alive = false; };
  }, [myId, peerId, hasIncoming, hasReplied]);

  const ctx = info?.peer === peerId ? info.ctx : null;
  if (!ctx?.show_card || hasReplied) return null;

  const joined = ctx.created_at ? new Date(ctx.created_at) : null;
  const reported = settings.warn_spam_accounts && (ctx.report_count ?? 0) >= 3;
  const fresh = settings.warn_spam_accounts && !!joined && Date.now() - joined.getTime() < NEW_ACCOUNT_MS;

  const addContact = async () => {
    setBusy(true);
    const { error } = await db.from("user_contacts").insert({ contact_id: peerId });
    setBusy(false);
    if (error && error.code !== "23505") return onError(hi ? "कॉन्टैक्ट नहीं जुड़ा" : "Couldn't add contact");
    setInfo({ peer: peerId, ctx: { ...ctx, show_card: false } });
  };

  const button = "flex-1 py-2 rounded-full text-xs font-semibold border press disabled:opacity-50";
  return (
    <div className="shrink-0 mx-3 mt-2 rounded-2xl bg-card border border-border shadow-sm p-3 anim-pop">
      <div className="text-sm font-semibold truncate">{name}</div>
      <div className="text-xs text-muted-foreground">
        {hi ? "आपके कॉन्टैक्ट में नहीं है" : "Not in your contacts"}
        {joined && ` · ${hi ? "जुड़े" : "Joined"} ${joined.toLocaleDateString(hi ? "hi-IN" : "en-IN", { month: "long", year: "numeric" })}`}
      </div>
      {(reported || fresh) && (
        <div role="alert" className="mt-2 rounded-lg bg-destructive/10 text-destructive text-xs font-semibold px-2.5 py-1.5">
          ⚠️ {[reported && (hi ? "कई लोगों ने रिपोर्ट किया है" : "Reported by several people"), fresh && (hi ? "नया अकाउंट (3 दिन से कम)" : "New account (less than 3 days old)")].filter(Boolean).join(" · ")}
        </div>
      )}
      {settings.report_spam_links && hasLink && (
        <div role="alert" className="mt-2 rounded-lg bg-destructive/10 text-destructive text-xs font-semibold px-2.5 py-1.5">
          🔗 {hi ? "अनजान व्यक्ति ने link भेजा है — सोच-समझकर खोलें" : "Link from someone you don't know — think before opening"}
        </div>
      )}
      <div className="mt-2.5 flex gap-2">
        <button onClick={onBlock} className={`${button} border-destructive text-destructive`}>{hi ? "ब्लॉक" : "Block"}</button>
        <button onClick={onReport} className={`${button} border-destructive text-destructive`}>{hi ? "रिपोर्ट" : "Report"}</button>
        <button onClick={() => void addContact()} disabled={busy} className={`${button} border-primary bg-primary text-primary-foreground`}>{hi ? "कॉन्टैक्ट जोड़ें" : "Add contact"}</button>
      </div>
    </div>
  );
}
