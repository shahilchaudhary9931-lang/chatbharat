import { createClient } from "@supabase/supabase-js";
import { AI_HOURLY_LIMIT, AI_MAX_TOKENS, AI_SYSTEM_PROMPT, aiInputSchema } from "./ai-shared";

const json = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** POST /api/ai-stream — same job as the kothrixAiReply server function, but the answer is sent back as plain text while it is being written. */
export async function handleAiStream(request: Request): Promise<Response> {
  if (request.method !== "POST") return json(405, "Method not allowed");

  const url = process.env["SUPABASE_URL"]?.replace(/\s+/g, "");
  const anon = process.env["SUPABASE_PUBLISHABLE_KEY"]?.replace(/\s+/g, "");
  const apiKey = process.env["OPENROUTER_API_KEY"];
  if (!url || !anon) return json(500, "The server is not configured.");
  if (!apiKey) return json(503, "AI is not set up yet (the server has no OpenRouter key).");

  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, "Please sign in again.");
  const supabase = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u, error: authErr } = await supabase.auth.getUser(token);
  if (authErr || !u.user) return json(401, "Please sign in again.");

  let body: ReturnType<typeof aiInputSchema.parse>;
  try { body = aiInputSchema.parse(await request.json()); } catch { return json(400, "Bad request."); }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await supabase.from("ai_messages" as never).select("id", { count: "exact", head: true })
    .eq("user_id" as never, u.user.id).eq("role" as never, "user").gte("created_at" as never, since);
  if ((count ?? 0) > AI_HOURLY_LIMIT) return json(429, "Too many AI messages this hour. Please try again a bit later.");

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  let upstream: Response;
  try {
    upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "x-title": "kothrix" },
      body: JSON.stringify({
        model: process.env["OPENROUTER_MODEL"] || "openrouter/free",
        stream: true,
        max_tokens: AI_MAX_TOKENS,
        temperature: 0.7,
        reasoning: { effort: "low" },
        messages: [{ role: "system", content: AI_SYSTEM_PROMPT }, ...body.messages],
      }),
    });
  } catch {
    clearTimeout(timer);
    return json(502, "Couldn't reach the AI service.");
  }
  if (!upstream.ok || !upstream.body) {
    clearTimeout(timer);
    console.error("OpenRouter stream error", upstream.status);
    if (upstream.status === 401 || upstream.status === 403) return json(502, "The AI key was rejected. Check OPENROUTER_API_KEY on the server.");
    if (upstream.status === 402) return json(502, "The AI account has no credit left.");
    if (upstream.status === 429) return json(429, "The AI is busy right now. Please try again in a minute.");
    return json(502, "The AI service had a problem. Please try again.");
  }

  const reader = upstream.body.getReader();
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  let buf = "";
  const out = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        // read until something is sent (or the answer is finished)
        for (;;) {
          const { done, value } = await reader.read();
          if (done) { clearTimeout(timer); controller.close(); return; }
          buf += dec.decode(value, { stream: true });
          let sent = false;
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line.startsWith("data:")) continue;
            const d = line.slice(5).trim();
            if (!d || d === "[DONE]") continue;
            try {
              const c = (JSON.parse(d) as { choices?: { delta?: { content?: unknown } }[] }).choices?.[0]?.delta?.content;
              if (typeof c === "string" && c) { controller.enqueue(enc.encode(c)); sent = true; }
            } catch { /* partial or non-JSON line */ }
          }
          if (sent) return;
        }
      } catch {
        clearTimeout(timer);
        controller.close();
      }
    },
    cancel() { clearTimeout(timer); ctrl.abort(); void reader.cancel().catch(() => {}); },
  });

  return new Response(out, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}
