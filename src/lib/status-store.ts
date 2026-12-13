// Local status storage. Photos/videos live in IndexedDB (big files don't fit in localStorage),
// the small metadata list lives in localStorage. Statuses expire after 24 hours.

export type StatusMeta = {
  id: string;
  kind: "image" | "video";
  caption: string;
  createdAt: number;
};

const META_KEY = "cw_my_stories_v2";
const DB_NAME = "kothrix-status";
const STORE = "blobs";
export const STATUS_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_STATUS_BYTES = 60 * 1024 * 1024;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = run(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(r.result); };
    t.onerror = () => { db.close(); reject(t.error); };
    t.onabort = () => { db.close(); reject(t.error); };
  });
}

export const putBlob = (id: string, blob: Blob) => tx("readwrite", (s) => s.put(blob, id)).then(() => undefined);
export const getBlob = (id: string) => tx<Blob | undefined>("readonly", (s) => s.get(id) as IDBRequest<Blob | undefined>);
export const delBlob = (id: string) => tx("readwrite", (s) => s.delete(id)).then(() => undefined);

export function loadStatusMeta(): StatusMeta[] {
  if (typeof window === "undefined") return [];
  try {
    const all: StatusMeta[] = JSON.parse(localStorage.getItem(META_KEY) || "[]");
    const fresh = all.filter((s) => Date.now() - s.createdAt < STATUS_TTL_MS);
    if (fresh.length !== all.length) {
      localStorage.setItem(META_KEY, JSON.stringify(fresh));
      all.filter((s) => !fresh.includes(s)).forEach((s) => void delBlob(s.id).catch(() => {}));
    }
    return fresh;
  } catch {
    return [];
  }
}

export function saveStatusMeta(list: StatusMeta[]) {
  localStorage.setItem(META_KEY, JSON.stringify(list));
}

export async function getStatusUrl(id: string): Promise<string | null> {
  try {
    const b = await getBlob(id);
    return b ? URL.createObjectURL(b) : null;
  } catch {
    return null;
  }
}
