import { supabase } from "@/integrations/supabase/client";
import type { PrivacySettings } from "@/lib/privacy-store";

/** Pushes the privacy choices to the server (table user_privacy) so other people's apps obey them. */
export async function syncPrivacyToServer(p: PrivacySettings): Promise<boolean> {
  const { data } = await supabase.auth.getUser();
  const uid = data.user?.id;
  if (!uid) return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const base = {
    user_id: uid,
    last_seen: p.lastSeen,
    online: p.lastSeen === "nobody" ? "nobody" : "everyone",
    profile_photo: p.profilePhoto,
    about: p.about,
    read_receipts: p.readReceipts,
    typing_indicator: p.typingIndicator,
    updated_at: new Date().toISOString(),
  };
  const full = { ...base, status_vis: p.status, groups_add: p.groups, msg_timer: p.disappearingDefault };
  const r1 = await db.from("user_privacy").upsert(full, { onConflict: "user_id" });
  if (!r1.error) return true;
  const r2 = await db.from("user_privacy").upsert(base, { onConflict: "user_id" });
  return !r2.error;
}

export async function purgeExpiredMessages() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabase as any).rpc("purge_expired_messages");
}
