import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { IconBadge, Ic } from "@/components/AppIcon";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { SettingsHeader, Section } from "@/components/SettingsShell";
import { useI18n } from "@/lib/i18n";
import {
  getVolume, isKindEnabled, isMasterOn, playSound, setKindEnabled, setMasterOn, setVolume,
  type SoundKind,
} from "@/lib/ui-sound";

export const Route = createFileRoute("/settings/advanced")({
  head: () => ({ meta: [{ title: "Advanced settings | kothrix" }] }),
  component: AdvancedSettings,
});

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="relative w-12 h-7 rounded-full shrink-0 transition-colors duration-200"
      style={{ background: on ? "var(--color-primary)" : "var(--color-muted)" }}
    >
      <span
        className="absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform duration-200"
        style={{ transform: on ? "translateX(20px)" : "translateX(0)" }}
      />
    </button>
  );
}

function AdvancedSettings() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true }); // soft bounce at the top/bottom
  const { lang } = useI18n();
  const hi = lang === "hi";
  const [master, setMaster] = useState(true);
  const [vol, setVol] = useState(70);
  const [kinds, setKinds] = useState<Record<SoundKind, boolean>>({ tap: true, sent: true, received: true, ring: true });

  useEffect(() => {
    setMaster(isMasterOn());
    setVol(getVolume());
    setKinds({
      tap: isKindEnabled("tap"),
      sent: isKindEnabled("sent"),
      received: isKindEnabled("received"),
      ring: isKindEnabled("ring"),
    });
  }, []);

  const toggleKind = (k: SoundKind, on: boolean) => {
    setKindEnabled(k, on);
    setKinds((p) => ({ ...p, [k]: on }));
    if (on && master) setTimeout(() => playSound(k, true), 30);
  };

  const rows: { k: SoundKind; icon: string; title: string; sub: string }[] = [
    {
      k: "tap", icon: "👆",
      title: hi ? "बटन की आवाज़ और पॉप" : "Button tap sound & pop",
      sub: hi ? "बटन दबाने पर हल्की आवाज़" : "Soft sound when you press buttons",
    },
    {
      k: "sent", icon: "📤",
      title: hi ? "संदेश भेजने की आवाज़" : "Message sent sound",
      sub: hi ? "संदेश भेजते समय छोटी आवाज़" : "A short sound when you send a message",
    },
    {
      k: "received", icon: "📥",
      title: hi ? "संदेश मिलने की आवाज़" : "Message received sound",
      sub: hi ? "खुली चैट में नया संदेश आने पर" : "When a new message arrives in the open chat",
    },
    {
      k: "ring", icon: "📞",
      title: hi ? "कॉल की रिंगटोन" : "Call ringtone",
      sub: hi ? "बंद करने पर सिर्फ़ वाइब्रेशन होगा" : "If off, an incoming call only vibrates",
    },
  ];

  return (
    <div ref={pageRef} className="min-h-screen bg-background pb-10">
      <SettingsHeader title={hi ? "एडवांस सेटिंग्स" : "Advanced settings"} back="/settings" />
      <Section title={hi ? "आवाज़ें" : "Sounds"}>
        <div className="flex items-center gap-4 py-3.5 px-4 border-b border-border/60">
          <IconBadge icon={master ? "🔔" : "🔕"} />
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-medium">{hi ? "सभी आवाज़ें" : "All sounds"}</div>
            <div className="text-xs text-muted-foreground">{hi ? "बंद करने पर नीचे की सभी आवाज़ें बंद" : "Turn off to silence everything below"}</div>
          </div>
          <Switch
            on={master}
            label="all sounds"
            onChange={(v) => {
              setMasterOn(v);
              setMaster(v);
              if (v) setTimeout(() => playSound("tap", true), 30);
            }}
          />
        </div>
        <div className={`py-3.5 px-4 border-b border-border/60 ${master ? "" : "opacity-50"}`}>
          <div className="flex items-center justify-between mb-2">
            <div className="text-[15px] font-medium">{hi ? "आवाज़ का वॉल्यूम" : "Sound volume"}</div>
            <div className="text-sm font-semibold" style={{ color: "var(--color-primary)" }}>{vol}%</div>
          </div>
          <div className="flex items-center gap-3">
            <Ic e="🔈" />
            <input
              data-no-sound
              type="range"
              min={10}
              max={100}
              step={5}
              value={vol}
              aria-label="volume"
              className="flex-1 h-2 accent-[var(--color-primary)]"
              onChange={(e) => {
                const v = Number(e.target.value);
                setVol(v);
                setVolume(v);
              }}
              onPointerUp={() => playSound("tap", true)}
              onKeyUp={() => playSound("tap", true)}
            />
            <Ic e="🔊" />
          </div>
          <div className="text-xs text-muted-foreground mt-1.5">
            {hi ? "कम या ज़्यादा करें। छोड़ने पर नमूना बजेगा।" : "Make sounds quieter or louder. A sample plays when you let go."}
          </div>
        </div>
        {rows.map((r) => (
          <div key={r.k} className={`flex items-center gap-4 py-3.5 px-4 border-b border-border/60 ${master ? "" : "opacity-50"}`}>
            <IconBadge icon={r.icon} />
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-medium">{r.title}</div>
              <div className="text-xs text-muted-foreground">{r.sub}</div>
            </div>
            <button
              data-no-sound
              onClick={() => playSound(r.k, true)}
              className="px-2.5 py-1 rounded-full text-xs border border-border press"
              aria-label="preview"
            >
              ▶
            </button>
            <Switch on={kinds[r.k]} label={r.title} onChange={(v) => toggleKind(r.k, v)} />
          </div>
        ))}
      </Section>
      <p className="px-5 pt-3 text-xs text-muted-foreground">
        {hi
          ? "ये सेटिंग्स सिर्फ़ इसी फ़ोन पर लागू होती हैं। फ़ोन साइलेंट हो तो आवाज़ नहीं आएगी।"
          : "These settings apply to this phone only. Nothing will play if your phone is on silent."}
      </p>
    </div>
  );
}
