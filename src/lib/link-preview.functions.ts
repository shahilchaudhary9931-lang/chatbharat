import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({ url: z.string().trim().url().max(2000) });

export interface LinkPreview { url: string; domain: string; title: string | null; description: string | null; image: string | null; site: string | null }

/** Hosts we never contact (private / internal ranges, IP literals, local names). */
function blockedHost(h: string): boolean {
  const host = h.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || /^\[/.test(host)) return true; // IP literals
  if (!host.includes(".")) return true;
  return false;
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).trim();

function meta(html: string, keys: string[]): string | null {
  for (const k of keys) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, "i");
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, "i");
    const m = html.match(re1) ?? html.match(re2);
    if (m && m[1].trim()) return decode(m[1]);
  }
  return null;
}

/** Fetches a page's Open Graph data on the server (user IP stays hidden, internal hosts are blocked). */
export const getLinkPreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => schema.parse(input))
  .handler(async ({ data }): Promise<{ preview: LinkPreview | null }> => {
    try {
      let url = new URL(data.url);
      for (let hop = 0; hop < 4; hop++) {
        if (!/^https?:$/.test(url.protocol) || blockedHost(url.hostname)) return { preview: null };
        const res = await fetch(url.toString(), {
          redirect: "manual",
          signal: AbortSignal.timeout(4500),
          headers: { "user-agent": "Mozilla/5.0 (compatible; KothrixLinkPreview/1.0)", accept: "text/html,application/xhtml+xml", "accept-language": "en" },
        });
        const loc = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url); continue; }
        if (!res.ok || !(res.headers.get("content-type") || "").includes("html")) return { preview: null };
        const html = (await res.text()).slice(0, 250_000);
        const title = meta(html, ["og:title", "twitter:title"]) ?? (decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "") || null);
        const description = meta(html, ["og:description", "twitter:description", "description"]);
        let image = meta(html, ["og:image", "og:image:url", "twitter:image"]);
        if (image) { try { const u = new URL(image, url); image = u.protocol === "https:" ? u.toString() : null; } catch { image = null; } }
        if (!title && !description) return { preview: null };
        return {
          preview: {
            url: url.toString(), domain: url.hostname.replace(/^www\./, ""),
            title: title ? title.slice(0, 140) : null, description: description ? description.slice(0, 200) : null,
            image, site: meta(html, ["og:site_name"]),
          },
        };
      }
    } catch { /* network / timeout */ }
    return { preview: null };
  });
