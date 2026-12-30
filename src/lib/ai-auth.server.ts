import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const jsonError = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Checks the Bearer token of a custom /api request; gives back a Supabase client that acts as that user (so RLS applies). */
export async function authUser(request: Request): Promise<{ supabase: SupabaseClient; userId: string } | Response> {
  const url = process.env["SUPABASE_URL"]?.replace(/\s+/g, "");
  const anon = process.env["SUPABASE_PUBLISHABLE_KEY"]?.replace(/\s+/g, "");
  if (!url || !anon) return jsonError(500, "The server is not configured.");
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return jsonError(401, "Please sign in again.");
  const supabase = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return jsonError(401, "Please sign in again.");
  return { supabase, userId: data.user.id };
}
