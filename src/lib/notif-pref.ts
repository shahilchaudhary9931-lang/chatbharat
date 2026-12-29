/** Per-device, per-account on/off switch for push notifications (Profile › Notifications). */
const key = (uid: string) => `cw_notif_off:${uid}`;
export const NOTIF_PREF_EVENT = "cw-notif-pref";

export function isNotifOff(uid: string | undefined | null): boolean {
  if (!uid || typeof window === "undefined") return false;
  try { return localStorage.getItem(key(uid)) === "1"; } catch { return false; }
}

export function setNotifOff(uid: string, off: boolean) {
  try {
    if (off) localStorage.setItem(key(uid), "1");
    else localStorage.removeItem(key(uid));
  } catch { /* storage blocked: the switch simply won't persist */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(NOTIF_PREF_EVENT));
}
