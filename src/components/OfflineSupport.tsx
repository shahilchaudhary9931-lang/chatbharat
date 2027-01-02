import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { WifiOff } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { subscribeE2ee } from "@/lib/e2ee";
import { syncOutbox } from "@/lib/outbox";
import { warmOfflineShell } from "@/lib/offline-shell";
import { notifyNewMessage } from "@/lib/push.functions";
import { useOnline } from "@/lib/use-online";

/** Mounted once at the root: offline banner, sends queued messages, and saves the app for offline opening. */
export function OfflineSupport() {
  const { user } = useAuth();
  const { lang } = useI18n();
  const router = useRouter();
  const push = useServerFn(notifyNewMessage);
  const online = useOnline();

  useEffect(() => { void warmOfflineShell(router); }, [router, online]);

  useEffect(() => {
    if (!user) return;
    const run = () =>
      void syncOutbox(user.id, (peerId) => { void push({ data: { receiverId: peerId, text: "🔒 New message" } }).catch(() => {}); });
    run();
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", run);
    const off = subscribeE2ee(run); // keys may become ready after start-up
    const timer = setInterval(run, 30_000); // weak connections don't always fire "online"
    return () => {
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", run);
      off();
      clearInterval(timer);
    };
  }, [user, push]);

  if (online) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[75] flex justify-center px-3 pointer-events-none">
      <div className="mt-1 flex items-center gap-1.5 rounded-full bg-foreground/90 text-background px-3 py-1 text-[11px] font-semibold shadow anim-pop">
        <WifiOff size={13} className="shrink-0" />
        {lang === "hi" ? "आप ऑफ़लाइन हैं। नेट आते ही संदेश भेजे जाएँगे।" : "You are offline. Messages will send when connected."}
      </div>
    </div>
  );
}
