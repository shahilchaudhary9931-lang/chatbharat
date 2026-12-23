// Spoiler messages: a tiny marker at the start of message_text (same idea as the location-lock marker),
// so it works for text + photo captions in DMs and groups with no database change.
export const SPOILER_PREFIX = "🫥SPOILER|";

export const isSpoilerText = (t: string | null | undefined) => !!t && t.startsWith(SPOILER_PREFIX);
export const stripSpoiler = (t: string | null | undefined) => (t && t.startsWith(SPOILER_PREFIX) ? t.slice(SPOILER_PREFIX.length) : (t ?? ""));
export const withSpoiler = (t: string, on: boolean) => (on && !isSpoilerText(t) ? SPOILER_PREFIX + t : t);

const KEY = "kx-spoiler-open";
function readOpen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export const isSpoilerOpen = (id: string) => readOpen().includes(id);
export function markSpoilerOpen(id: string) {
  try {
    const list = readOpen().filter((x) => x !== id);
    list.push(id);
    localStorage.setItem(KEY, JSON.stringify(list.slice(-300)));
  } catch {
    /* ignore */
  }
}
