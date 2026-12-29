import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  p256dh: z.string().max(400),
  auth: z.string().max(400),
});

const notifySchema = z.object({
  receiverId: z.string().uuid(),
  text: z.string().max(2000),
});

export const getVapidPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  return { publicKey: process.env["VAPID_PUBLIC_KEY"] ?? "" };
});

export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => subscriptionSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("push_subscriptions")
      .upsert(
        { user_id: context.userId, endpoint: data.endpoint, p256dh: data.p256dh, auth: data.auth },
        { onConflict: "endpoint" },
      );
    if (error) {
      console.error("Saving push subscription failed", { code: error.code });
      throw new Error("Unable to enable notifications right now");
    }
    return { ok: true };
  });

export const removePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ endpoint: z.string().url().max(1000) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("push_subscriptions")
      .delete()
      .eq("user_id", context.userId)
      .eq("endpoint", data.endpoint);
    if (error) throw new Error("Unable to turn notifications off right now");
    return { ok: true };
  });

export const notifyNewMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => notifySchema.parse(input))
  .handler(async ({ data, context }) => {
    const publicKey = process.env["VAPID_PUBLIC_KEY"];
    const privateKey = process.env["VAPID_PRIVATE_KEY"];
    const subject = process.env["VAPID_SUBJECT"] ?? "mailto:notifications@example.com";
    if (!publicKey || !privateKey) return { sent: 0 };

    const { buildPushPayload } = await import("@block65/webcrypto-web-push");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Only allow an alert for a message this user really just sent to this receiver,
    // and never to someone who blocked them.
    const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const [{ data: recent }, { data: blocked }] = await Promise.all([
      supabaseAdmin
        .from("messages")
        .select("id")
        .eq("sender_id", context.userId)
        .eq("receiver_id", data.receiverId)
        .gte("created_at", since)
        .limit(1),
      supabaseAdmin
        .from("user_blocks")
        .select("blocked_id")
        .eq("blocker_id", data.receiverId)
        .eq("blocked_id", context.userId)
        .limit(1),
    ]);
    if (!recent?.length || blocked?.length) return { sent: 0 };

    const [{ data: sender }, { data: subs }] = await Promise.all([
      supabaseAdmin.from("profiles").select("username").eq("id", context.userId).maybeSingle(),
      supabaseAdmin
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth")
        .eq("user_id", data.receiverId),
    ]);

    if (!subs?.length) return { sent: 0 };

    const message = {
      data: {
        title: sender?.username || "New message",
        body: data.text.slice(0, 120),
        url: `/chat/${context.userId}`,
        tag: `chat-${context.userId}`,
      },
      options: { ttl: 3600, urgency: "high" as const },
    };

    let sent = 0;
    const stale: string[] = [];

    await Promise.all(
      subs.map(async (sub) => {
        const subscription = {
          endpoint: sub.endpoint,
          expirationTime: null,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        };
        try {
          const payload = await buildPushPayload(message, subscription, {
            subject,
            publicKey,
            privateKey,
          });
          const res = await fetch(sub.endpoint, payload);
          if (res.ok) sent += 1;
          else if (res.status === 404 || res.status === 410) stale.push(sub.id);
        } catch (err) {
          console.error("Push delivery failed", err);
        }
      }),
    );

    if (stale.length) {
      await supabaseAdmin.from("push_subscriptions").delete().in("id", stale);
    }

    return { sent };
  });

/** Diagnostics for Settings › Notification check: sends a real test push to this user's own saved subscriptions and reports which layer fails. */
export const pushSelfTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const out = {
      vapidKeys: !!process.env["VAPID_PUBLIC_KEY"] && !!process.env["VAPID_PRIVATE_KEY"],
      serviceKey: !!process.env["SUPABASE_SERVICE_ROLE_KEY"],
      subscriptions: 0,
      sent: 0,
      statuses: [] as string[],
      error: "",
    };
    if (!out.vapidKeys || !out.serviceKey) return out;
    try {
      const publicKey = process.env["VAPID_PUBLIC_KEY"] as string;
      const privateKey = process.env["VAPID_PRIVATE_KEY"] as string;
      const subject = process.env["VAPID_SUBJECT"] ?? "mailto:notifications@example.com";
      const { buildPushPayload } = await import("@block65/webcrypto-web-push");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: subs, error } = await supabaseAdmin
        .from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", context.userId);
      if (error) { out.error = `database: ${error.code ?? ""} ${error.message}`; return out; }
      out.subscriptions = subs?.length ?? 0;
      const stale: string[] = [];
      await Promise.all((subs ?? []).map(async (sub) => {
        try {
          const payload = await buildPushPayload(
            { data: { title: "kothrix", body: "Test notification ✓", url: "/home", tag: "push-test" }, options: { ttl: 300, urgency: "high" as const } },
            { endpoint: sub.endpoint, expirationTime: null, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            { subject, publicKey, privateKey },
          );
          const res = await fetch(sub.endpoint, payload);
          out.statuses.push(String(res.status));
          if (res.ok) out.sent += 1;
          else if (res.status === 404 || res.status === 410) stale.push(sub.id);
        } catch (e) {
          out.statuses.push("error");
          out.error = String((e as Error).message ?? e).slice(0, 160);
        }
      }));
      if (stale.length) await supabaseAdmin.from("push_subscriptions").delete().in("id", stale);
    } catch (e) {
      out.error = String((e as Error).message ?? e).slice(0, 160);
    }
    return out;
  });
