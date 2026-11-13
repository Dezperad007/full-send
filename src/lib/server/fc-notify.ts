import "server-only";
import { getFcNotifyStore } from "@/lib/server/fc-webhook";

/** Fire-and-forget Farcaster mini-app notification for a FID (uses tokens from si_fc_notify). Never throws. */
export async function notifyFid(fid: number, title: string, body: string, targetUrl = "/"): Promise<number> {
  const store = await getFcNotifyStore();
  if (!store || !Number.isInteger(fid) || fid <= 0) return 0;
  const tokens = await store.list(fid);
  let sent = 0;
  await Promise.all(tokens.map(async (t) => {
    try {
      const r = await fetch(t.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notificationId: crypto.randomUUID(), title: title.slice(0, 32), body: body.slice(0, 128), targetUrl, tokens: [t.token] }),
        signal: AbortSignal.timeout(5_000),
      });
      if (r.ok) sent++;
    } catch { /* ignore */ }
  }));
  return sent;
}
