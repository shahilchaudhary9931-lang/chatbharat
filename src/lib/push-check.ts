/** Step-by-step check of the whole notification chain; tells exactly which layer fails. */
export interface CheckStep { name: string; ok: boolean; detail: string }

interface Deps {
  getKey: () => Promise<{ publicKey: string }>;
  save: (a: { data: { endpoint: string; p256dh: string; auth: string } }) => Promise<unknown>;
  selfTest: () => Promise<{ vapidKeys: boolean; serviceKey: boolean; subscriptions: number; sent: number; statuses: string[]; error: string }>;
}

function b64ToBytes(b64: string): Uint8Array {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function runPushCheck(d: Deps, onStep: (s: CheckStep) => void): Promise<void> {
  const step = (name: string, ok: boolean, detail: string) => { onStep({ name, ok, detail }); return ok; };

  // 1. Device support (iOS only supports web push for an installed home-screen app)
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (ios && !standalone) return void step("Device", false, "On iPhone/iPad, notifications only work after you add the app to the Home Screen and open it from there.");
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return void step("Device", false, "This browser doesn't support web push. Use Chrome (Android) or the installed app.");
  step("Device", true, ios ? "Installed app (iOS)" : "Supports web push");

  // 2. Permission
  let perm = Notification.permission;
  if (perm === "default") perm = await Notification.requestPermission();
  if (perm !== "granted") return void step("Permission", false, perm === "denied" ? "Notifications are blocked. Phone Settings › Apps › kothrix (or Chrome › Site settings) › Notifications › Allow." : "You didn't allow notifications.");
  step("Permission", true, "Allowed");

  // 3. Service worker
  let reg: ServiceWorkerRegistration;
  try {
    reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  } catch (e) { return void step("Service worker", false, `Couldn't start it: ${(e as Error).message}`); }
  step("Service worker", true, `Running (scope ${new URL(reg.scope).pathname})`);

  // 4. Server key
  let key = "";
  try { key = (await d.getKey()).publicKey; } catch (e) { return void step("Server key", false, `Server didn't answer: ${(e as Error).message}`); }
  if (!key) return void step("Server key", false, "VAPID_PUBLIC_KEY is not set on the server (Cloudflare › Worker › Settings › Variables and secrets). Without it nothing can be subscribed.");
  step("Server key", true, "Present");

  // 5. Subscribe on this phone
  let sub: PushSubscription | null = null;
  try {
    sub = await reg.pushManager.getSubscription();
    if (sub) {
      // a subscription made with a different key can never receive pushes: replace it
      const cur = new Uint8Array(sub.options.applicationServerKey ?? new ArrayBuffer(0));
      const want = b64ToBytes(key);
      if (cur.length !== want.length || cur.some((v, i) => v !== want[i])) { await sub.unsubscribe(); sub = null; }
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) as BufferSource });
  } catch (e) { return void step("Subscribe", false, `Phone refused: ${(e as Error).message}. The VAPID public key may be invalid, or the browser's push service is blocked.`); }
  step("Subscribe", true, "This phone is subscribed");

  // 6. Save to the database
  const j = sub.toJSON();
  if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) return void step("Save", false, "Subscription has no keys.");
  try { await d.save({ data: { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth } }); }
  catch (e) { return void step("Save", false, `Database refused: ${(e as Error).message}. Check the push_subscriptions table, its policies and the unique endpoint column.`); }
  step("Save", true, "Saved for your account");

  // 7. Server really pushes
  try {
    const r = await d.selfTest();
    if (!r.vapidKeys) return void step("Server push", false, "VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are missing on the server.");
    if (!r.serviceKey) return void step("Server push", false, "SUPABASE_SERVICE_ROLE_KEY is missing on the server, so it can't look up who to notify.");
    if (r.error && !r.sent) return void step("Server push", false, r.error);
    if (!r.subscriptions) return void step("Server push", false, "The server can't see your saved subscription.");
    if (!r.sent) return void step("Server push", false, `The push service rejected it (status ${r.statuses.join(", ")}). The subscription was probably made with another key; run the check again.`);
    step("Server push", true, "Sent. A \"Test notification\" should appear in a few seconds. If it doesn't, check phone battery-saver / notification settings for kothrix.");
  } catch (e) { step("Server push", false, `Server error: ${(e as Error).message}`); }
}
