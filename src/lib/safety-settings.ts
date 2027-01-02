import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface SafetySettings {
  report_spam_links: boolean;
  detect_abuse: boolean;
  report_suspicious: boolean;
  warn_spam_accounts: boolean;
}
export type SafetyKey = keyof SafetySettings;

export const SAFETY_DEFAULTS: SafetySettings = {
  report_spam_links: true,
  detect_abuse: false,
  report_suspicious: false,
  warn_spam_accounts: true,
};

/** Per-account safety settings stored in user_safety_settings (SQL 40). */
export function useSafetySettings(userId: string | undefined) {
  const [settings, setSettings] = useState<SafetySettings>(SAFETY_DEFAULTS);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [saving, setSaving] = useState<Partial<Record<SafetyKey, boolean>>>({});
  const inFlight = useRef(new Set<SafetyKey>());

  const load = useCallback(async () => {
    if (!userId) return;
    setStatus("loading");
    try {
      const { data, error } = await db.from("user_safety_settings")
        .select("report_spam_links,detect_abuse,report_suspicious,warn_spam_accounts")
        .eq("user_id", userId).maybeSingle();
      if (error) return setStatus("error");
      setSettings({ ...SAFETY_DEFAULTS, ...(data ?? {}) });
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
    inFlight.current.delete(key);
    setSaving((s) => ({ ...s, [key]: false }));
    return ok;
  }, [userId]);

  return { settings, status, saving, save, reload: load };
}
