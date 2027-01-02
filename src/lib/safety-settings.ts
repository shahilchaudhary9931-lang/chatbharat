import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface SafetySettings {
  report_spam_links: boolean;
  detect_abusive_behavior: boolean;
  report_suspicious: boolean;
  warn_spam_accounts: boolean;
}
export type SafetyKey = keyof SafetySettings;

export const SAFETY_DEFAULTS: SafetySettings = {
  report_spam_links: true,
  detect_abusive_behavior: false,
  report_suspicious: false,
  warn_spam_accounts: true,
};

// last known choice on this phone, so filters apply before the server answers (and offline)
const cacheKey = (id: string) => `kothrix_safety_${id}`;
function readCache(id: string | undefined): SafetySettings {
  try { return { ...SAFETY_DEFAULTS, ...JSON.parse((id && localStorage.getItem(cacheKey(id))) || "{}") }; }
  catch { return SAFETY_DEFAULTS; }
}
function writeCache(id: string, s: SafetySettings) {
  try { localStorage.setItem(cacheKey(id), JSON.stringify(s)); } catch { /* storage full or blocked */ }
}

/** Per-account safety settings stored in user_safety_settings (SQL 41). */
export function useSafetySettings(userId: string | undefined) {
  const [settings, setSettings] = useState<SafetySettings>(() => readCache(userId));
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [saving, setSaving] = useState<Partial<Record<SafetyKey, boolean>>>({});
  const inFlight = useRef(new Set<SafetyKey>());

  const load = useCallback(async () => {
    if (!userId) return;
    setStatus("loading");
    setSettings(readCache(userId));
    try {
      const { data, error } = await db.from("user_safety_settings")
        .select("report_spam_links,detect_abusive_behavior,report_suspicious,warn_spam_accounts")
        .eq("user_id", userId).maybeSingle();
      if (error) return setStatus("error");
      const next = { ...SAFETY_DEFAULTS, ...(data ?? {}) };
      setSettings(next);
      writeCache(userId, next);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  /** Returns false when the change could not be saved (the switch goes back). */
  const save = useCallback(async (key: SafetyKey, value: boolean): Promise<boolean> => {
    if (!userId || inFlight.current.has(key)) return false;
    inFlight.current.add(key);
    setSaving((s) => ({ ...s, [key]: true }));
    setSettings((s) => ({ ...s, [key]: value }));
    let ok = false;
    try {
      const { error } = await db.from("user_safety_settings")
        .upsert({ user_id: userId, [key]: value, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      ok = !error;
    } catch { ok = false; }
    if (!ok) setSettings((s) => ({ ...s, [key]: !value }));
    else writeCache(userId, { ...readCache(userId), [key]: value });
    inFlight.current.delete(key);
    setSaving((s) => ({ ...s, [key]: false }));
    return ok;
  }, [userId]);

  return { settings, status, saving, save, reload: load };
}
