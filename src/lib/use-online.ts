import { useEffect, useRef, useState } from "react";

/** Online/offline state. `onReconnect` fires when the connection comes back. */
export function useOnline(onReconnect?: () => void): boolean {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const cb = useRef(onReconnect); cb.current = onReconnect;
  useEffect(() => {
    const up = () => { setOnline(true); cb.current?.(); };
    const down = () => setOnline(false);
    const vis = () => { if (document.visibilityState === "visible") setOnline(navigator.onLine); };
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    document.addEventListener("visibilitychange", vis);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return online;
}
