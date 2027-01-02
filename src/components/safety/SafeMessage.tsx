import { useState, type ReactNode } from "react";
import { AlertTriangle, EyeOff } from "lucide-react";
import { Linkify } from "@/components/Linkify";
import { MessageExtras } from "@/components/chat-extras/MessageExtras";
import { addContact } from "@/lib/contacts";
import { checkMessage } from "@/lib/safetyFilters";
import type { SafetySettings } from "@/lib/safety-settings";

const revealed = new Set<string>(); // stays revealed until the app is closed

export interface SafetyContext {
  myId: string;
  contacts: ReadonlySet<string>;
  settings: SafetySettings;
}

/** Text of one decrypted message, with the on-device safety checks applied. */
export function SafeMessage({ id, text, senderId, safety, hi, extras = true }: {
  id: string; text: string; senderId: string; safety: SafetyContext; hi: boolean; extras?: boolean;
}) {
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState(false);
  const { blockLinks, hide } = checkMessage(text, {
    fromMe: senderId === safety.myId,
    unknownSender: !safety.contacts.has(senderId),
    reportSpamLinks: safety.settings.report_spam_links,
    detectAbusive: safety.settings.detect_abusive_behavior,
  });
  const key = `${id}:${text}`; // an edited message is hidden again

  if (hide && !revealed.has(key)) {
    return (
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
    );
  }

  return (
    <>
      {blockLinks && (
        <span role="alert" className="mb-1 flex items-center gap-1.5 rounded-lg border border-yellow-400 bg-yellow-100 px-2 py-1 text-[11px] font-semibold text-yellow-900">
          <AlertTriangle size={14} className="shrink-0" />
          <span className="flex-1">{hi ? "सावधान: अनजान व्यक्ति का link" : "Caution: Link from an unknown sender"}</span>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setFailed(false); void addContact(safety.myId, senderId).then((ok) => setFailed(!ok)); }}
            className="shrink-0 underline press"
          >
            {failed ? (hi ? "फिर कोशिश करें" : "Retry") : (hi ? "कॉन्टैक्ट जोड़ें" : "Add contact")}
          </button>
        </span>
      )}
      <span className="whitespace-pre-wrap break-words">{blockLinks ? text : <Linkify text={text} />}</span>
      {/* a link preview would open the link from the server and make it tappable */}
      {extras && !blockLinks && <MessageExtras text={text} hi={hi} />}
    </>
  );
}
