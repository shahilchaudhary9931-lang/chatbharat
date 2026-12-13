import { THEMES, type ThemeDef } from "@/lib/themes";
import { useTheme } from "@/lib/theme";
import { WallpaperPicker } from "@/components/WallpaperPicker";

function Card({ t, active, onPick }: { t: ThemeDef; active: boolean; onPick: () => void }) {
  return (
    <button
      onClick={onPick}
      className={`relative text-left rounded-2xl border-2 overflow-hidden press transition-colors ${active ? "border-primary" : "border-border"}`}
      aria-pressed={active}
    >
      <div className="h-6" style={{ background: t.header }} />
      <div className="px-2 py-3 bg-card space-y-1.5">
        <div className="h-4 w-3/5 rounded-full" style={{ background: t.bubble }} />
        <div className="h-4 w-2/5 rounded-full bg-muted ml-auto" />
        <div className="flex justify-end pt-1">
          <span className="w-6 h-6 rounded-full" style={{ background: t.primary }} />
        </div>
      </div>
      <div className="px-2 py-2 text-xs font-semibold bg-card border-t border-border/60 flex items-center justify-between">
        <span>{t.name}</span>
        {active && <span className="text-primary">✓</span>}
      </div>
    </button>
  );
}

export function ThemePicker({ onClose }: { onClose: () => void }) {
  const { colorTheme, setColorTheme, dark, setDark } = useTheme();
  const groups: { key: ThemeDef["group"]; title: string }[] = [
    { key: "gallery", title: "Theme gallery" },
    { key: "classic", title: "Classic themes" },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-background overflow-y-auto anim-page">
      <header
        className="px-3 py-3 flex items-center gap-3 sticky top-0 z-10"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={onClose} className="p-1.5 -ml-1 rounded-full hover:bg-foreground/10 press" aria-label="Back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <h1 className="font-semibold text-lg">Themes</h1>
      </header>

      <div className="px-4 py-4 flex items-center justify-between border-b border-border">
        <div>
          <div className="text-[15px] font-medium">Dark mode</div>
          <div className="text-xs text-muted-foreground">Works with every theme</div>
        </div>
        <button
          onClick={() => setDark(!dark)}
          role="switch"
          aria-checked={dark}
          className={`w-12 h-7 rounded-full p-0.5 transition-colors ${dark ? "bg-primary" : "bg-muted"}`}
        >
          <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${dark ? "translate-x-5" : ""}`} />
        </button>
      </div>

      {groups.map((g) => (
        <section key={g.key} className="px-4 pt-5">
          <h2 className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground mb-3">{g.title}</h2>
          <div className="grid grid-cols-2 gap-3">
            {THEMES.filter((t) => t.group === g.key).map((t) => (
              <Card key={t.id} t={t} active={colorTheme === t.id} onPick={() => setColorTheme(t.id)} />
            ))}
          </div>
        </section>
      ))}

      <section className="px-4 pt-6">
        <h2 className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground mb-3">Chat themes</h2>
        <WallpaperPicker />
      </section>

      <p className="px-4 py-6 text-[11px] text-muted-foreground">Your theme is saved on this device.</p>
    </div>
  );
}
