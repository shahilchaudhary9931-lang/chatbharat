import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readCache, writeCache } from "@/lib/offline-cache";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

// One shared list, so "Add contact" updates every message bubble at once.
let owner = "";
let ids: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const emit = (next: ReadonlySet<string>) => { ids = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => ids;

export function markContact(userId: string, contactId: string) {
  if (userId === owner) emit(new Set([...ids, contactId]));
}

export async function addContact(userId: string, contactId: string): Promise<boolean> {
  const { error } = await db.from("user_contacts").insert({ contact_id: contactId });
  if (error && error.code !== "23505") return false;
  markContact(userId, contactId);
  return true;
}

/** Ids in my contacts. Until loaded (or if loading fails) everyone counts as unknown, the safe side. */
export function useContactIds(userId: string | undefined): ReadonlySet<string> {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (!userId) return;
    if (owner !== userId) { owner = userId; emit(new Set(readCache<string[]>(userId, "contacts") ?? [])); }
    void db.from("user_contacts").select("contact_id").eq("user_id", userId)
      .then(({ data }: { data: { contact_id: string }[] | null }) => {
        if (!data || owner !== userId) return;
        const list = data.map((r) => r.contact_id);
        writeCache(userId, "contacts", list);
        emit(new Set(list));
      });
  }, [userId]);
  return current;
}
