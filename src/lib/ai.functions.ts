import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { AI_HOURLY_LIMIT, AI_MAX_TOKENS, AI_SYSTEM_PROMPT, aiInputSchema } from "@/lib/ai-shared";

/** Asks the AI model (OpenRouter) for the next reply. History is stored by the client in Supabase; this only relays the recent messages. */
export const kothrixAiReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => aiInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const apiKey = process.env["OPENROUTER_API_KEY"];
    if (!apiKey) throw new Error("AI is not set up yet (the server has no OpenRouter key).");
    const model = process.env["OPENROUTER_MODEL"] || "openrouter/free";

    // simple per-user rate limit, counted from the user's own saved messages (RLS lets them read only their own)
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await context.supabase
      .from("ai_messages" as never)
      .select("id", { count: "exact", head: true })
      .eq("user_id" as never, context.userId)
      .eq("role" as never, "user")
      .gte("created_at" as never, since);
    if ((count ?? 0) > AI_HOURLY_LIMIT) throw new Error("Too many AI messages this hour. Please try again a bit later.");

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90_000);
    let res: Response;
    try {
      res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          "x-title": "kothrix",
        },
        body: JSON.stringify({
          model,
          max_tokens: AI_MAX_TOKENS,
          reasoning: { effort: "low" },
          temperature: 0.7,
          messages: [{ role: "system", content: AI_SYSTEM_PROMPT }, ...data.messages],
        }),
      });
    } catch (e) {
      throw new Error((e as Error).name === "AbortError" ? "The AI took too long. Please try again." : "Couldn't reach the AI service.");
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      console.error("OpenRouter error", res.status);
      if (res.status === 401 || res.status === 403) throw new Error("The AI key was rejected. Check OPENROUTER_API_KEY on the server.");
      if (res.status === 402) throw new Error("The AI account has no credit left.");
      if (res.status === 429) throw new Error("The AI is busy right now. Please try again in a minute.");
      throw new Error("The AI service had a problem. Please try again.");
    }

    const json = (await res.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[]; model?: string } | null;
    const raw = json?.choices?.[0]?.message?.content;
    const reply = typeof raw === "string" ? raw.trim() : "";
    if (!reply) throw new Error("The AI sent an empty answer. Please try again.");
    return { reply: reply.slice(0, 8000), model: json?.model ?? model };
  });
