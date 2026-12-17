import { supabase } from "@/integrations/supabase/client";

const BUCKET = "avatars";

/** Uploads a cropped square photo and returns its public link. */
export async function uploadAvatar(userId: string, blob: Blob): Promise<{ url: string | null; error: string }> {
  const path = `${userId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) return { url: null, error: error.message };
  return { url: supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, error: "" };
}

/** Best-effort removal of an old photo file (only if it lives in our avatars bucket). */
export function removeOldAvatar(url: string | null | undefined) {
  if (!url) return;
  const marker = `/object/public/${BUCKET}/`;
  const i = url.indexOf(marker);
  if (i < 0) return;
  void supabase.storage.from(BUCKET).remove([decodeURIComponent(url.slice(i + marker.length))]);
}
