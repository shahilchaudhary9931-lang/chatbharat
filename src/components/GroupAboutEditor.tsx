import { useState } from "react";
import { createPortal } from "react-dom";

const DURATIONS: { key: string; days: number | null; en: string; hi: string }[] = [
  { key: "always", days: null, en: "Always", hi: "हमेशा" },
  { key: "1d", days: 1, en: "1 day", hi: "1 दिन" },
  { key: "7d", days: 7, en: "1 week", hi: "1 हफ़्ता" },
  { key: "30d", days: 30, en: "30 days", hi: "30 दिन" },
];

const SUGGESTIONS: { icon: string; en: string; hi: string }[] = [
  { icon: "📚", en: "Study group", hi: "पढ़ाई का ग्रुप" },
  { icon: "🎉", en: "Just for fun", hi: "बस मज़े के लिए" },
  { icon: "📅", en: "Planning an event", hi: "प्लानिंग चल रही है" },
  { icon: "🤝", en: "Be kind, no spam", hi: "प्यार से रहो, स्पैम नहीं" },
  { icon: "💼", en: "Work updates only", hi: "सिर्फ़ काम की बातें" },
];

/** Full-screen "About" editor for a group (text, how long it shows, quick suggestions). */
export function GroupAboutEditor({ initial, initialShow, hi, busy, onSave, onClose }: {
  initial: string;
  initialShow: boolean;
  hi: boolean;
  busy: boolean;
  onSave: (about: string, days: number | null, show: boolean) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const [dur, setDur] = useState("always");
  const [show, setShow] = useState(initialShow);
  const days = DURATIONS.find((d) => d.key === dur)?.days ?? null;

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-background flex flex-col anim-page">
      <header className="px-3 py-4 flex items-center gap-3 shrink-0">
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted press" aria-label="back">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="text-xl font-bold">{hi ? "ग्रुप के बारे में" : "About"}</div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-28">
        <div className="flex items-center gap-3 rounded-2xl border-2 border-border focus-within:border-primary px-4 py-3">
          <span className="text-2xl" aria-hidden>😀</span>
          <input
            autoFocus
            value={text}
            maxLength={200}
            onChange={(e) => setText(e.target.value)}
            placeholder={hi ? "ग्रुप के बारे में लिखें…" : "Tell people what this group is about…"}
            className="flex-1 bg-transparent outline-none text-base font-medium"
          />
          <span className="text-[11px] text-muted-foreground">{text.length}/200</span>
        </div>

        <div className="flex flex-wrap gap-2 mt-4">
          {DURATIONS.map((d) => (
            <button
              key={d.key}
              onClick={() => setDur(d.key)}
              className={`rounded-full border px-4 py-2 text-sm font-medium press ${dur === d.key ? "border-primary text-primary bg-primary/10" : "border-border text-muted-foreground"}`}
            >
              🕒 {hi ? d.hi : d.en}
            </button>
          ))}
        </div>

        <button
          onClick={() => setShow((v) => !v)}
          className="w-full mt-4 flex items-center justify-between gap-3 rounded-2xl bg-muted px-4 py-3 text-left press"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{hi ? "सबको हेडर और बैनर में दिखाएँ" : "Show to everyone in header & banner"}</span>
            <span className="block text-xs text-muted-foreground">{hi ? "बंद करने पर सिर्फ़ ग्रुप इन्फ़ो में दिखेगा" : "When off, it only appears in group info"}</span>
          </span>
          <span className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${show ? "bg-primary" : "bg-border"}`}>
            <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${show ? "translate-x-5" : ""}`} />
          </span>
        </button>

        <div className="mt-6 mb-2 text-sm font-semibold text-muted-foreground">{hi ? "सुझाव" : "Suggestions"}</div>
        {SUGGESTIONS.map((s) => (
          <button
            key={s.en}
            onClick={() => setText(`${s.icon} ${hi ? s.hi : s.en}`)}
            className="w-full flex items-center gap-4 py-4 text-left hover:bg-muted/40 press"
          >
            <span className="text-2xl w-9 text-center">{s.icon}</span>
            <span className="text-base font-semibold">{hi ? s.hi : s.en}</span>
          </button>
        ))}
      </div>

      <div className="fixed bottom-0 left-0 right-0 flex items-center justify-between px-5 py-4 bg-card border-t border-border rounded-t-3xl" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <button onClick={() => onSave("", null, show)} className="text-sm text-destructive press">{hi ? "हटाएँ" : "Clear"}</button>
        <button
          onClick={() => onSave(text.trim(), days, show)}
          disabled={busy}
          className="w-14 h-14 rounded-full flex items-center justify-center text-primary-foreground shadow-lg press disabled:opacity-60"
          style={{ background: "var(--color-primary)" }}
          aria-label="save"
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        </button>
      </div>
    </div>,
    document.body,
  );
}
