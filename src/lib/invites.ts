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
const JOIN_KEY = "chatbharat:pending-join-token";
export const JOIN_TOKEN_RE = /^[0-9a-f]{32}$/i;

export function rememberJoinToken(token: string) {
  if (typeof window !== "undefined" && JOIN_TOKEN_RE.test(token)) {
    window.sessionStorage.setItem(JOIN_KEY, token);
  }
}

export function takePendingJoinToken(): string | null {
  if (typeof window === "undefined") return null;
  const token = window.sessionStorage.getItem(JOIN_KEY);
  window.sessionStorage.removeItem(JOIN_KEY);
  return token && JOIN_TOKEN_RE.test(token) ? token : null;
}
