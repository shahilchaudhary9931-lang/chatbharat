import { authUser, jsonError } from "./ai-auth.server";
import { findAiBinding, type AiBinding } from "./ai-binding.server";
import { AI_MAX_TOKENS, AI_PIC_MARK, AI_SYSTEM_PROMPT, AI_VISION_HOURLY_LIMIT } from "./ai-shared";

const VISION_MODELS = ["@cf/meta/llama-4-scout-17b-16e-instruct", "@cf/meta/llama-3.2-11b-vision-instruct"];

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function replyText(r: unknown): string {
  const o = r as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
  if (typeof o?.response === "string") return o.response.trim();
  const c = o?.choices?.[0]?.message?.content;
  return typeof c === "string" ? c.trim() : "";
}

type Turn = { role: "user" | "assistant"; content: string };

async function askVision(ai: AiBinding, question: string, dataUrl: string, history: Turn[]): Promise<string> {
  const messages = [
    { role: "system", content: AI_SYSTEM_PROMPT + " When the user attaches a photo you can see it: look at it carefully and answer about what is really in the picture." },
    ...history,
    { role: "user", content: [{ type: "text", text: `The photo is attached to this message. Look at it and answer in the user's language.\nUser: ${question}` }, { type: "image_url", image_url: { url: dataUrl } }] },
  ];
  let lastErr: unknown = null;
  for (const model of VISION_MODELS) {
    try {
      let out: unknown;
      try {
        out = await ai.run(model, { messages, max_tokens: AI_MAX_TOKENS });
      } catch (e) {
        // Llama 3.2 Vision needs a one-time licence acceptance on the account
        if (model.includes("llama-3.2") && /agree|licen[cs]e|5016/i.test(String((e as Error)?.message))) {
          await ai.run(model, { prompt: "agree" });
          out = await ai.run(model, { messages, max_tokens: AI_MAX_TOKENS });
        } else throw e;
      }
      const t = replyText(out);
      if (t) return t;
    } catch (e) {
      lastErr = e;
      if (/neuron|allocation|quota|4006/i.test(String((e as Error)?.message))) throw e;
    }
  }
  throw lastErr ?? new Error("empty");
}

/** POST /api/ai-vision — looks at a photo the user uploaded (private storage) and answers their question about it. */
export async function handleAiVision(request: Request, env: unknown): Promise<Response> {
  if (request.method !== "POST") return jsonError(405, "Method not allowed");
  const ai = await findAiBinding(env);
  if (!ai) return jsonError(503, "Image AI is not set up yet (the Cloudflare AI binding is missing).");
  const auth = await authUser(request);
  if (auth instanceof Response) return auth;
  const { supabase, userId } = auth;

  let path = "";
  let question = "";
  let history: Turn[] = [];
  try {
    const b = (await request.json()) as { path?: unknown; question?: unknown; history?: unknown };
    path = String(b.path ?? "");
    question = String(b.question ?? "").trim().slice(0, 1500);
    if (Array.isArray(b.history)) {
      history = (b.history as { role?: unknown; content?: unknown }[])
        .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .slice(-6)
        .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 1500) }));
    }
  } catch { return jsonError(400, "Bad request."); }
  if (!path.startsWith(`${userId}/`) || path.includes("..")) return jsonError(400, "Bad request.");
  if (!question) question = "Describe this image.";

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await supabase.from("ai_messages").select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("role", "user").like("content", `${AI_PIC_MARK}%`).gte("created_at", since);
  if ((count ?? 0) > AI_VISION_HOURLY_LIMIT) return jsonError(429, "Too many photos this hour. Please try again a bit later.");

  const { data: blob, error } = await supabase.storage.from("ai-images").download(path);
  if (error || !blob) return jsonError(404, "Couldn't find that photo.");
  if (blob.size > 5 * 1024 * 1024) return jsonError(413, "That photo is too big.");
  const bytes = new Uint8Array(await blob.arrayBuffer());

  try {
    const reply = await askVision(ai, question, `data:image/jpeg;base64,${toBase64(bytes)}`, history);
    return new Response(JSON.stringify({ reply: reply.slice(0, 8000) }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    console.error("ai-vision error", msg.slice(0, 200));
    if (/neuron|allocation|quota|4006/i.test(msg)) return jsonError(429, "Today's free AI allowance is finished. Please try again tomorrow morning.");
    return jsonError(502, "The AI couldn't look at that photo. Please try again.");
  }
}
