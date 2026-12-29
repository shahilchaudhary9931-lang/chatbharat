import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { initE2ee } from "@/lib/e2ee";
import { clearAllCaches, clearLocalProfile } from "@/lib/offline-cache";
import { clearCallLog } from "@/lib/call-log";
import { resetLockCache } from "@/lib/location-lock";

export interface Profile {
  id: string;
  username: string | null;
  email: string | null;
  about: string | null;
  avatar_url: string | null;
  phone_number: string | null;
  /** false = brand-new account that still has to pick its own username */
  username_chosen?: boolean;
}

interface AuthValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthValue>({
  session: null,
  user: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = async (userId: string, email?: string | null) => {
    let { data, error: selErr } = await supabase
      .from("profiles")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .select("id, username, email, about, avatar_url, phone_number, username_chosen" as any)
      .eq("id", userId)
      .maybeSingle();
    if (selErr) {
      // username_chosen column missing (12_username_choice.sql not run yet): load without it
      ({ data } = await supabase
        .from("profiles")
        .select("id, username, email, about, avatar_url, phone_number")
        .eq("id", userId)
        .maybeSingle());
    }
    if (data) {
      setProfile(data as Profile);
      void ensureUnique(userId);
      return;
    }
    // Fallback if the auto-created row is missing.
    const { data: created } = await supabase
      .from("profiles")
      .insert({ id: userId, email: email ?? null, username: (email ?? "").split("@")[0] || null })
      .select("id, username, email, about, avatar_url, phone_number")
      .maybeSingle();
    setProfile((created as Profile) ?? null);
    void ensureUnique(userId);
  };

  // Make sure no two accounts share a username (case-insensitive); refresh the profile if it changed.
  const checkedFor = useRef<string | null>(null);
  const ensureUnique = async (userId: string) => {
    if (checkedFor.current === userId) return;
    checkedFor.current = userId;
    try {
      const { claimUsername } = await import("@/lib/username.functions");
      const res = await claimUsername({ data: {} });
      if (res.ok) setProfile((p) => (p && p.username !== res.username ? { ...p, username: res.username } : p));
    } catch {
      checkedFor.current = null;
    }
  };

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (s?.user) {
        setTimeout(() => void loadProfile(s.user.id, s.user.email), 0);
      } else {
        setProfile(null);
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session?.user) void loadProfile(data.session.user.id, data.session.user.email);
      setLoading(false);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  // offline start-up: the service worker keeps the app files, so the app can open without a network
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  const e2eeUid = session?.user?.id;
  useEffect(() => { resetLockCache(); }, [e2eeUid]); // different account => nothing stays unlocked from the previous one
  useEffect(() => { if (e2eeUid) void initE2ee(e2eeUid); }, [e2eeUid]);

  const value: AuthValue = {
    session,
    user: session?.user ?? null,
    profile,
    loading,
    refreshProfile: async () => {
      if (session?.user) await loadProfile(session.user.id, session.user.email);
    },
    signOut: async () => {
      await supabase.auth.signOut();
      clearAllCaches();
      clearLocalProfile();
      clearCallLog(); // call history lives on this phone only: it goes with the account, like the chats
      setProfile(null);
      setSession(null);
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  return useContext(Ctx);
}
