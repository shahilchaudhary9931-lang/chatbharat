import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const schema = z.object({ username: z.string().trim().toLowerCase().regex(/^[a-z0-9._]{3,20}$/) });

/** Public lookup used by /u/@username links (works before login). Returns only the account id. */
export const resolveUsername = createServerFn({ method: "POST" })
  .inputValidator((input) => schema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin.from("profiles").select("id").eq("username", data.username).maybeSingle();
    return { id: (row?.id as string | undefined) ?? null };
  });
