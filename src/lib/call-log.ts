// Call history, kept on this phone only (calls themselves are not stored on any server).
export type CallKind = "out" | "in" | "missed";
export interface CallLogEntry {
  id: string;
  peerId: string;
  name: string;
  kind: CallKind;
  ts: number;
  duration: number; // seconds actually talked
  video?: boolean;
}

const KEY = "cw_call_log";
const MAX = 100;

export function readCallLog(): CallLogEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function addCallLog(e: CallLogEntry) {
  try {
    const list = readCallLog().filter((x) => x.id !== e.id);
    list.unshift(e);
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    window.dispatchEvent(new Event("cw-call-log"));
  } catch { /* storage may be unavailable */ }
}

export function removeCallLogs(ids: string[]) {
  try {
    const drop = new Set(ids);
    localStorage.setItem(KEY, JSON.stringify(readCallLog().filter((x) => !drop.has(x.id))));
    window.dispatchEvent(new Event("cw-call-log"));
  } catch { /* ignore */ }
}

export function clearCallLog() {
  try { localStorage.removeItem(KEY); window.dispatchEvent(new Event("cw-call-log")); } catch { /* ignore */ }
}

export function hueFor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

export function formatCallTime(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return `Today, ${hm}`;
  if (diff === 1) return `Yesterday, ${hm}`;
  return `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${hm}`;
}

export function formatDuration(sec: number) {
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}
