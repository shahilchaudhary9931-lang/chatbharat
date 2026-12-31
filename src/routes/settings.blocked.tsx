import { useOverscrollStretch } from "@/lib/use-overscroll-stretch";
import { IconBadge } from "@/components/AppIcon";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { SettingsHeader, Section } from "@/components/SettingsShell";
import { Avatar } from "@/components/Avatar";
import { supabase } from "@/integrations/supabase/client";
import { blockUser, fetchProfilesByIds, unblockUser } from "@/lib/chat-db";
import { searchProfilesByUsername } from "@/lib/profile-lookup.functions";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/settings/blocked")({
  head: () => ({
    meta: [
      { title: "Blocked Contacts | kothrix" },
      { name: "description", content: "Review and manage blocked contacts in kothrix." },
      { property: "og:title", content: "Blocked Contacts | kothrix" },
      { property: "og:description", content: "Review and manage blocked contacts in kothrix." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BlockedPage,
});

interface Person { id: string; username: string | null; avatar_url: string | null }

function BlockedPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  useOverscrollStretch(pageRef, { page: true }); // soft bounce at the top/bottom
  const { user } = useAuth();
  const search = useServerFn(searchProfilesByUsername);
  const [list, setList] = useState<Person[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const { data } = await supabase.from("user_blocks").select("blocked_id");
    const ids = ((data ?? []) as { blocked_id: string }[]).map((r) => r.blocked_id);
    const profs = await fetchProfilesByIds(ids);
    setList(ids.map((id) => ({ id, username: profs.get(id)?.username ?? null, avatar_url: profs.get(id)?.avatar_url ?? null })));
    setLoaded(true);
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      try { setResults(((await search({ data: { query: q.trim().replace(/^@/, "") } })) as Person[]) ?? []); }
      catch { setResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [q, open, search]);

  const block = async (p: Person) => {
    setBusy(p.id); setErr("");
    const { error } = await blockUser(p.id);
    setBusy(null);
    if (error && !/duplicate|already/i.test(error.message)) { setErr(error.message); return; }
    setOpen(false); setQ("");
    await load();
  };
  const unblock = async (id: string) => {
    setBusy(id);
    await unblockUser(id);
    setBusy(null);
    setList((l) => l.filter((x) => x.id !== id));
  };

  const blockedIds = new Set(list.map((b) => b.id));

  return (
    <div ref={pageRef} className="min-h-screen bg-background pb-12">
      <SettingsHeader title="Blocked users" back="/settings/privacy" />
      <div className="px-5 py-4 text-xs text-muted-foreground">
        Blocked users can't call you or send you messages. Search them by their username.
      </div>

      <Section>
        <button onClick={() => setOpen(true)} className="w-full flex items-center gap-3 px-4 py-3 text-left press">
          <IconBadge icon="➕" className="!w-11 !h-11" />
          <span className="text-[15px] font-medium">Block a user</span>
        </button>
      </Section>

      {list.length > 0 && (
        <Section title={`${list.length} blocked`}>
          {list.map((b) => (
            <div key={b.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar name={b.username || "User"} hue={10} size={44} src={b.avatar_url} />
              <div className="flex-1 min-w-0 font-medium truncate">{b.username || "User"}</div>
              <button disabled={busy === b.id} onClick={() => void unblock(b.id)} className="text-xs font-semibold press disabled:opacity-50" style={{ color: "var(--color-primary)" }}>Unblock</button>
            </div>
          ))}
        </Section>
      )}

      {loaded && list.length === 0 && (
        <div className="px-6 py-16 text-center text-sm text-muted-foreground">You haven't blocked anyone.</div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => setOpen(false)}>
          <div className="bg-card w-full max-w-md rounded-t-2xl p-5 anim-slide-up max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-lg">Block a user</h3>
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search username…"
              className="mt-3 w-full px-3 py-2.5 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary"
            />
            {err && <div className="text-xs text-destructive mt-2">{err}</div>}
            <div className="mt-2 overflow-y-auto flex-1">
              {results.map((p) => (
                <div key={p.id} className="flex items-center gap-3 py-2">
                  <Avatar name={p.username || "User"} hue={200} size={40} src={p.avatar_url} />
                  <div className="flex-1 min-w-0 truncate">{p.username}</div>
                  {blockedIds.has(p.id) ? (
                    <span className="text-xs text-muted-foreground">Blocked</span>
                  ) : (
                    <button disabled={busy === p.id} onClick={() => void block(p)} className="px-4 py-1.5 rounded-full text-xs font-semibold text-white press disabled:opacity-50" style={{ background: "var(--color-destructive)" }}>Block</button>
                  )}
                </div>
              ))}
              {results.length === 0 && <div className="text-sm text-muted-foreground py-6 text-center">No users found</div>}
            </div>
            <button onClick={() => setOpen(false)} className="mt-3 py-2.5 rounded-full text-sm font-semibold border border-border press">Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
