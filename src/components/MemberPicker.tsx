import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Avatar } from "@/components/Avatar";
import { searchProfilesByUsername } from "@/lib/profile-lookup.functions";

export interface PickProfile {
  id: string;
  username: string | null;
  avatar_url: string | null;
}

interface Props {
  selected: Map<string, PickProfile>;
  onToggle: (p: PickProfile) => void;
  excludeIds?: string[];
  hi?: boolean;
}

/** Search registered users by username and tick the ones to add. */
export function MemberPicker({ selected, onToggle, excludeIds = [], hi }: Props) {
  const search = useServerFn(searchProfilesByUsername);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PickProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const t = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const rows = (await search({ data: { query: q.trim() } })) as PickProfile[];
        if (active) setResults(rows);
      } catch {
        if (active) {
          setResults([]);
          setError(hi ? "यूज़र खोज नहीं सके" : "Couldn't search users");
        }
      } finally {
        if (active) setLoading(false);
      }
    }, q.trim() ? 250 : 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q, search, hi]);

  const shown = results.filter((r) => !excludeIds.includes(r.id));

  return (
    <div className="flex flex-col min-h-0">
      {selected.size > 0 && (
        <div className="flex gap-2 overflow-x-auto px-3 py-2 border-b border-border">
          {[...selected.values()].map((p) => (
            <button key={p.id} onClick={() => onToggle(p)} className="flex flex-col items-center gap-1 shrink-0 w-14 press">
              <div className="relative">
                <Avatar name={p.username || "?"} hue={170} size={44} src={p.avatar_url} />
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-muted text-[10px] flex items-center justify-center border border-background">✕</span>
              </div>
              <span className="text-[10px] truncate w-full text-center">{p.username}</span>
            </button>
          ))}
        </div>
      )}
      <div className="px-3 py-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={hi ? "यूज़रनेम खोजें" : "Search username"}
          className="w-full bg-muted rounded-full px-4 py-2 text-sm outline-none"
        />
      </div>
      <div className="overflow-y-auto">
        {loading && <div className="px-4 py-3 text-sm text-muted-foreground">{hi ? "खोज रहे हैं…" : "Searching…"}</div>}
        {error && <div className="px-4 py-3 text-sm text-destructive">{error}</div>}
        {!loading && !error && shown.length === 0 && (
          <div className="px-4 py-3 text-sm text-muted-foreground">{hi ? "कोई यूज़र नहीं मिला" : "No users found"}</div>
        )}
        {shown.map((p) => {
          const on = selected.has(p.id);
          return (
            <button
              key={p.id}
              onClick={() => onToggle(p)}
              className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40 press text-left"
            >
              <Avatar name={p.username || "?"} hue={170} size={42} src={p.avatar_url} />
              <div className="flex-1 min-w-0 font-medium truncate">{p.username}</div>
              <span
                className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs ${on ? "text-primary-foreground border-transparent" : "border-border"}`}
                style={on ? { background: "var(--color-primary)" } : undefined}
              >
                {on ? "✓" : ""}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
