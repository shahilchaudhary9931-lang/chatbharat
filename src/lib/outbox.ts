/** Text messages waiting to be sent. Saved on the phone, so they survive closing the app. */
import { cacheRows, sendDbMessage } from "@/lib/chat-db";
import { encryptDm, getE2eeStatus } from "@/lib/e2ee";
import { sendGroupMessage } from "@/lib/group-db";
import { readCache, writeCache } from "@/lib/offline-cache";

export interface OutboxItem {
  id: string; // also the message id on the server, so a resend can never create a duplicate
  userId: string;
  kind: "dm" | "group";
  chatId: string; // other person's id, or the group id
  text: string;
  replyTo: string | null;
  createdAt: string;
  failed?: boolean; // the server refused it: waits for a manual Retry
}

export const OUTBOX_SENT = "cw-outbox-sent";
export const OUTBOX_FAILED = "cw-outbox-failed";
/** ids that an open chat is sending right now */
export const sendingNow = new Set<string>();

export const isNetworkError = (e: unknown): boolean =>
  !navigator.onLine || e === "net" || /fetch|network|load failed|timeout|abort/i.test(String((e as { message?: string })?.message ?? e));

export const listOutbox = (userId: string): OutboxItem[] => readCache<OutboxItem[]>(userId, "outbox") ?? [];
export const outboxFor = (userId: string, kind: OutboxItem["kind"], chatId: string) =>
  listOutbox(userId).filter((i) => i.kind === kind && i.chatId === chatId);

export function addOutbox(item: OutboxItem): void {
  writeCache(item.userId, "outbox", [...listOutbox(item.userId).filter((i) => i.id !== item.id), item]);
}
export function removeOutbox(userId: string, id: string): void {
  writeCache(userId, "outbox", listOutbox(userId).filter((i) => i.id !== id));
}
export function setOutboxFailed(userId: string, id: string, failed: boolean): void {
  writeCache(userId, "outbox", listOutbox(userId).map((i) => (i.id === id ? { ...i, failed } : i)));
}

const done = (item: OutboxItem) => {
  removeOutbox(item.userId, item.id);
  window.dispatchEvent(new CustomEvent(OUTBOX_SENT, { detail: { id: item.id } }));
};
const refused = (item: OutboxItem) => {
  setOutboxFailed(item.userId, item.id, true);
  window.dispatchEvent(new CustomEvent(OUTBOX_FAILED, { detail: { id: item.id } }));
};

/** "stop" = no usable connection or keys yet, try the whole queue again later. */
async function sendOne(item: OutboxItem, onDmSent: (peerId: string) => void): Promise<"ok" | "stop"> {
  const duplicate = (e: unknown) => /duplicate key|23505/i.test(`${(e as { code?: string })?.code} ${(e as { message?: string })?.message ?? e}`);
  if (item.kind === "group") {
    const { error } = await sendGroupMessage(item.chatId, item.id, item.text, item.replyTo, null);
    if (!error || duplicate(error)) done(item); // success is an empty string
    else if (isNetworkError(error) || error === "locked") return "stop";
    else refused(item);
    return "ok";
  }
  // only ciphertext leaves the phone
  const wire = await encryptDm(item.chatId, item.text);
  if (!wire) {
    if (getE2eeStatus() !== "ready" || !navigator.onLine) return "stop";
    refused(item);
    return "ok";
  }
  const { data, error } = await sendDbMessage(item.userId, item.chatId, wire, { id: item.id, reply_to_id: item.replyTo });
  if (error && !duplicate(error)) {
    if (isNetworkError(error)) return "stop";
    refused(item);
    return "ok";
  }
  if (data) cacheRows(item.userId, item.chatId, [data as never]);
  done(item);
  onDmSent(item.chatId);
  return "ok";
}

let running = false;
export async function syncOutbox(userId: string, onDmSent: (peerId: string) => void): Promise<void> {
  if (running) return;
  running = true;
  try {
    const queue = listOutbox(userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const item of queue) {
      if (!navigator.onLine) break;
      if (item.failed || sendingNow.has(item.id)) continue;
      if ((await sendOne(item, onDmSent)) === "stop") break;
    }
  } catch {
    /* lost the connection half way: the rest stays queued */
  } finally {
    running = false;
  }
}
