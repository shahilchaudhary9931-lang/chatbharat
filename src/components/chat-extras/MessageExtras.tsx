import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Heart } from "lucide-react";
import { getLinkPreview, type LinkPreview } from "@/lib/link-preview.functions";
import { findCodes, firstUrl } from "@/lib/smart-codes";
import { playSound } from "@/lib/ui-sound";

// ---------- Copy chip ----------
async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

export function CopyChip({ code, hi }: { code: string; hi: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={async (e) => {
        e.stopPropagation();
        if (await copyText(code)) { playSound("tap"); setDone(true); setTimeout(() => setDone(false), 1600); }
      }}
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums press text-primary"
      style={{ background: "color-mix(in oklab, var(--color-primary) 14%, transparent)", border: "1px solid color-mix(in oklab, var(--color-primary) 30%, transparent)" }}
    >
      {done ? <Check size={14} strokeWidth={2.2} /> : <Copy size={14} strokeWidth={2} />}
      <span>{done ? (hi ? "कॉपी हो गया" : "Copied") : (hi ? "कॉपी" : "Copy")}</span>
      <span className="opacity-80 tracking-wider">{code}</span>
    </button>
  );
}

// ---------- Link preview ----------
const cache = new Map<string, LinkPreview | null>();
const inflight = new Map<string, Promise<LinkPreview | null>>();

export function LinkPreviewCard({ url }: { url: string }) {
  const fetchPreview = useServerFn(getLinkPreview);
  const [p, setP] = useState<LinkPreview | null | undefined>(cache.has(url) ? cache.get(url) : undefined);
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => {
    if (cache.has(url)) { setP(cache.get(url)); return; }
    let live = true;
    let pr = inflight.get(url);
    if (!pr) {
      pr = fetchPreview({ data: { url } }).then((r) => r.preview).catch(() => null);
      inflight.set(url, pr);
    }
    void pr.then((r) => { cache.set(url, r); inflight.delete(url); if (live) setP(r); });
    return () => { live = false; };
  }, [url, fetchPreview]);
  if (!p) return null;
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="mt-1.5 flex overflow-hidden rounded-xl border border-border/70 bg-background/60 no-underline text-foreground"
    >
      {p.image && imgOk && (
        <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgOk(false)} className="w-16 h-16 shrink-0 object-cover" />
      )}
      <div className="min-w-0 px-2.5 py-1.5">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{p.site || p.domain}</div>
        {p.title && <div className="text-[13px] font-semibold leading-snug line-clamp-2">{p.title}</div>}
        {p.description && <div className="text-xs text-muted-foreground truncate">{p.description}</div>}
      </div>
    </a>
  );
}

/** Link preview + copy chips for one message text. */
export function MessageExtras({ text, hi }: { text: string; hi: boolean }) {
  const codes = findCodes(text);
  const url = firstUrl(text);
  if (!codes.length && !url) return null;
  return (
    <div className="mt-1">
      {url && <LinkPreviewCard url={url} />}
      {codes.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{codes.map((c) => <CopyChip key={c} code={c} hi={hi} />)}</div>}
    </div>
  );
}

/** Heart that pops over a bubble after a double-tap. */
export function ReactBurst({ emoji }: { emoji: string }) {
  return (
    <span className="pointer-events-none absolute inset-0 grid place-items-center anim-pop" aria-hidden>
      {emoji === "❤️" ? <Heart size={44} className="text-primary drop-shadow" fill="currentColor" strokeWidth={0} /> : <span className="text-4xl drop-shadow">{emoji}</span>}
    </span>
  );
}
