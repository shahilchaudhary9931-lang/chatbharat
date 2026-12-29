/** Tiny per-user cache in localStorage so screens can show the last known data instantly (and offline) while fresh data loads. */
const P = "cw_cache:";
export function readCache<T>(userId: string, name: string): T | null {
  try {
    const v = localStorage.getItem(`${P}${userId}:${name}`);
    return v ? (JSON.parse(v) as T) : null;
  } catch { return null; }
}
export function writeCache(userId: string, name: string, value: unknown): void {
  try { localStorage.setItem(`${P}${userId}:${name}`, JSON.stringify(value)); } catch { /* storage full: skip */ }
}
export function clearAllCaches(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(P)) localStorage.removeItem(k);
  } catch { /* ignore */ }
}

/** Profile details that live only on this phone (photo, about, name, contact nicknames): they belong to the account, so they go on sign-out. */
export function clearLocalProfile(): void {
  try {
    for (const k of ["cw_avatar", "cw_about", "cw_user", "cw_contact_names"]) localStorage.removeItem(k);
  } catch { /* ignore */ }
}
