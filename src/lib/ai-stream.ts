import { supabase } from "@/integrations/supabase/client";

export class AiStreamError extends Error {
  constructor(message: string, readonly fatal: boolean) { super(message); }
}

/**
 * Streams the AI answer from /api/ai-stream, calling onText with the full text so far.
 * Throws AiStreamError(fatal=false) when streaming itself isn't available, so the caller can fall back to the normal server function.
 */
export async function streamAiReply(messages: { role: "user" | "assistant"; content: string }[], onText: (t: string) => void): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AiStreamError("Please sign in again.", true);
  let res: Response;
  try {
    res = await fetch("/api/ai-stream", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ messages }),
    });
  } catch {
    throw new AiStreamError("Network problem", false);
  }
  if (!res.ok || !res.body) {
    let msg = "";
    try { msg = ((await res.json()) as { error?: string }).error ?? ""; } catch { /* not JSON */ }
    // a real answer from our own handler (limit, busy, key problem) is shown as is; anything else falls back
    const ours = [401, 429, 502, 503].includes(res.status) && !!msg;
    throw new AiStreamError(msg || "Streaming unavailable", ours);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
    onText(text);
  }
  text += dec.decode();
  if (!text.trim()) throw new AiStreamError("Empty answer", false);
  return text.trim();
}
