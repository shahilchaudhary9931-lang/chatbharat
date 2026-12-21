import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseCoords } from "@/lib/maps-parse";

const schema = z.object({ url: z.string().trim().max(500) });
const ALLOWED = /^(maps\.app\.goo\.gl|goo\.gl|(www\.)?google\.[a-z.]+|maps\.google\.[a-z.]+)$/i;

/** Resolves a Google Maps short link (maps.app.goo.gl/…) to coordinates. Only Google hosts are ever contacted. */
export const resolveMapsLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => schema.parse(input))
  .handler(async ({ data }) => {
    let url: URL;
    try { url = new URL(/^https?:\/\//i.test(data.url) ? data.url : `https://${data.url}`); } catch { return { coords: null }; }
    for (let hop = 0; hop < 6; hop++) {
      if (url.protocol !== "https:" || !ALLOWED.test(url.hostname)) return { coords: null };
      const direct = parseCoords(url.toString());
      if (direct) return { coords: direct };
      const res = await fetch(url.toString(), { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", "accept-language": "en-US,en;q=0.9", cookie: "CONSENT=YES+1; SOCS=CAI" } });
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url); continue; }
      if (res.ok) {
        const text = (await res.text()).slice(0, 400_000);
        // place pages carry the spot in the preview image (center=lat%2Clng), place data (!3d..!4d..) or @lat,lng
        const m = text.match(/center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/i)
          ?? text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
          ?? text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
          ?? text.match(/\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/);
        if (m) return { coords: parseCoords(`${m[1]}, ${m[2]}`) };
      }
      return { coords: null };
    }
    return { coords: null };
  });
