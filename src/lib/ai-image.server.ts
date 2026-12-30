import { authUser, jsonError } from "./ai-auth.server";
import { AI_IMAGE_HOURLY_LIMIT, AI_IMAGE_MARK, looksUnsafeImagePrompt } from "./ai-shared";

interface AiBinding { run(model: string, input: Record<string, unknown>): Promise<unknown> }

const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const TEXT_MODEL = "@cf/meta/llama-3.1-8b-instruct";

const REWRITE_SYSTEM =
  "You turn a user's request into one short, vivid English prompt for an AI image generator. " +
  "The request may be in Hindi, Hinglish or any language. Describe the subject, style and setting in under 60 words. " +
  "Output only the prompt, no quotes, no explanation.";

/** The Workers AI binding: normally passed in as `env`; otherwise read from the Workers runtime module. */
async function findAiBinding(env: unknown): Promise<AiBinding | null> {
  const direct = (env as { AI?: AiBinding } | null)?.AI;
  if (direct) return direct;
  try {
    const name = "cloudflare:workers"; // kept in a variable so the bundler does not try to resolve it
    const mod = (await import(/* @vite-ignore */ name)) as { env?: { AI?: AiBinding } };
    return mod.env?.AI ?? null;
  } catch {
    return null;
  }
}

/** POST /api/ai-image — makes a picture with Cloudflare Workers AI (FLUX), stores it privately in Supabase Storage and returns its path. */
export async function handleAiImage(request: Request, env: unknown): Promise<Response> {
  if (request.method !== "POST") return jsonError(405, "Method not allowed");
  const ai = await findAiBinding(env);
  if (!ai) return jsonError(503, "Image AI is not set up yet (the Cloudflare AI binding is missing).");

  const auth = await authUser(request);
  if (auth instanceof Response) return auth;
  const { supabase, userId } = auth;

  let prompt = "";
  try { prompt = String(((await request.json()) as { prompt?: unknown }).prompt ?? "").trim().slice(0, 600); } catch { return jsonError(400, "Bad request."); }
  if (prompt.length < 3) return jsonError(400, "Please describe the image.");
  if (looksUnsafeImagePrompt(prompt)) return jsonError(422, "I can't make that kind of image.");

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await supabase.from("ai_messages").select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("role", "assistant").like("content", `${AI_IMAGE_MARK}%`).gte("created_at", since);
  if ((count ?? 0) >= AI_IMAGE_HOURLY_LIMIT) return jsonError(429, "Too many images this hour. Please try again a bit later.");

  try {
    // 1) a short English prompt (the image model understands English best); falls back to the user's own words
    let english = prompt;
    try {
      const r = (await ai.run(TEXT_MODEL, {
        messages: [{ role: "system", content: REWRITE_SYSTEM }, { role: "user", content: prompt }],
        max_tokens: 120,
      })) as { response?: unknown };
      const t = typeof r?.response === "string" ? r.response.trim().replace(/^["']|["']$/g, "") : "";
      if (t.length >= 8) english = t.slice(0, 700);
    } catch { /* keep the original prompt */ }
    if (looksUnsafeImagePrompt(english)) return jsonError(422, "I can't make that kind of image.");

    // 2) the picture
    const out = (await ai.run(IMAGE_MODEL, { prompt: english, steps: 4 })) as { image?: unknown };
    const b64 = typeof out?.image === "string" ? out.image : "";
    if (!b64) return jsonError(502, "The image AI sent nothing. Please try again.");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

    // 3) private storage, in the user's own folder
    const path = `${userId}/${crypto.randomUUID()}.jpg`;
    const { error } = await supabase.storage.from("ai-images").upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (error) {
      console.error("ai-images upload failed", error.message);
      return jsonError(502, "Couldn't save the image. Make sure the storage SQL was run.");
    }
    return new Response(JSON.stringify({ path, prompt: english }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    console.error("ai-image error", msg.slice(0, 200));
    if (/neuron|allocation|quota|limit|4006/i.test(msg)) return jsonError(429, "Today's free image allowance is finished. Please try again tomorrow morning.");
    return jsonError(502, "The image AI had a problem. Please try again.");
  }
}
