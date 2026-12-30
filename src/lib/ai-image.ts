import { supabase } from "@/integrations/supabase/client";

/** Asks the server to make a picture; resolves with the private storage path of the saved image. */
export async function requestImage(prompt: string): Promise<{ path: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Please sign in again.");
  let res: Response;
  try {
    res = await fetch("/api/ai-image", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ prompt: prompt.replace(/^\s*\/(?:image|img|imagine|draw)\b\s*/i, "") }),
    });
  } catch {
    throw new Error("Network problem. Please try again.");
  }
  if (!res.ok) {
    let msg = "";
    try { msg = ((await res.json()) as { error?: string }).error ?? ""; } catch { /* not JSON */ }
    throw new Error(msg || "Couldn't make the image. Please try again.");
  }
  const j = (await res.json()) as { path?: string };
  if (!j.path) throw new Error("Couldn't make the image. Please try again.");
  return { path: j.path };
}

const urlCache = new Map<string, string>();

export async function signedImageUrl(path: string): Promise<string> {
  const hit = urlCache.get(path);
  if (hit) return hit;
  const { data, error } = await supabase.storage.from("ai-images").createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) throw new Error(error?.message || "Image not available");
  urlCache.set(path, data.signedUrl);
  return data.signedUrl;
}

export async function downloadImage(url: string, name = "kothrix-ai.jpg"): Promise<void> {
  const blob = await (await fetch(url)).blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function removeImages(paths: string[]): Promise<void> {
  if (!paths.length) return;
  await supabase.storage.from("ai-images").remove(paths);
  paths.forEach((p) => urlCache.delete(p));
}
