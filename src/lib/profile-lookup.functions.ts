import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const inputSchema = z.object({
  query: z.string().trim().max(60),
});

const profileIdSchema = z.object({
  profileId: z.string().uuid(),
});

export const searchProfilesByUsername = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let request = supabaseAdmin
      .from("profiles")
      .select("id, username, avatar_url")
      .neq("id", context.userId)
      .not("username", "is", null)
      .order("username", { ascending: true })
      .limit(30);

    if (data.query) {
      const escapedQuery = data.query.replaceAll("%", "\\%").replaceAll("_", "\\_");
      request = request.ilike("username", `%${escapedQuery}%`);
    }

    const { data: profiles, error } = await request;

    if (error) {
      console.error("Profile search failed", { code: error.code });
      throw new Error("Unable to search users right now");
    }

    return profiles ?? [];
  });

export const getChatProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => profileIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (data.profileId === context.userId) throw new Error("Cannot open a chat with yourself");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profile, error } = await supabaseAdmin
      .from("profiles")
      .select("id, username, avatar_url, about, last_seen")
      .eq("id", data.profileId)
      .maybeSingle();

    if (error) {
      console.error("Chat profile lookup failed", { code: error.code });
      throw new Error("Unable to open this chat right now");
    }
    if (!profile) return profile;

    // Either side has blocked the other: no "about" or "last seen".
    const { data: blocks } = await supabaseAdmin
      .from("user_blocks")
      .select("blocker_id")
      .or(
        `and(blocker_id.eq.${context.userId},blocked_id.eq.${data.profileId}),and(blocker_id.eq.${data.profileId},blocked_id.eq.${context.userId})`,
      )
      .limit(1);
    if (blocks?.length) return { ...profile, about: null, last_seen: null, presenceHidden: true };

    // Strangers only get the basics. "About" and "last seen" are shared once the two have chatted.
    const { data: shared } = await supabaseAdmin
      .from("messages")
      .select("id")
      .or(
        `and(sender_id.eq.${context.userId},receiver_id.eq.${data.profileId}),and(sender_id.eq.${data.profileId},receiver_id.eq.${context.userId})`,
      )
      .limit(1);
    if (!shared?.length) return { ...profile, about: null, last_seen: null };

    return profile;
  });