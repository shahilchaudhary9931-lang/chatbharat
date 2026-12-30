import { supabase } from "@/integrations/supabase/client";

/** Text-like files the AI can read (they are read in the browser and sent as text). */
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|log|xml|html?|css|scss|js|jsx|mjs|ts|tsx|py|java|kt|c|h|cpp|hpp|cs|go|rs|rb|php|swift|sql|yaml|yml|toml|ini|env|sh|bat|gradle|tex|srt|vtt)$/i;
export const AI_FILE_TEXT_MAX = 6000; // characters that fit into one saved message
const MAX_FILE_BYTES = 400 * 1024;

export class AttachError extends Error {}

/** Shrinks a photo to at most 1280 px and re-encodes it as JPEG (small and always accepted by the storage bucket). */
export async function preparePhoto(file: File): Promise<Blob> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new AttachError("This photo format isn't supported. Try a JPG or PNG."); }
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new AttachError("Couldn't read this photo.");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); // PNGs with transparency
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
  if (!blob) throw new AttachError("Couldn't read this photo.");
  return blob;
}

export async function readTextFile(file: File): Promise<{ text: string; truncated: boolean }> {
  if (!TEXT_EXT.test(file.name) && !file.type.startsWith("text/")) {
    throw new AttachError("Only photos and text files (txt, csv, json, code…) are supported. PDF and Word aren't yet.");
  }
  if (file.size > MAX_FILE_BYTES) throw new AttachError("This file is too big (max 400 KB).");
  const raw = await file.text();
  if (raw.includes("\u0000")) throw new AttachError("This doesn't look like a text file.");
  const text = raw.trim();
  if (!text) throw new AttachError("This file is empty.");
  return { text: text.slice(0, AI_FILE_TEXT_MAX), truncated: text.length > AI_FILE_TEXT_MAX };
}

export async function uploadPhoto(userId: string, blob: Blob): Promise<string> {
  const path = `${userId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from("ai-images").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("Couldn't upload the photo. Make sure the storage SQL was run.");
  return path;
}

export async function askAboutPhoto(path: string, question: string, history: { role: "user" | "assistant"; content: string }[] = []): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Please sign in again.");
  let res: Response;
  try {
    res = await fetch("/api/ai-vision", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ path, question, history }),
    });
  } catch {
    throw new Error("Network problem. Please try again.");
  }
  if (!res.ok) {
    let msg = "";
    try { msg = ((await res.json()) as { error?: string }).error ?? ""; } catch { /* not JSON */ }
    throw new Error(msg || "The AI couldn't look at that photo. Please try again.");
  }
  const j = (await res.json()) as { reply?: string };
  if (!j.reply) throw new Error("The AI sent an empty answer. Please try again.");
  return j.reply;
}
