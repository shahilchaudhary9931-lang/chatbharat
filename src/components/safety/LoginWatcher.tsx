import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { deviceName, sessionIdOf } from "@/lib/device";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface Login { session_id: string; user_agent: string; created_at: string }

/** Records this sign-in, and shows a banner when the account is signed in somewhere new. Mounted once at the root. */
export function LoginWatcher() {
  const navigate = useNavigate();
  const [me, setMe] = useState<{ user: string; session: string } | null>(null);
  const [alert, setAlert] = useState<{ login: Login; key: string } | null>(null);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") { setMe(null); setAlert(null); return; }
      // SIGNED_IN also fires on tab focus; one row per session id keeps that harmless
      if (event !== "SIGNED_IN" && event !== "INITIAL_SESSION") return;
      const session = sessionIdOf(s?.access_token);
      if (s?.user && session) setMe((old) => (old?.session === session ? old : { user: s.user.id, session }));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!me) return;
    let alive = true;
    const key = `kothrix_login_seen_${me.user}`;

    const check = async () => {
      const prefs = await db.from("user_safety_settings").select("report_suspicious").eq("user_id", me.user).maybeSingle();
      if (!alive || prefs.error || prefs.data?.report_suspicious === false) return;
      const mine = await db.from("login_history").select("created_at").eq("user_id", me.user).eq("session_id", me.session).maybeSingle();
      if (!alive || !mine.data) return;
      let seen = "";
      try { seen = localStorage.getItem(key) ?? ""; } catch { /* private mode */ }
      const since = seen && new Date(seen) > new Date(mine.data.created_at) ? seen : mine.data.created_at;
      const { data } = await db.from("login_history").select("session_id,user_agent,created_at")
        .eq("user_id", me.user).neq("session_id", me.session).gt("created_at", since)
        .order("created_at", { ascending: false }).limit(1);
      if (alive && data?.[0]) setAlert({ login: data[0] as Login, key });
    };

    const record = async () => {
      await db.from("login_history").insert({ session_id: me.session, user_agent: navigator.userAgent.slice(0, 300) });
      await check(); // a duplicate insert just means this session was already recorded
    };
    void record().catch(() => {});

    const channel = supabase.channel(`logins-${me.user}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "login_history", filter: `user_id=eq.${me.user}` }, () => void check().catch(() => {}))
      .subscribe();
    return () => { alive = false; void supabase.removeChannel(channel); };
  }, [me]);

  if (!alert) return null;
  const dismiss = () => {
    try { localStorage.setItem(alert.key, alert.login.created_at); } catch { /* private mode */ }
    setAlert(null);
  };
  return (
    <div role="alert" className="fixed inset-x-3 top-3 z-[70] mx-auto max-w-md rounded-2xl border border-destructive bg-card text-foreground shadow-lg p-3">
      <div className="flex items-start gap-2.5">
        <ShieldAlert size={22} className="shrink-0 text-destructive" />
        <div className="flex-1 text-sm">
          <div className="font-semibold">New sign-in to your account</div>
          <div className="text-xs text-muted-foreground">{deviceName(alert.login.user_agent)} · {new Date(alert.login.created_at).toLocaleString()}</div>
        </div>
      </div>
      <div className="mt-2.5 flex gap-2">
        <button type="button" onClick={dismiss} className="flex-1 py-2 rounded-full border border-border text-xs font-semibold press">It was me</button>
        <button type="button" onClick={() => { dismiss(); void navigate({ to: "/settings/safety" }); }} className="flex-1 py-2 rounded-full bg-destructive text-white text-xs font-semibold press">Review</button>
      </div>
    </div>
  );
}
