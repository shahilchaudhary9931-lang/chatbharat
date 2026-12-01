const INVITE_KEY = "chatbharat:pending-invite-peer";
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rememberInvitePeer(peerId: string) {
  if (typeof window !== "undefined" && UUID_RE.test(peerId)) {
    window.sessionStorage.setItem(INVITE_KEY, peerId);
  }
}

export function takePendingInvitePeer(): string | null {
  if (typeof window === "undefined") return null;
  const peerId = window.sessionStorage.getItem(INVITE_KEY);
  window.sessionStorage.removeItem(INVITE_KEY);
  return peerId && UUID_RE.test(peerId) ? peerId : null;
}