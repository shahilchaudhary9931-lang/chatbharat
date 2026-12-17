import { Fragment, type ReactNode } from "react";

// http(s) links, www. links and common bare domains such as example.com/page
const URL_RE =
  /\b(?:https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|(?:[a-z0-9-]+\.)+(?:com|in|org|net|app|dev|io|co|me|ly|be|tv|gg|xyz|info|edu|gov)(?:\/[^\s<>"']*)?)/gi;

const TRAILING = /[).,!?:;'"\]}]+$/;

function toHref(raw: string): string | null {
  const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(href);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Turns URLs inside a chat message into tappable links. Only http/https are linked. */
export const MAX_RENDERED_CHARS = 5000;

export function Linkify({ text: fullText }: { text: string }) {
  // Very long messages are cut for display so they can't slow down or freeze the chat
  const text = fullText.length > MAX_RENDERED_CHARS ? `${fullText.slice(0, MAX_RENDERED_CHARS)}… (message cut)` : fullText;
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let raw = m[0];
    const trail = raw.match(TRAILING)?.[0] ?? "";
    if (trail) raw = raw.slice(0, raw.length - trail.length);
    // skip emails like name@gmail.com
    if (start > 0 && text[start - 1] === "@") continue;
    const href = raw ? toHref(raw) : null;
    if (!href) continue;
    if (start > last) parts.push(<Fragment key={key++}>{text.slice(last, start)}</Fragment>);
    parts.push(
      <a
        key={key++}
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        onClick={(e) => e.stopPropagation()}
        className="underline underline-offset-2 text-tick-seen break-all"
      >
        {raw}
      </a>,
    );
    last = start + raw.length;
  }
  if (last < text.length) parts.push(<Fragment key={key++}>{text.slice(last)}</Fragment>);
  return <>{parts}</>;
}

/** Returns every http(s) link found in a piece of text (same rules as <Linkify>). */
export function extractLinks(text: string): { raw: string; href: string }[] {
  const out: { raw: string; href: string }[] = [];
  for (const m of text.slice(0, MAX_RENDERED_CHARS).matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let raw = m[0];
    const trail = raw.match(TRAILING)?.[0] ?? "";
    if (trail) raw = raw.slice(0, raw.length - trail.length);
    if (start > 0 && text[start - 1] === "@") continue;
    const href = raw ? toHref(raw) : null;
    if (href) out.push({ raw, href });
  }
  return out;
}
