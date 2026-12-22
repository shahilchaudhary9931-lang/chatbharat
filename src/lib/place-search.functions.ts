import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { findPlusCode, isShortCode, recoverOlc } from "@/lib/olc";

const schema = z.object({ q: z.string().trim().min(2).max(300) });

async function geocode(q: string): Promise<{ lat: number; lng: number } | null> {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, {
    headers: { "user-agent": "KothrixChat/1.0 (location lock place search)", "accept-language": "en" },
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { lat?: string; lon?: string }[];
  const a = Number(j?.[0]?.lat), b = Number(j?.[0]?.lon);
  return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b } : null;
}

/** Turns a Plus Code with locality ("MX44+FF5, Burnpur, Asansol") or a plain address/place name into coordinates. */
export const findPlace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => schema.parse(input))
  .handler(async ({ data }) => {
    try {
      const pc = findPlusCode(data.q);
      if (pc && isShortCode(pc.code)) {
        if (!pc.rest) return { coords: null };
        const ref = await geocode(pc.rest);
        return { coords: ref ? recoverOlc(pc.code, ref.lat, ref.lng) : null };
      }
      return { coords: await geocode(data.q) };
    } catch {
      return { coords: null };
    }
  });
