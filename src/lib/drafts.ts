import { useSyncExternalStore } from "react";

/** Ghost drafts: unsent text per chat, kept on this device. Keys: "dm:<peerId>" / "grp:<groupId>". */
const LS = "kx-drafts";
const MAX = 2000;
let cache: Record<string, string> | null = null;
const subs = new Set<() => void>();

function load(): Record<string, string> {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(LS) || "{}") as Record<string, string>; } catch { cache = {}; }
  return cache;
}
const emit = () => subs.forEach((f) => f());

export function getDraftText(key: string): string {
  if (typeof window === "undefined") return "";
  return load()[key] ?? "";
}

export function setDraftText(key: string, text: string) {
  if (typeof window === "undefined") return;
  const cur = load();
  const v = text.trim() ? text.slice(0, MAX) : "";
  if ((cur[key] ?? "") === v) return;
  const next = { ...cur };
  if (v) next[key] = v; else delete next[key];
  cache = next;
  try { localStorage.setItem(LS, JSON.stringify(next)); } catch { /* storage full / private mode */ }
  emit();
}

const EMPTY: Record<string, string> = {};
export function useDrafts(): Record<string, string> {
  return useSyncExternalStore(
    (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
    () => (typeof window === "undefined" ? EMPTY : load()),
    () => EMPTY,
  );
}
