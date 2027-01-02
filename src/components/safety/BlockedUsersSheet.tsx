import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, UserPlus, UserCheck } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { supabase } from "@/integrations/supabase/client";
import { fetchProfilesByIds } from "@/lib/chat-db";
import { Sheet } from "./Sheet";

interface Person { id: string; username: string | null; avatar_url: string | null }

export function BlockedUsersSheet({ onClose, notify }: { onClose: () => void; notify: (text: string) => void }) {
  const [list, setList] = useState<Person[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setState("loading");
    try {
      const { data, error } = await supabase.from("user_blocks").select("blocked_id");
      if (error) return setState("error");
      const ids = ((data ?? []) as { blocked_id: string }[]).map((r) => r.blocked_id);
      // a missing profile must not hide the row, otherwise it could never be unblocked
      const profiles = await fetchProfilesByIds(ids).catch(() => new Map());
      setList(ids.map((id) => ({ id, username: profiles.get(id)?.username ?? null, avatar_url: profiles.get(id)?.avatar_url ?? null })));
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const unblock = async (p: Person) => {
    setBusy((b) => ({ ...b, [p.id]: true }));
    let ok = false;
    try {
      const { error } = await supabase.from("user_blocks").delete().eq("blocked_id", p.id);
      ok = !error;
    } catch { ok = false; }
    setBusy((b) => ({ ...b, [p.id]: false }));
    if (!ok) return notify("Couldn't unblock. Check your internet and try again.");
    setList((l) => l.filter((x) => x.id !== p.id));
    notify(`${p.username || "User"} unblocked`);
  };

  return (
    <Sheet title="Blocked users" onClose={onClose}>
      <p className="text-xs text-muted-foreground mb-2">Blocked users can't call you or send you messages.</p>
      {state === "loading" && <div className="py-10 flex justify-center text-muted-foreground"><Loader2 className="animate-spin" size={22} aria-label="Loading" /></div>}
      {state === "error" && (
        <div className="py-8 text-center text-sm">
          <p className="text-destructive">Couldn't load the list.</p>
          <button type="button" onClick={() => void load()} className="mt-2 px-4 py-1.5 rounded-full border border-border text-xs font-semibold press">Retry</button>
        </div>
      )}
      {state === "ready" && list.length === 0 && (
        <div className="py-10 text-center text-sm text-muted-foreground">
          <UserCheck className="mx-auto mb-2" size={28} />
          You haven't blocked anyone.
        </div>
      )}
      {state === "ready" && list.map((p) => (
        <div key={p.id} className="flex items-center gap-3 py-2.5 border-b border-border/60">
          <Avatar name={p.username || "User"} hue={10} size={42} src={p.avatar_url} />
          <div className="flex-1 min-w-0 truncate font-medium">{p.username || "User"}</div>
          <button type="button" disabled={busy[p.id]} onClick={() => void unblock(p)} className="px-4 py-1.5 rounded-full border border-primary text-xs font-semibold press active:scale-[0.99] disabled:opacity-50">
            {busy[p.id] ? "Unblocking…" : "Unblock"}
          </button>
        </div>
      ))}
      <Link to="/settings/blocked" className="mt-4 flex items-center justify-center gap-2 py-2.5 rounded-full border border-border text-sm font-semibold press">
        <UserPlus size={16} /> Block someone
      </Link>
    </Sheet>
  );
}
