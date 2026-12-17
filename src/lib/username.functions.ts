import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const USERNAME_RE = /^[a-z0-9._]{3,20}$/;

const inputSchema = z.object({
  username: z.string().trim().max(40).optional(),
});

const escapeLike = (v: string) => v.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");

function baseFrom(raw: string) {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 16);
  return cleaned.length >= 3 ? cleaned : (cleaned + "user").slice(0, 8);
}

/**
 * Gives the signed-in user a unique username.
 * - With `username`: validates it and claims it, or reports it is taken.
 * - Without: keeps the current name if nobody older has it, otherwise assigns a free variant.
 * Uniqueness is case-insensitive.
 */
export const claimUsername = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const me = context.userId;

    const { data: mine, error: meErr } = await supabaseAdmin
      .from("profiles")
      .select("id, username, email, created_at")
      .eq("id", me)
      .maybeSingle();
    if (meErr || !mine) throw new Error("Profile not found");

    const takenBy = async (name: string) => {
      const { data: rows, error } = await supabaseAdmin
        .from("profiles")
        .select("id, created_at")
        .ilike("username", escapeLike(name))
        .neq("id", me)
        .limit(20);
      if (error) throw new Error("Unable to check username right now");
      return rows ?? [];
    };

    const setName = async (name: string, chosen = false) => {
      let { error } = await supabaseAdmin
        .from("profiles")
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .update((chosen ? { username: name, username_chosen: true } : { username: name }) as any)
        .eq("id", me);
      if (error && chosen) {
        // column not created yet (12_username_choice.sql not run): save the name alone
        ({ error } = await supabaseAdmin.from("profiles").update({ username: name }).eq("id", me));
      }
      if (error) throw new Error("Unable to save username");
    };

    // Explicit choice from the user
    if (data.username !== undefined && data.username !== "") {
      const wanted = data.username.toLowerCase();
      if (!USERNAME_RE.test(wanted)) {
        return { ok: false as const, reason: "invalid" as const, username: mine.username };
      }
      if (mine.username?.toLowerCase() === wanted) {
        await setName(mine.username, true); // keeping the current name counts as choosing it
        return { ok: true as const, username: mine.username };
      }
      if ((await takenBy(wanted)).length > 0) {
        return { ok: false as const, reason: "taken" as const, username: mine.username };
      }
      await setName(wanted, true);
      return { ok: true as const, username: wanted };
    }

    // Automatic: keep the name unless an older account already owns it
    const current = (mine.username ?? "").trim();
    if (current) {
      const others = await takenBy(current);
      const olderExists = others.some(
        (o) => (o.created_at ?? "") < (mine.created_at ?? "") || ((o.created_at ?? "") === (mine.created_at ?? "") && o.id < me),
      );
      if (!olderExists && others.length === 0) return { ok: true as const, username: current };
      if (!olderExists && others.length > 0) {
        // Newer accounts hold the same name; they will rename themselves.
        return { ok: true as const, username: current };
      }
    }

    const base = baseFrom(current || (mine.email ?? "").split("@")[0] || "user");
    for (let i = 0; i < 12; i++) {
      const suffix = String(Math.floor(1000 + Math.random() * 9000));
      const candidate = `${base}${suffix}`.slice(0, 20);
      if ((await takenBy(candidate)).length === 0) {
        await setName(candidate);
        return { ok: true as const, username: candidate };
      }
    }
    throw new Error("Unable to assign a username right now");
  });
